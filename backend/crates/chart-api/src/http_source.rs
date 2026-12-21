use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

use chart_core::CoreError;
use reqwest::header::{HeaderName, HeaderValue};
use reqwest::{Client, Method, StatusCode, Url};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::secrets::SecretResolver;

const MAX_RESPONSE_BYTES: usize = 5 * 1024 * 1024;
const BLOCKED_METADATA_HOSTS: &[&str] = &[
    "metadata.google.internal",
    "metadata.goog",
    "169.254.169.254",
    "169.254.170.2",
    "fd00:ec2::254",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HttpRequestParams {
    pub url: String,
    #[serde(default = "default_get")]
    pub method: String,
    #[serde(default)]
    pub body: Option<Value>,
    #[serde(default)]
    pub auth_secret_ref: Option<String>,
    #[serde(default)]
    pub auth_header_name: Option<String>,
    #[serde(default)]
    pub auth_scheme: Option<String>,
}

fn default_get() -> String {
    "GET".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HttpInspectResult {
    pub array_path: String,
    pub item_count: usize,
    pub string_fields: Vec<String>,
    pub numeric_fields: Vec<String>,
    pub suggested_label_field: String,
    pub suggested_value_fields: Vec<String>,
}

pub fn allow_private_hosts(allow_dev_secret: bool) -> bool {
    if allow_dev_secret {
        return true;
    }
    matches!(
        std::env::var("T2C_HTTP_ALLOW_PRIVATE_HOSTS")
            .ok()
            .map(|s| s.trim().to_ascii_lowercase())
            .as_deref(),
        Some("true" | "1" | "yes")
    )
}

fn configured_allowed_hosts() -> Vec<String> {
    std::env::var("T2C_HTTP_ALLOWED_HOSTS")
        .ok()
        .map(|raw| {
            raw.split(',')
                .map(|s| s.trim().to_ascii_lowercase())
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default()
}

pub fn is_blocked_metadata_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            v4 == Ipv4Addr::new(169, 254, 169, 254) || v4 == Ipv4Addr::new(169, 254, 170, 2)
        }
        IpAddr::V6(v6) => {
            v6 == Ipv6Addr::new(0xfd00, 0x0ec2, 0, 0, 0, 0, 0, 0x0254)
        }
    }
}

pub fn is_private_or_reserved_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_broadcast()
                || v4.is_multicast()
        }
        IpAddr::V6(v6) => {
            let first_seg = v6.segments()[0];
            let is_ula = (first_seg & 0xfe00) == 0xfc00;
            let is_link_local = (first_seg & 0xffc0) == 0xfe80;
            v6.is_loopback() || v6.is_unspecified() || v6.is_multicast() || is_ula || is_link_local
        }
    }
}

pub fn validate_http_url_static(
    raw_url: &str,
    allowed_hosts: &[String],
    allow_private: bool,
) -> Result<Url, CoreError> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() {
        return Err(CoreError::InvalidData("Informe a URL da API HTTP.".to_string()));
    }
    let url = Url::parse(trimmed)
        .map_err(|e| CoreError::InvalidData(format!("URL HTTP inválida: {e}")))?;

    if !matches!(url.scheme(), "http" | "https") {
        return Err(CoreError::InvalidData(format!(
            "Esquema '{}' não permitido (use apenas http ou https).",
            url.scheme()
        )));
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(CoreError::InvalidData(
            "Credenciais embutidas na URL não são permitidas; use SecretResolver.".to_string(),
        ));
    }

    let host_raw = url
        .host_str()
        .ok_or_else(|| CoreError::InvalidData("URL sem host válido.".to_string()))?;
    let host = host_raw.trim_matches(['[', ']']).to_ascii_lowercase();

    if BLOCKED_METADATA_HOSTS.contains(&host.as_str()) {
        return Err(CoreError::InvalidData(
            "Acesso a endpoints de metadata da nuvem bloqueado (proteção SSRF).".to_string(),
        ));
    }

    if !allowed_hosts.is_empty() {
        let ok = allowed_hosts.iter().any(|allowed| {
            host == *allowed || host.ends_with(&format!(".{allowed}"))
        });
        if !ok {
            return Err(CoreError::InvalidData(format!(
                "Host '{host}' não está na allowlist T2C_HTTP_ALLOWED_HOSTS."
            )));
        }
    }

    if let Ok(ip) = host.parse::<IpAddr>() {
        if is_blocked_metadata_ip(ip) {
            return Err(CoreError::InvalidData(
                "Acesso a IP de metadata bloqueado (proteção SSRF).".to_string(),
            ));
        }
        if !allow_private && is_private_or_reserved_ip(ip) {
            return Err(CoreError::InvalidData(format!(
                "Host privado/local '{ip}' bloqueado (proteção SSRF)."
            )));
        }
    }

    Ok(url)
}

async fn validate_http_target(raw_url: &str, allow_private: bool) -> Result<Url, CoreError> {
    let allowed = configured_allowed_hosts();
    let url = validate_http_url_static(raw_url, &allowed, allow_private)?;

    let host = url
        .host_str()
        .unwrap()
        .trim_matches(['[', ']'])
        .to_string();
    let port = url.port_or_known_default().unwrap_or(80);

    // Se já for IP literal, a checagem estática acima já validou.
    if host.parse::<IpAddr>().is_err() {
        let resolved = tokio::net::lookup_host((host.as_str(), port))
            .await
            .map_err(|_| {
                CoreError::InvalidData(format!("Não foi possível resolver DNS para '{host}'."))
            })?;
        for addr in resolved {
            let ip = addr.ip();
            if is_blocked_metadata_ip(ip) {
                return Err(CoreError::InvalidData(
                    "DNS resolveu para IP de metadata bloqueado (proteção SSRF).".to_string(),
                ));
            }
            if !allow_private && is_private_or_reserved_ip(ip) {
                return Err(CoreError::InvalidData(format!(
                    "DNS de '{host}' resolveu para IP privado/local '{ip}' bloqueado (proteção SSRF)."
                )));
            }
        }
    }

    Ok(url)
}

fn format_auth_header_value(secret: &str, scheme: &str) -> String {
    match scheme.trim().to_ascii_lowercase().as_str() {
        "basic" => format!("Basic {secret}"),
        "raw" => secret.to_string(),
        _ => format!("Bearer {secret}"),
    }
}

async fn send_once(
    http: &Client,
    url: &Url,
    method: &Method,
    body: Option<&Value>,
    auth_header: Option<(&HeaderName, HeaderValue)>,
) -> Result<reqwest::Response, CoreError> {
    let mut req = http
        .request(method.clone(), url.clone())
        .header("Accept", "application/json");
    if let Some((name, value)) = auth_header {
        req = req.header(name.clone(), value);
    }
    if *method == Method::POST {
        if let Some(b) = body {
            req = req.json(b);
        }
    }

    req.send().await.map_err(|e| {
        CoreError::InvalidData(format!(
            "Falha ao conectar na API HTTP via backend: {}",
            e.without_url()
        ))
    })
}

/// Busca JSON via proxy HTTP seguro no backend, resolvendo `auth_secret_ref` no `SecretResolver`.
/// Em caso de `401 Unauthorized`, invalida o cache do segredo e tenta novamente uma vez (rotação sem downtime).
pub async fn fetch_http_json(
    http: &Client,
    secrets: &SecretResolver,
    allow_private: bool,
    params: &HttpRequestParams,
) -> Result<Value, CoreError> {
    let url = validate_http_target(&params.url, allow_private).await?;
    let method = match params.method.trim().to_ascii_uppercase().as_str() {
        "POST" => Method::POST,
        "GET" | "" => Method::GET,
        other => {
            return Err(CoreError::InvalidData(format!(
                "Método HTTP '{other}' não suportado (use GET ou POST)."
            )));
        }
    };

    let secret_ref = params
        .auth_secret_ref
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let header_name = if secret_ref.is_some() {
        let raw_name = params
            .auth_header_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Authorization");
        Some(HeaderName::from_bytes(raw_name.as_bytes()).map_err(|_| {
            CoreError::InvalidData(format!("Nome de header HTTP inválido: '{raw_name}'."))
        })?)
    } else {
        None
    };

    let scheme = params
        .auth_scheme
        .as_deref()
        .unwrap_or("Bearer");

    let build_header = |secret: &str| -> Result<HeaderValue, CoreError> {
        let formatted = format_auth_header_value(secret, scheme);
        let mut hv = HeaderValue::from_str(&formatted).map_err(|_| {
            CoreError::InvalidData("O segredo contém caracteres inválidos para header HTTP.".to_string())
        })?;
        hv.set_sensitive(true);
        Ok(hv)
    };

    let mut res = if let (Some(sref), Some(ref hname)) = (secret_ref, &header_name) {
        let secret = secrets.resolve(sref).await?;
        let hv = build_header(secret.expose())?;
        send_once(http, &url, &method, params.body.as_ref(), Some((hname, hv))).await?
    } else {
        send_once(http, &url, &method, params.body.as_ref(), None).await?
    };

    // Rotação transparente: se upstream devolveu 401, invalida segredo em cache e tenta 1x com valor novo.
    if res.status() == StatusCode::UNAUTHORIZED {
        if let (Some(sref), Some(ref hname)) = (secret_ref, &header_name) {
            secrets.invalidate(sref).await;
            let refreshed = secrets.resolve(sref).await?;
            let hv = build_header(refreshed.expose())?;
            res = send_once(http, &url, &method, params.body.as_ref(), Some((hname, hv))).await?;
        }
    }

    if !res.status().is_success() {
        return Err(CoreError::InvalidData(format!(
            "API HTTP retornou status {}.",
            res.status().as_u16()
        )));
    }

    if let Some(len) = res.content_length() {
        if len as usize > MAX_RESPONSE_BYTES {
            return Err(CoreError::InvalidData(
                "Resposta da API excede o limite de 5 MB.".to_string(),
            ));
        }
    }

    let bytes = res.bytes().await.map_err(|_| {
        CoreError::InvalidData("Erro ao ler corpo da resposta da API HTTP.".to_string())
    })?;
    if bytes.len() > MAX_RESPONSE_BYTES {
        return Err(CoreError::InvalidData(
            "Resposta da API excede o limite de 5 MB.".to_string(),
        ));
    }

    serde_json::from_slice(&bytes)
        .map_err(|_| CoreError::InvalidData("A resposta da API não é um JSON válido.".to_string()))
}

pub fn get_json_by_path<'a>(root: &'a Value, path: &str) -> Option<&'a Value> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Some(root);
    }
    let mut cur = root;
    for part in trimmed.split('.').map(str::trim).filter(|p| !p.is_empty()) {
        cur = cur.get(part)?;
    }
    Some(cur)
}

fn is_object_array(val: &Value) -> Option<&[Value]> {
    let arr = val.as_array()?;
    if arr.first()?.is_object() {
        Some(arr.as_slice())
    } else {
        None
    }
}

fn find_object_array_path(payload: &Value) -> Option<(String, &[Value])> {
    if let Some(arr) = is_object_array(payload) {
        return Some((String::new(), arr));
    }
    let obj = payload.as_object()?;
    for (k, v) in obj {
        if let Some(arr) = is_object_array(v) {
            return Some((k.clone(), arr));
        }
    }
    for (k, v) in obj {
        if let Some(nested) = v.as_object() {
            for (nk, nv) in nested {
                if let Some(arr) = is_object_array(nv) {
                    return Some((format!("{k}.{nk}"), arr));
                }
            }
        }
    }
    None
}

pub fn inspect_http_json(
    payload: &Value,
    items_path: Option<&str>,
) -> Result<HttpInspectResult, CoreError> {
    let trimmed = items_path.map(str::trim).unwrap_or("");
    let (array_path, items) = if !trimmed.is_empty() {
        let target = get_json_by_path(payload, trimmed).ok_or_else(|| {
            CoreError::InvalidData(format!(
                "Caminho '{trimmed}' não encontrado na resposta JSON."
            ))
        })?;
        let arr = is_object_array(target).ok_or_else(|| {
            CoreError::InvalidData(format!(
                "Caminho '{trimmed}' não retornou um array não vazio de objetos."
            ))
        })?;
        (trimmed.to_string(), arr)
    } else {
        find_object_array_path(payload).ok_or_else(|| {
            CoreError::InvalidData(
                "Não foi encontrado um array de objetos na resposta JSON. Informe itemsPath."
                    .to_string(),
            )
        })?
    };

    let sample_obj: &Map<String, Value> = items[0].as_object().unwrap();
    let mut string_fields = Vec::new();
    let mut numeric_fields = Vec::new();

    let mut classify = |key: String, val: &Value| match val {
        Value::Number(n) if n.as_f64().is_some_and(f64::is_finite) => numeric_fields.push(key),
        Value::String(s) => {
            let t = s.trim();
            if !t.is_empty() && t.parse::<f64>().is_ok_and(f64::is_finite) {
                numeric_fields.push(key);
            } else if !t.is_empty() {
                string_fields.push(key);
            }
        }
        _ => {}
    };

    for (k, v) in sample_obj {
        if let Some(nested) = v.as_object() {
            for (nk, nv) in nested {
                classify(format!("{k}.{nk}"), nv);
            }
        } else {
            classify(k.clone(), v);
        }
    }

    let suggested_label_field = string_fields
        .first()
        .cloned()
        .or_else(|| sample_obj.keys().next().cloned())
        .unwrap_or_else(|| "name".to_string());
    let suggested_value_fields = numeric_fields
        .first()
        .cloned()
        .map(|f| vec![f])
        .unwrap_or_else(|| vec!["value".to_string()]);

    Ok(HttpInspectResult {
        array_path,
        item_count: items.len(),
        string_fields,
        numeric_fields,
        suggested_label_field,
        suggested_value_fields,
    })
}

pub fn http_json_to_dsl(
    payload: &Value,
    items_path: Option<&str>,
    label_field: &str,
    value_fields: &[String],
    title: Option<&str>,
) -> Result<String, CoreError> {
    let target = match items_path.map(str::trim).filter(|s| !s.is_empty()) {
        Some(path) => get_json_by_path(payload, path).ok_or_else(|| {
            CoreError::InvalidData(format!(
                "Caminho '{path}' não retornou um array não vazio."
            ))
        })?,
        None => payload,
    };

    let items = target.as_array().filter(|a| !a.is_empty()).ok_or_else(|| {
        CoreError::InvalidData(
            "A resposta JSON precisa ser um array não vazio (ou informe itemsPath).".to_string(),
        )
    })?;

    let clean_fields: Vec<&str> = value_fields
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();
    if clean_fields.is_empty() {
        return Err(CoreError::InvalidData(
            "Informe pelo menos um campo de valor (value_fields).".to_string(),
        ));
    }

    let mut lines = Vec::with_capacity(items.len() + 2);
    if let Some(t) = title.map(str::trim).filter(|s| !s.is_empty()) {
        lines.push(format!("@title {t}"));
    }
    if clean_fields.len() > 1 {
        lines.push(format!("series: {}", clean_fields.join(", ")));
    }

    let sep = if clean_fields.len() > 1 { " | " } else { ", " };
    for (idx, item) in items.iter().enumerate() {
        let lbl = match get_json_by_path(item, label_field) {
            Some(Value::String(s)) => s.clone(),
            Some(Value::Number(n)) => n.to_string(),
            Some(Value::Bool(b)) => b.to_string(),
            _ => format!("Item {}", idx + 1),
        }
        .replace([':', '\n', '\r'], " ")
        .trim()
        .to_string();
        let safe_lbl = if lbl.is_empty() {
            format!("Item {}", idx + 1)
        } else {
            lbl
        };

        let vals: Vec<String> = clean_fields
            .iter()
            .map(|f| match get_json_by_path(item, f) {
                Some(Value::Number(n)) => n
                    .as_f64()
                    .filter(|v| v.is_finite())
                    .map(|v| v.to_string())
                    .unwrap_or_else(|| "0".to_string()),
                Some(Value::String(s)) => s
                    .trim()
                    .parse::<f64>()
                    .ok()
                    .filter(|v| v.is_finite())
                    .map(|v| v.to_string())
                    .unwrap_or_else(|| "0".to_string()),
                _ => "0".to_string(),
            })
            .collect();
        lines.push(format!("{safe_lbl}: {}", vals.join(sep)));
    }

    Ok(lines.join("\n"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn blocks_ssrf_schemes_metadata_private_ips_and_embedded_creds() {
        assert!(validate_http_url_static("file:///etc/passwd", &[], true).is_err());
        assert!(validate_http_url_static("ftp://example.com/data", &[], true).is_err());
        assert!(validate_http_url_static("https://user:pass@example.com/a", &[], true).is_err());
        assert!(
            validate_http_url_static("http://169.254.169.254/latest/meta-data", &[], true).is_err()
        );
        assert!(
            validate_http_url_static("http://metadata.google.internal/computeMetadata/v1", &[], true)
                .is_err()
        );
        assert!(validate_http_url_static("http://127.0.0.1:8080/api", &[], false).is_err());
        assert!(validate_http_url_static("http://10.0.0.5/api", &[], false).is_err());
        assert!(validate_http_url_static("http://192.168.1.10/api", &[], false).is_err());
        assert!(validate_http_url_static("http://127.0.0.1:8080/api", &[], true).is_ok());

        let allowed = vec!["api.exemplo.com".to_string()];
        assert!(validate_http_url_static("https://api.exemplo.com/v1", &allowed, false).is_ok());
        assert!(validate_http_url_static("https://sub.api.exemplo.com/v1", &allowed, false).is_ok());
        assert!(validate_http_url_static("https://evil.com/v1", &allowed, false).is_err());
    }

    #[test]
    fn inspects_and_converts_nested_http_json_to_dsl() {
        let payload = json!({
            "products": [
                { "title": "Fone", "price": 199.9, "rating": { "rate": 4.8 } },
                { "title": "Mouse", "price": 89.5, "rating": { "rate": 4.5 } }
            ]
        });

        let info = inspect_http_json(&payload, None).unwrap();
        assert_eq!(info.array_path, "products");
        assert_eq!(info.item_count, 2);
        assert_eq!(info.suggested_label_field, "title");
        assert!(info.numeric_fields.contains(&"price".to_string()));
        assert!(info.numeric_fields.contains(&"rating.rate".to_string()));

        let dsl = http_json_to_dsl(
            &payload,
            Some("products"),
            "title",
            &["price".to_string(), "rating.rate".to_string()],
            Some("Catálogo"),
        )
        .unwrap();
        assert!(dsl.contains("@title Catálogo"));
        assert!(dsl.contains("series: price, rating.rate"));
        assert!(dsl.contains("Fone: 199.9 | 4.8"));
    }
}
