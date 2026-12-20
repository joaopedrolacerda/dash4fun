use std::collections::HashMap;
use std::time::{SystemTime, UNIX_EPOCH};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chart_core::{AuthPermissions, CoreError};
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha2::Sha256;

type HmacSha256 = Hmac<Sha256>;

#[derive(Debug, Clone, Serialize, Deserialize)]
struct JwtHeader {
    alg: String,
    typ: String,
}

/// Claims padrão emitidos para tokens efêmeros de Embed via `<iframe>`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EmbedClaims {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sub: Option<String>,
    /// ID da rota autorizada ou `"*"` para todas.
    pub route: String,
    /// Parâmetros travados pelo backend do cliente (multi-tenant).
    /// Sempre sobrescrevem qualquer valor enviado em query/body.
    #[serde(default)]
    pub locked_params: HashMap<String, String>,
    #[serde(default)]
    pub permissions: AuthPermissions,
    #[serde(default)]
    pub allowed_origins: Vec<String>,
    pub iat: u64,
    pub exp: u64,
}

pub fn now_unix_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

/// Assina um JWT RFC 7519 HS256 em Rust puro (zero dependências C/OpenSSL).
pub fn sign_embed_jwt(claims: &EmbedClaims, secret: &str) -> Result<String, CoreError> {
    if secret.is_empty() {
        return Err(CoreError::AuthError("JWT secret não configurado".into()));
    }

    let header = JwtHeader {
        alg: "HS256".to_string(),
        typ: "JWT".to_string(),
    };
    let header_b64 = URL_SAFE_NO_PAD.encode(serde_json::to_vec(&header)?);
    let claims_b64 = URL_SAFE_NO_PAD.encode(serde_json::to_vec(claims)?);
    let signing_input = format!("{header_b64}.{claims_b64}");

    let mut mac = HmacSha256::new_from_slice(secret.as_bytes())
        .map_err(|_| CoreError::AuthError("Chave HMAC inválida".into()))?;
    mac.update(signing_input.as_bytes());
    let sig_b64 = URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes());

    Ok(format!("{signing_input}.{sig_b64}"))
}

/// Verifica assinatura HMAC-SHA256 em tempo constante, algoritmo, expiração, rota e origem.
pub fn verify_embed_jwt(
    token: &str,
    secret: &str,
    expected_route: Option<&str>,
    request_origin: Option<&str>,
) -> Result<EmbedClaims, CoreError> {
    if secret.is_empty() {
        return Err(CoreError::AuthError("JWT secret não configurado".into()));
    }

    let mut parts = token.split('.');
    let header_b64 = parts
        .next()
        .ok_or_else(|| CoreError::AuthError("Token JWT malformado".into()))?;
    let claims_b64 = parts
        .next()
        .ok_or_else(|| CoreError::AuthError("Token JWT malformado".into()))?;
    let sig_b64 = parts
        .next()
        .ok_or_else(|| CoreError::AuthError("Token JWT malformado".into()))?;
    if parts.next().is_some() {
        return Err(CoreError::AuthError("Token JWT malformado (partes extras)".into()));
    }

    let header_bytes = URL_SAFE_NO_PAD
        .decode(header_b64)
        .map_err(|_| CoreError::AuthError("Header JWT inválido".into()))?;
    let header: JwtHeader = serde_json::from_slice(&header_bytes)
        .map_err(|_| CoreError::AuthError("Header JWT não é JSON válido".into()))?;
    if header.alg != "HS256" {
        return Err(CoreError::AuthError(format!(
            "Algoritmo JWT não suportado: {}",
            header.alg
        )));
    }

    let sig_bytes = URL_SAFE_NO_PAD
        .decode(sig_b64)
        .map_err(|_| CoreError::AuthError("Assinatura JWT inválida".into()))?;
    let signing_input = format!("{header_b64}.{claims_b64}");

    let mut mac = HmacSha256::new_from_slice(secret.as_bytes())
        .map_err(|_| CoreError::AuthError("Chave HMAC inválida".into()))?;
    mac.update(signing_input.as_bytes());
    mac.verify_slice(&sig_bytes)
        .map_err(|_| CoreError::AuthError("Assinatura JWT inválida".into()))?;

    let claims_bytes = URL_SAFE_NO_PAD
        .decode(claims_b64)
        .map_err(|_| CoreError::AuthError("Payload JWT inválido".into()))?;
    let claims: EmbedClaims = serde_json::from_slice(&claims_bytes)
        .map_err(|_| CoreError::AuthError("Payload JWT não é JSON válido".into()))?;

    if claims.exp <= now_unix_seconds() {
        return Err(CoreError::AuthError("Token JWT expirado".into()));
    }

    if let Some(route) = expected_route {
        if claims.route != "*" && claims.route != route {
            return Err(CoreError::AuthError(format!(
                "Token não autorizado para a rota '{route}'"
            )));
        }
    }

    if !claims.allowed_origins.is_empty() {
        if let Some(origin) = request_origin {
            let norm = origin.trim_end_matches('/').to_ascii_lowercase();
            let allowed = claims
                .allowed_origins
                .iter()
                .any(|o| o == "*" || o.trim_end_matches('/').to_ascii_lowercase() == norm);
            if !allowed {
                return Err(CoreError::AuthError(format!(
                    "Origem '{origin}' não autorizada pelo token"
                )));
            }
        }
    }

    Ok(claims)
}
