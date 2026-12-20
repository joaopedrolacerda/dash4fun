use std::collections::HashMap;

use async_trait::async_trait;
use chart_core::{AuthContext, AuthPermissions, AuthPlugin, AuthRequest, CoreError};

use crate::headers::{constant_time_eq, extract_origin, get_header_ci};
use crate::jwt::verify_embed_jwt;

/// 1. Modo público (opcionalmente restringindo `frame-ancestors`).
pub struct PublicAuthProvider {
    pub allowed_origins: Vec<String>,
}

#[async_trait]
impl AuthPlugin for PublicAuthProvider {
    fn mode(&self) -> &str {
        "public"
    }

    async fn verify(&self, _req: &AuthRequest) -> Result<AuthContext, CoreError> {
        Ok(AuthContext {
            subject: Some("anonymous".to_string()),
            locked_params: HashMap::new(),
            allowed_frame_ancestors: self.allowed_origins.clone(),
            permissions: AuthPermissions {
                export_png: true,
                switch_chart: true,
                edit_text: true,
            },
        })
    }
}

/// 2. Modo API Key privada (`X-API-Key` ou `Authorization: ApiKey <chave>`).
pub struct ApiKeyAuthProvider {
    pub expected_key: String,
    pub allowed_origins: Vec<String>,
}

#[async_trait]
impl AuthPlugin for ApiKeyAuthProvider {
    fn mode(&self) -> &str {
        "api-key"
    }

    async fn verify(&self, req: &AuthRequest) -> Result<AuthContext, CoreError> {
        if self.expected_key.is_empty() {
            return Err(CoreError::AuthError("API key da rota não configurada".into()));
        }

        let provided = get_header_ci(&req.headers, "x-api-key")
            .or_else(|| {
                get_header_ci(&req.headers, "authorization")
                    .and_then(|h| h.strip_prefix("ApiKey ").or_else(|| h.strip_prefix("apikey ")))
            })
            .map(str::trim)
            .ok_or_else(|| CoreError::AuthError("Header X-API-Key ausente".into()))?;

        if !constant_time_eq(provided.as_bytes(), self.expected_key.as_bytes()) {
            return Err(CoreError::AuthError("API key inválida".into()));
        }

        Ok(AuthContext {
            subject: Some("api-key".to_string()),
            locked_params: HashMap::new(),
            allowed_frame_ancestors: self.allowed_origins.clone(),
            permissions: AuthPermissions {
                export_png: true,
                switch_chart: true,
                edit_text: true,
            },
        })
    }
}

/// 3. Modo Embed JWT (HS256 efêmero com `locked_params` multi-tenant).
pub struct EmbedJwtAuthProvider {
    pub secret: String,
    pub route_id: String,
    pub allowed_origins: Vec<String>,
    pub required_locked_params: Vec<String>,
}

#[async_trait]
impl AuthPlugin for EmbedJwtAuthProvider {
    fn mode(&self) -> &str {
        "embed-jwt"
    }

    async fn verify(&self, req: &AuthRequest) -> Result<AuthContext, CoreError> {
        let token = get_header_ci(&req.headers, "authorization")
            .and_then(|h| {
                h.strip_prefix("Bearer ")
                    .or_else(|| h.strip_prefix("bearer "))
            })
            .or_else(|| req.query.get("token").map(String::as_str))
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .ok_or_else(|| CoreError::AuthError("Token Bearer de embed ausente".into()))?;

        let origin = req
            .origin
            .clone()
            .or_else(|| extract_origin(&req.headers));

        let claims = verify_embed_jwt(
            token,
            &self.secret,
            Some(&self.route_id),
            origin.as_deref(),
        )?;

        for required in &self.required_locked_params {
            if !claims.locked_params.contains_key(required) {
                return Err(CoreError::AuthError(format!(
                    "Token JWT não contém o parâmetro travado obrigatório '{required}'"
                )));
            }
        }

        let frame_ancestors = if !claims.allowed_origins.is_empty() && !self.allowed_origins.is_empty() {
            // Interseção entre origens permitidas pela rota e pelo token (princípio do menor privilégio)
            let route_norm: Vec<String> = self
                .allowed_origins
                .iter()
                .map(|o| o.trim_end_matches('/').to_ascii_lowercase())
                .collect();
            let intersected: Vec<String> = claims
                .allowed_origins
                .iter()
                .filter(|o| {
                    let norm = o.trim_end_matches('/').to_ascii_lowercase();
                    route_norm.iter().any(|r| r == "*" || r == &norm)
                })
                .cloned()
                .collect();
            if intersected.is_empty() {
                return Err(CoreError::AuthError(
                    "As origens do token não coincidem com as origens permitidas na rota".into(),
                ));
            }
            intersected
        } else if !claims.allowed_origins.is_empty() {
            claims.allowed_origins
        } else {
            self.allowed_origins.clone()
        };

        Ok(AuthContext {
            subject: claims.sub,
            locked_params: claims.locked_params,
            allowed_frame_ancestors: frame_ancestors,
            permissions: claims.permissions,
        })
    }
}

/// 4. Modo Origin Allowlist (+ chave pública opcional) para sites estáticos/CMS sem backend.
pub struct OriginAllowlistAuthProvider {
    pub allowed_origins: Vec<String>,
    pub publishable_key: Option<String>,
}

#[async_trait]
impl AuthPlugin for OriginAllowlistAuthProvider {
    fn mode(&self) -> &str {
        "origin-allowlist"
    }

    async fn verify(&self, req: &AuthRequest) -> Result<AuthContext, CoreError> {
        if let Some(expected) = &self.publishable_key {
            let provided = get_header_ci(&req.headers, "x-embed-key")
                .or_else(|| req.query.get("key").map(String::as_str))
                .map(str::trim)
                .ok_or_else(|| CoreError::AuthError("Chave pública de embed ausente".into()))?;
            if !constant_time_eq(provided.as_bytes(), expected.as_bytes()) {
                return Err(CoreError::AuthError("Chave pública de embed inválida".into()));
            }
        }

        let origin = req
            .origin
            .clone()
            .or_else(|| extract_origin(&req.headers))
            .ok_or_else(|| CoreError::AuthError("Header Origin/Referer obrigatório para esta rota".into()))?;

        let norm = origin.trim_end_matches('/').to_ascii_lowercase();
        let allowed = self
            .allowed_origins
            .iter()
            .any(|o| o == "*" || o.trim_end_matches('/').to_ascii_lowercase() == norm);

        if !allowed {
            return Err(CoreError::AuthError(format!(
                "Origem '{origin}' não autorizada para incorporar esta rota"
            )));
        }

        Ok(AuthContext {
            subject: Some(origin),
            locked_params: HashMap::new(),
            allowed_frame_ancestors: self.allowed_origins.clone(),
            permissions: AuthPermissions {
                export_png: true,
                switch_chart: false,
                edit_text: false,
            },
        })
    }
}
