use std::collections::HashMap;
use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use base64::engine::general_purpose::STANDARD as BASE64_STD;
use base64::Engine;
use chart_core::CoreError;
use moka::future::Cache;
use reqwest::Client;
use serde::{Deserialize, Serialize};

const DEFAULT_CACHE_TTL_SECS: u64 = 300;
const MAX_CACHE_ENTRIES: u64 = 500;
const INTERNAL_EXCLUDED_ENV_KEYS: &[&str] = &[
    "T2C_EMBED_JWT_SECRET",
    "T2C_ADMIN_API_KEY",
    "AZURE_CLIENT_SECRET",
    "VAULT_TOKEN",
    "GCP_ACCESS_TOKEN",
];

/// Wrapper que impede vazamento de segredos em logs (`Debug` sempre redigido).
#[derive(Clone)]
pub struct SecretValue(String);

impl SecretValue {
    pub fn new(value: impl Into<String>) -> Self {
        Self(value.into())
    }

    pub fn expose(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for SecretValue {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("SecretValue([REDACTED])")
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SecretProviderInfo {
    pub id: String,
    pub configured: bool,
    pub hint: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SecretResolverStatus {
    pub default_provider: String,
    pub cache_ttl_seconds: u64,
    pub providers: Vec<SecretProviderInfo>,
    /// Apenas referências seguras (ex.: `env://MONGODB_URI`, `file://api-token`) — NUNCA valores.
    pub available_refs: Vec<String>,
}

#[async_trait]
pub trait SecretProvider: Send + Sync {
    fn id(&self) -> &'static str;
    fn is_configured(&self) -> bool;
    fn hint(&self) -> &'static str;
    async fn fetch(&self, key: &str) -> Result<SecretValue, CoreError>;
    fn list_available_refs(&self) -> Vec<String> {
        Vec::new()
    }
}

/// 1. Variáveis de ambiente (`env://MINHA_CHAVE`)
pub struct EnvSecretProvider;

impl EnvSecretProvider {
    fn validate_key(key: &str) -> Result<(), CoreError> {
        if key.is_empty() || !key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            return Err(CoreError::InvalidData(format!(
                "Referência env inválida: '{key}' (use apenas letras, números e '_')."
            )));
        }
        Ok(())
    }
}

#[async_trait]
impl SecretProvider for EnvSecretProvider {
    fn id(&self) -> &'static str {
        "env"
    }

    fn is_configured(&self) -> bool {
        true
    }

    fn hint(&self) -> &'static str {
        "Variáveis de ambiente / backend/.env"
    }

    async fn fetch(&self, key: &str) -> Result<SecretValue, CoreError> {
        Self::validate_key(key)?;
        let val = std::env::var(key).map_err(|_| {
            CoreError::InvalidData(format!(
                "Segredo '{key}' não encontrado no ambiente (defina em backend/.env ou no servidor)."
            ))
        })?;
        let trimmed = val.trim();
        if trimmed.is_empty() {
            return Err(CoreError::InvalidData(format!(
                "Variável de ambiente '{key}' está vazia."
            )));
        }
        Ok(SecretValue::new(trimmed.to_string()))
    }

    fn list_available_refs(&self) -> Vec<String> {
        let mut refs: Vec<String> = std::env::vars()
            .filter_map(|(k, v)| {
                if v.trim().is_empty() || INTERNAL_EXCLUDED_ENV_KEYS.contains(&k.as_str()) {
                    return None;
                }
                let matches = k == "MONGODB_URI"
                    || (k.starts_with("MONGO") && k.ends_with("_URI"))
                    || k.starts_with("T2C_SECRET_")
                    || k.starts_with("T2C_MONGO_")
                    || k.contains("API_KEY")
                    || k.ends_with("_TOKEN")
                    || k.ends_with("_SECRET");
                matches.then(|| format!("env://{k}"))
            })
            .collect();
        refs.sort();
        refs.dedup();
        refs
    }
}

/// 2. Segredos montados em arquivos (`file://meu-token`, padrão `/run/secrets`)
pub struct FileSecretProvider {
    base_dir: PathBuf,
}

impl FileSecretProvider {
    pub fn from_env() -> Self {
        let dir = std::env::var("T2C_SECRETS_DIR")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "/run/secrets".to_string());
        Self {
            base_dir: PathBuf::from(dir),
        }
    }

    pub fn with_dir(dir: impl Into<PathBuf>) -> Self {
        Self {
            base_dir: dir.into(),
        }
    }

    fn validate_name(name: &str) -> Result<(), CoreError> {
        if name.is_empty()
            || name.starts_with('.')
            || name.contains("..")
            || name.contains('/')
            || name.contains('\\')
            || name.contains('\0')
        {
            return Err(CoreError::InvalidData(format!(
                "Nome de arquivo de segredo inválido: '{name}'."
            )));
        }
        Ok(())
    }
}

#[async_trait]
impl SecretProvider for FileSecretProvider {
    fn id(&self) -> &'static str {
        "file"
    }

    fn is_configured(&self) -> bool {
        Path::new(&self.base_dir).is_dir()
    }

    fn hint(&self) -> &'static str {
        "Docker / K8s secrets em disco (T2C_SECRETS_DIR, padrão /run/secrets)"
    }

    async fn fetch(&self, key: &str) -> Result<SecretValue, CoreError> {
        Self::validate_name(key)?;
        let path = self.base_dir.join(key);
        let content = tokio::fs::read_to_string(&path).await.map_err(|_| {
            CoreError::InvalidData(format!(
                "Arquivo de segredo '{key}' não encontrado em '{}'.",
                self.base_dir.display()
            ))
        })?;
        let trimmed = content.trim();
        if trimmed.is_empty() {
            return Err(CoreError::InvalidData(format!(
                "Arquivo de segredo '{key}' está vazio."
            )));
        }
        Ok(SecretValue::new(trimmed.to_string()))
    }

    fn list_available_refs(&self) -> Vec<String> {
        let Ok(entries) = std::fs::read_dir(&self.base_dir) else {
            return Vec::new();
        };
        let mut refs: Vec<String> = entries
            .flatten()
            .filter_map(|e| {
                let ft = e.file_type().ok()?;
                if !ft.is_file() {
                    return None;
                }
                let name = e.file_name().into_string().ok()?;
                if name.starts_with('.') {
                    return None;
                }
                Some(format!("file://{name}"))
            })
            .collect();
        refs.sort();
        refs
    }
}

/// 3. Azure Key Vault (`azure-kv://nome-do-segredo`)
pub struct AzureKeyVaultProvider {
    http: Client,
    vault_url: Option<String>,
}

impl AzureKeyVaultProvider {
    pub fn from_env(http: Client) -> Self {
        let vault_url = std::env::var("AZURE_KEY_VAULT_URL")
            .ok()
            .map(|s| s.trim().trim_end_matches('/').to_string())
            .filter(|s| !s.is_empty());
        Self { http, vault_url }
    }

    async fn fetch_access_token(&self) -> Result<String, CoreError> {
        let tenant = std::env::var("AZURE_TENANT_ID").ok().filter(|s| !s.trim().is_empty());
        let client_id = std::env::var("AZURE_CLIENT_ID").ok().filter(|s| !s.trim().is_empty());
        let client_secret = std::env::var("AZURE_CLIENT_SECRET").ok().filter(|s| !s.trim().is_empty());

        if let (Some(t), Some(cid), Some(csec)) = (tenant, client_id, client_secret) {
            let token_url = format!(
                "https://login.microsoftonline.com/{}/oauth2/v2.0/token",
                t.trim()
            );
            let res = self
                .http
                .post(&token_url)
                .form(&[
                    ("grant_type", "client_credentials"),
                    ("client_id", cid.trim()),
                    ("client_secret", csec.trim()),
                    ("scope", "https://vault.azure.net/.default"),
                ])
                .send()
                .await
                .map_err(|_| {
                    CoreError::AuthError("Falha ao obter token OAuth2 do Azure AD.".to_string())
                })?;

            if !res.status().is_success() {
                return Err(CoreError::AuthError(format!(
                    "Azure AD retornou status {} ao autenticar no Key Vault.",
                    res.status().as_u16()
                )));
            }
            let body: serde_json::Value = res.json().await.map_err(|_| {
                CoreError::AuthError("Resposta inválida do Azure AD.".to_string())
            })?;
            return body
                .get("access_token")
                .and_then(|v| v.as_str())
                .map(str::to_string)
                .ok_or_else(|| CoreError::AuthError("access_token ausente na resposta Azure AD.".to_string()));
        }

        // Managed Identity (App Service / Container Apps / AKS / Azure VM IMDS)
        let (url, secret_header) = if let (Ok(ep), Ok(hdr)) = (
            std::env::var("IDENTITY_ENDPOINT"),
            std::env::var("IDENTITY_HEADER"),
        ) {
            (
                format!(
                    "{}?api-version=2019-08-01&resource=https://vault.azure.net",
                    ep.trim()
                ),
                Some(("X-IDENTITY-HEADER", hdr)),
            )
        } else {
            (
                "http://169.254.169.254/metadata/identity/oauth2/token?api-version=2018-02-01&resource=https://vault.azure.net".to_string(),
                None,
            )
        };

        let mut req = self.http.get(&url).header("Metadata", "true");
        if let Some((hk, hv)) = secret_header {
            req = req.header(hk, hv);
        }
        let res = req.send().await.map_err(|_| {
            CoreError::AuthError(
                "Azure Key Vault requer AZURE_TENANT_ID/CLIENT_ID/CLIENT_SECRET ou Managed Identity ativa.".to_string(),
            )
        })?;
        if !res.status().is_success() {
            return Err(CoreError::AuthError(format!(
                "Managed Identity do Azure retornou status {}.",
                res.status().as_u16()
            )));
        }
        let body: serde_json::Value = res.json().await.map_err(|_| {
            CoreError::AuthError("Resposta inválida de Managed Identity Azure.".to_string())
        })?;
        body.get("access_token")
            .and_then(|v| v.as_str())
            .map(str::to_string)
            .ok_or_else(|| CoreError::AuthError("access_token ausente da Managed Identity Azure.".to_string()))
    }
}

#[async_trait]
impl SecretProvider for AzureKeyVaultProvider {
    fn id(&self) -> &'static str {
        "azure-kv"
    }

    fn is_configured(&self) -> bool {
        self.vault_url.is_some()
    }

    fn hint(&self) -> &'static str {
        "Azure Key Vault (AZURE_KEY_VAULT_URL + Managed Identity ou Client Secret)"
    }

    async fn fetch(&self, key: &str) -> Result<SecretValue, CoreError> {
        let Some(ref vault_url) = self.vault_url else {
            return Err(CoreError::InvalidData(
                "Azure Key Vault não configurado (defina AZURE_KEY_VAULT_URL no backend).".to_string(),
            ));
        };
        if key.is_empty() || !key.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
            return Err(CoreError::InvalidData(format!(
                "Nome de segredo Azure Key Vault inválido: '{key}' (use letras, números e '-')."
            )));
        }
        let token = self.fetch_access_token().await?;
        let url = format!("{vault_url}/secrets/{key}?api-version=7.4");
        let res = self
            .http
            .get(&url)
            .bearer_auth(token)
            .send()
            .await
            .map_err(|_| {
                CoreError::InvalidData(format!(
                    "Falha de rede ao consultar Azure Key Vault para '{key}'."
                ))
            })?;
        if !res.status().is_success() {
            return Err(CoreError::InvalidData(format!(
                "Azure Key Vault retornou status {} para segredo '{key}'.",
                res.status().as_u16()
            )));
        }
        let body: serde_json::Value = res.json().await.map_err(|_| {
            CoreError::InvalidData("Resposta JSON inválida do Azure Key Vault.".to_string())
        })?;
        let val = body
            .get("value")
            .and_then(|v| v.as_str())
            .ok_or_else(|| {
                CoreError::InvalidData(format!("Segredo '{key}' sem campo 'value' no Azure Key Vault."))
            })?;
        Ok(SecretValue::new(val.to_string()))
    }
}

/// 4. GCP Secret Manager (`gcp-sm://nome-do-segredo`)
pub struct GcpSecretManagerProvider {
    http: Client,
    project_id: Option<String>,
}

impl GcpSecretManagerProvider {
    pub fn from_env(http: Client) -> Self {
        let project_id = std::env::var("GCP_PROJECT_ID")
            .or_else(|_| std::env::var("GOOGLE_CLOUD_PROJECT"))
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        Self { http, project_id }
    }

    async fn fetch_access_token(&self) -> Result<String, CoreError> {
        if let Ok(tok) = std::env::var("GCP_ACCESS_TOKEN") {
            let t = tok.trim();
            if !t.is_empty() {
                return Ok(t.to_string());
            }
        }
        let res = self
            .http
            .get("http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token")
            .header("Metadata-Flavor", "Google")
            .send()
            .await
            .map_err(|_| {
                CoreError::AuthError(
                    "GCP Secret Manager requer GCP_ACCESS_TOKEN (dev) ou metadata server ativo (Cloud Run/GKE).".to_string(),
                )
            })?;
        if !res.status().is_success() {
            return Err(CoreError::AuthError(format!(
                "Metadata server GCP retornou status {}.",
                res.status().as_u16()
            )));
        }
        let body: serde_json::Value = res.json().await.map_err(|_| {
            CoreError::AuthError("Resposta inválida do metadata server GCP.".to_string())
        })?;
        body.get("access_token")
            .and_then(|v| v.as_str())
            .map(str::to_string)
            .ok_or_else(|| CoreError::AuthError("access_token ausente na resposta GCP.".to_string()))
    }
}

#[async_trait]
impl SecretProvider for GcpSecretManagerProvider {
    fn id(&self) -> &'static str {
        "gcp-sm"
    }

    fn is_configured(&self) -> bool {
        self.project_id.is_some()
    }

    fn hint(&self) -> &'static str {
        "GCP Secret Manager (GCP_PROJECT_ID + Cloud Run/GKE ou GCP_ACCESS_TOKEN)"
    }

    async fn fetch(&self, key: &str) -> Result<SecretValue, CoreError> {
        let Some(ref project) = self.project_id else {
            return Err(CoreError::InvalidData(
                "GCP Secret Manager não configurado (defina GCP_PROJECT_ID no backend).".to_string(),
            ));
        };
        if key.is_empty()
            || !key
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        {
            return Err(CoreError::InvalidData(format!(
                "Nome de segredo GCP inválido: '{key}'."
            )));
        }
        let token = self.fetch_access_token().await?;
        let url = format!(
            "https://secretmanager.googleapis.com/v1/projects/{project}/secrets/{key}/versions/latest:access"
        );
        let res = self
            .http
            .get(&url)
            .bearer_auth(token)
            .send()
            .await
            .map_err(|_| {
                CoreError::InvalidData(format!(
                    "Falha de rede ao consultar GCP Secret Manager para '{key}'."
                ))
            })?;
        if !res.status().is_success() {
            return Err(CoreError::InvalidData(format!(
                "GCP Secret Manager retornou status {} para segredo '{key}'.",
                res.status().as_u16()
            )));
        }
        let body: serde_json::Value = res.json().await.map_err(|_| {
            CoreError::InvalidData("Resposta JSON inválida do GCP Secret Manager.".to_string())
        })?;
        let b64 = body
            .pointer("/payload/data")
            .and_then(|v| v.as_str())
            .ok_or_else(|| {
                CoreError::InvalidData(format!("Segredo '{key}' sem payload.data no GCP Secret Manager."))
            })?;
        let decoded = BASE64_STD.decode(b64).map_err(|_| {
            CoreError::InvalidData("Falha ao decodificar base64 do GCP Secret Manager.".to_string())
        })?;
        let text = String::from_utf8(decoded).map_err(|_| {
            CoreError::InvalidData("Segredo do GCP Secret Manager não está em UTF-8 válido.".to_string())
        })?;
        Ok(SecretValue::new(text.trim().to_string()))
    }
}

/// 5. HashiCorp Vault / OpenBao KV v2 (`vault://caminho/segredo#campo`)
pub struct HashiCorpVaultProvider {
    http: Client,
    addr: Option<String>,
    token: Option<String>,
    mount: String,
}

impl HashiCorpVaultProvider {
    pub fn from_env(http: Client) -> Self {
        let addr = std::env::var("VAULT_ADDR")
            .ok()
            .map(|s| s.trim().trim_end_matches('/').to_string())
            .filter(|s| !s.is_empty());
        let token = std::env::var("VAULT_TOKEN")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let mount = std::env::var("VAULT_MOUNT")
            .ok()
            .map(|s| s.trim().trim_matches('/').to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "secret".to_string());
        Self {
            http,
            addr,
            token,
            mount,
        }
    }
}

#[async_trait]
impl SecretProvider for HashiCorpVaultProvider {
    fn id(&self) -> &'static str {
        "vault"
    }

    fn is_configured(&self) -> bool {
        self.addr.is_some() && self.token.is_some()
    }

    fn hint(&self) -> &'static str {
        "HashiCorp Vault / OpenBao KV v2 (VAULT_ADDR + VAULT_TOKEN)"
    }

    async fn fetch(&self, key: &str) -> Result<SecretValue, CoreError> {
        let (Some(ref addr), Some(ref token)) = (&self.addr, &self.token) else {
            return Err(CoreError::InvalidData(
                "Vault não configurado (defina VAULT_ADDR e VAULT_TOKEN no backend).".to_string(),
            ));
        };
        let (path, field) = match key.split_once('#') {
            Some((p, f)) if !f.trim().is_empty() => (p.trim().trim_matches('/'), f.trim()),
            _ => (key.trim().trim_matches('/'), "value"),
        };
        if path.is_empty() || path.contains("..") {
            return Err(CoreError::InvalidData(format!(
                "Caminho Vault inválido: '{key}'."
            )));
        }
        let url = format!("{addr}/v1/{}/data/{path}", self.mount);
        let res = self
            .http
            .get(&url)
            .header("X-Vault-Token", token)
            .send()
            .await
            .map_err(|_| {
                CoreError::InvalidData(format!(
                    "Falha de rede ao consultar HashiCorp Vault para '{path}'."
                ))
            })?;
        if !res.status().is_success() {
            return Err(CoreError::InvalidData(format!(
                "Vault retornou status {} para '{path}'.",
                res.status().as_u16()
            )));
        }
        let body: serde_json::Value = res.json().await.map_err(|_| {
            CoreError::InvalidData("Resposta JSON inválida do HashiCorp Vault.".to_string())
        })?;
        let val = body
            .pointer(&format!("/data/data/{field}"))
            .and_then(|v| v.as_str())
            .ok_or_else(|| {
                CoreError::InvalidData(format!(
                    "Campo '{field}' não encontrado em '{path}' no Vault."
                ))
            })?;
        Ok(SecretValue::new(val.to_string()))
    }
}

/// Orquestrador plugável com cache curto em memória (`moka`) e invalidação para rotação sem restart.
pub struct SecretResolver {
    default_provider: String,
    cache_ttl_seconds: u64,
    providers: HashMap<String, Arc<dyn SecretProvider>>,
    provider_order: Vec<String>,
    cache: Cache<String, SecretValue>,
}

impl SecretResolver {
    pub fn from_env() -> Self {
        let default_provider = std::env::var("T2C_SECRET_PROVIDER")
            .ok()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "env".to_string());
        let cache_ttl_seconds = std::env::var("T2C_SECRET_CACHE_TTL_SECONDS")
            .ok()
            .and_then(|s| s.trim().parse::<u64>().ok())
            .unwrap_or(DEFAULT_CACHE_TTL_SECS)
            .clamp(5, 3600);

        let http = Client::builder()
            .timeout(Duration::from_secs(6))
            .build()
            .expect("Falha ao inicializar cliente HTTP do SecretResolver");

        let providers: Vec<Arc<dyn SecretProvider>> = vec![
            Arc::new(EnvSecretProvider),
            Arc::new(FileSecretProvider::from_env()),
            Arc::new(AzureKeyVaultProvider::from_env(http.clone())),
            Arc::new(GcpSecretManagerProvider::from_env(http.clone())),
            Arc::new(HashiCorpVaultProvider::from_env(http)),
        ];

        Self::with_providers(default_provider, cache_ttl_seconds, providers)
    }

    pub fn with_providers(
        default_provider: String,
        cache_ttl_seconds: u64,
        list: Vec<Arc<dyn SecretProvider>>,
    ) -> Self {
        let mut providers = HashMap::new();
        let mut provider_order = Vec::with_capacity(list.len());
        for p in list {
            let id = p.id().to_string();
            provider_order.push(id.clone());
            providers.insert(id, p);
        }
        let cache = Cache::builder()
            .max_capacity(MAX_CACHE_ENTRIES)
            .time_to_live(Duration::from_secs(cache_ttl_seconds.max(1)))
            .build();

        Self {
            default_provider,
            cache_ttl_seconds,
            providers,
            provider_order,
            cache,
        }
    }

    pub fn parse_ref(&self, raw_ref: &str) -> Result<(String, String), CoreError> {
        let trimmed = raw_ref.trim();
        if trimmed.is_empty() {
            return Err(CoreError::InvalidData(
                "Referência de segredo vazia.".to_string(),
            ));
        }

        let (scheme, key) = if let Some((s, k)) = trimmed.split_once("://") {
            (s.trim().to_ascii_lowercase(), k.trim())
        } else {
            (self.default_provider.clone(), trimmed)
        };

        if !self.providers.contains_key(&scheme) {
            return Err(CoreError::InvalidData(format!(
                "Provedor de segredo desconhecido: '{scheme}'. Use env://, file://, azure-kv://, gcp-sm:// ou vault://."
            )));
        }
        if key.is_empty() {
            return Err(CoreError::InvalidData(format!(
                "Chave do segredo vazia para '{scheme}://'."
            )));
        }

        Ok((scheme, key.to_string()))
    }

    pub async fn resolve(&self, raw_ref: &str) -> Result<SecretValue, CoreError> {
        let (scheme, key) = self.parse_ref(raw_ref)?;
        let cache_key = format!("{scheme}://{key}");
        if let Some(hit) = self.cache.get(&cache_key).await {
            return Ok(hit);
        }

        let provider = self
            .providers
            .get(&scheme)
            .ok_or_else(|| CoreError::InvalidData(format!("Provedor '{scheme}' não registrado.")))?;

        let value = provider.fetch(&key).await?;
        self.cache.insert(cache_key, value.clone()).await;
        Ok(value)
    }

    pub async fn invalidate(&self, raw_ref: &str) {
        if let Ok((scheme, key)) = self.parse_ref(raw_ref) {
            let cache_key = format!("{scheme}://{key}");
            self.cache.invalidate(&cache_key).await;
        }
    }

    pub fn status(&self) -> SecretResolverStatus {
        let mut providers = Vec::with_capacity(self.provider_order.len());
        let mut available_refs = Vec::new();
        for id in &self.provider_order {
            if let Some(p) = self.providers.get(id) {
                providers.push(SecretProviderInfo {
                    id: p.id().to_string(),
                    configured: p.is_configured(),
                    hint: p.hint().to_string(),
                });
                available_refs.extend(p.list_available_refs());
            }
        }
        available_refs.sort();
        available_refs.dedup();

        SecretResolverStatus {
            default_provider: self.default_provider.clone(),
            cache_ttl_seconds: self.cache_ttl_seconds,
            providers,
            available_refs,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct MockProvider {
        calls: Arc<AtomicUsize>,
    }

    #[async_trait]
    impl SecretProvider for MockProvider {
        fn id(&self) -> &'static str {
            "mock"
        }
        fn is_configured(&self) -> bool {
            true
        }
        fn hint(&self) -> &'static str {
            "mock"
        }
        async fn fetch(&self, key: &str) -> Result<SecretValue, CoreError> {
            let n = self.calls.fetch_add(1, Ordering::SeqCst) + 1;
            Ok(SecretValue::new(format!("{key}-v{n}")))
        }
    }

    #[test]
    fn secret_value_debug_is_redacted() {
        let s = SecretValue::new("super-secret-token-123");
        let dbg = format!("{s:?}");
        assert!(!dbg.contains("super-secret-token-123"));
        assert!(dbg.contains("REDACTED"));
        assert_eq!(s.expose(), "super-secret-token-123");
    }

    #[test]
    fn parses_all_schemes_and_default_provider() {
        let resolver = SecretResolver::with_providers(
            "env".to_string(),
            60,
            vec![
                Arc::new(EnvSecretProvider),
                Arc::new(FileSecretProvider::with_dir("/nonexistent")),
                Arc::new(AzureKeyVaultProvider {
                    http: Client::new(),
                    vault_url: None,
                }),
                Arc::new(GcpSecretManagerProvider {
                    http: Client::new(),
                    project_id: None,
                }),
                Arc::new(HashiCorpVaultProvider {
                    http: Client::new(),
                    addr: None,
                    token: None,
                    mount: "secret".to_string(),
                }),
            ],
        );

        assert_eq!(
            resolver.parse_ref("MONGODB_URI").unwrap(),
            ("env".to_string(), "MONGODB_URI".to_string())
        );
        assert_eq!(
            resolver.parse_ref("env://API_TOKEN").unwrap(),
            ("env".to_string(), "API_TOKEN".to_string())
        );
        assert_eq!(
            resolver.parse_ref("file://db-pass").unwrap(),
            ("file".to_string(), "db-pass".to_string())
        );
        assert_eq!(
            resolver.parse_ref("azure-kv://stripe-key").unwrap(),
            ("azure-kv".to_string(), "stripe-key".to_string())
        );
        assert_eq!(
            resolver.parse_ref("gcp-sm://crm-token").unwrap(),
            ("gcp-sm".to_string(), "crm-token".to_string())
        );
        assert_eq!(
            resolver.parse_ref("vault://db/mongo#uri").unwrap(),
            ("vault".to_string(), "db/mongo#uri".to_string())
        );
        assert!(resolver.parse_ref("unknown://abc").is_err());
    }

    #[tokio::test]
    async fn file_provider_reads_and_blocks_traversal() {
        let dir = std::env::temp_dir().join(format!("t2c_secret_test_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("api-key"), "tok_test_99\n").unwrap();

        let p = FileSecretProvider::with_dir(&dir);
        assert!(p.is_configured());
        assert_eq!(p.fetch("api-key").await.unwrap().expose(), "tok_test_99");
        assert!(p.fetch("../etc/passwd").await.is_err());
        assert!(p.fetch("a/b").await.is_err());
        assert_eq!(p.list_available_refs(), vec!["file://api-key".to_string()]);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn resolver_caches_and_invalidates_for_rotation() {
        let calls = Arc::new(AtomicUsize::new(0));
        let resolver = SecretResolver::with_providers(
            "mock".to_string(),
            300,
            vec![Arc::new(MockProvider { calls: calls.clone() })],
        );

        let v1 = resolver.resolve("api").await.unwrap();
        let v1_cached = resolver.resolve("mock://api").await.unwrap();
        assert_eq!(v1.expose(), "api-v1");
        assert_eq!(v1_cached.expose(), "api-v1");
        assert_eq!(calls.load(Ordering::SeqCst), 1);

        resolver.invalidate("api").await;
        let v2 = resolver.resolve("api").await.unwrap();
        assert_eq!(v2.expose(), "api-v2");
        assert_eq!(calls.load(Ordering::SeqCst), 2);
    }
}
