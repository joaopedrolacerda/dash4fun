use std::collections::HashMap;

/// Comparação de bytes em tempo constante para evitar timing attacks em API keys.
pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// Constrói o valor do header `Content-Security-Policy` restringindo `frame-ancestors`.
pub fn build_csp_frame_ancestors(ancestors: &[String], allow_any_if_empty: bool) -> String {
    let cleaned: Vec<String> = ancestors
        .iter()
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .filter(|s| !s.is_empty())
        .collect();

    if cleaned.is_empty() {
        if allow_any_if_empty {
            "frame-ancestors *".to_string()
        } else {
            "frame-ancestors 'none'".to_string()
        }
    } else if cleaned.iter().any(|s| s == "*") {
        "frame-ancestors *".to_string()
    } else {
        format!("frame-ancestors 'self' {}", cleaned.join(" "))
    }
}

/// Extrai a origem (`scheme://host[:port]`) do header `Origin` ou, como fallback, do `Referer`.
pub fn extract_origin(headers: &HashMap<String, String>) -> Option<String> {
    if let Some(origin) = get_header_ci(headers, "origin") {
        let trimmed = origin.trim().trim_end_matches('/');
        if !trimmed.is_empty() && trimmed != "null" {
            return Some(trimmed.to_string());
        }
    }

    if let Some(referer) = get_header_ci(headers, "referer") {
        return origin_from_url(referer);
    }

    None
}

pub fn get_header_ci<'a>(headers: &'a HashMap<String, String>, name: &str) -> Option<&'a str> {
    let target = name.to_ascii_lowercase();
    headers
        .iter()
        .find(|(k, _)| k.to_ascii_lowercase() == target)
        .map(|(_, v)| v.as_str())
}

pub fn origin_from_url(url: &str) -> Option<String> {
    let trimmed = url.trim();
    let (scheme, rest) = trimmed.split_once("://")?;
    let authority = rest.split('/').next()?.split('?').next()?.split('#').next()?;
    if authority.is_empty() {
        return None;
    }
    Some(format!("{}://{}", scheme.to_ascii_lowercase(), authority.to_ascii_lowercase()))
}
