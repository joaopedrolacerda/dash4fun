pub mod headers;
pub mod jwt;
pub mod providers;

pub use headers::{build_csp_frame_ancestors, constant_time_eq, extract_origin, origin_from_url};
pub use jwt::{now_unix_seconds, sign_embed_jwt, verify_embed_jwt, EmbedClaims};
pub use providers::{
    ApiKeyAuthProvider, EmbedJwtAuthProvider, OriginAllowlistAuthProvider, PublicAuthProvider,
};

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use chart_core::{AuthPermissions, AuthPlugin, AuthRequest};

    use super::*;

    const SECRET: &str = "super-secret-test-key-32-bytes-min!";

    fn sample_claims(route: &str, exp_offset: i64) -> EmbedClaims {
        let now = now_unix_seconds();
        let exp = if exp_offset >= 0 {
            now + exp_offset as u64
        } else {
            now.saturating_sub((-exp_offset) as u64)
        };
        let mut locked = HashMap::new();
        locked.insert("tenant_id".to_string(), "acme".to_string());
        EmbedClaims {
            sub: Some("user_1".into()),
            route: route.into(),
            locked_params: locked,
            permissions: AuthPermissions {
                export_png: true,
                switch_chart: false,
                edit_text: false,
            },
            allowed_origins: vec!["https://portal.cliente.com".into()],
            iat: now,
            exp,
        }
    }

    #[test]
    fn test_jwt_sign_and_verify_ok() {
        let claims = sample_claims("kpi-sla", 300);
        let token = sign_embed_jwt(&claims, SECRET).unwrap();
        let verified = verify_embed_jwt(
            &token,
            SECRET,
            Some("kpi-sla"),
            Some("https://portal.cliente.com"),
        )
        .unwrap();
        assert_eq!(verified.route, "kpi-sla");
        assert_eq!(verified.locked_params.get("tenant_id").map(String::as_str), Some("acme"));
    }

    #[test]
    fn test_jwt_rejects_expired_wrong_route_tampered_and_origin() {
        // Expirado
        let expired = sign_embed_jwt(&sample_claims("kpi-sla", -10), SECRET).unwrap();
        assert!(verify_embed_jwt(&expired, SECRET, Some("kpi-sla"), None).is_err());

        // Rota errada
        let valid = sign_embed_jwt(&sample_claims("kpi-sla", 300), SECRET).unwrap();
        assert!(verify_embed_jwt(&valid, SECRET, Some("outra-rota"), None).is_err());

        // Assinatura adulterada
        let tampered = format!("{valid}x");
        assert!(verify_embed_jwt(&tampered, SECRET, Some("kpi-sla"), None).is_err());

        // Segredo errado
        assert!(verify_embed_jwt(&valid, "wrong-secret", Some("kpi-sla"), None).is_err());

        // Origem não autorizada
        assert!(verify_embed_jwt(
            &valid,
            SECRET,
            Some("kpi-sla"),
            Some("https://evil.example.com")
        )
        .is_err());
    }

    #[tokio::test]
    async fn test_embed_jwt_provider_enforces_required_locked_params() {
        let provider = EmbedJwtAuthProvider {
            secret: SECRET.into(),
            route_id: "kpi-sla".into(),
            allowed_origins: vec!["https://portal.cliente.com".into()],
            required_locked_params: vec!["tenant_id".into()],
        };

        let mut claims_missing = sample_claims("kpi-sla", 300);
        claims_missing.locked_params.clear();
        let bad_token = sign_embed_jwt(&claims_missing, SECRET).unwrap();

        let mut headers = HashMap::new();
        headers.insert("authorization".into(), format!("Bearer {bad_token}"));
        let req = AuthRequest {
            route_id: "kpi-sla".into(),
            headers,
            query: HashMap::new(),
            origin: Some("https://portal.cliente.com".into()),
        };
        assert!(provider.verify(&req).await.is_err());
    }

    #[test]
    fn test_csp_frame_ancestors_formatting() {
        assert_eq!(build_csp_frame_ancestors(&[], false), "frame-ancestors 'none'");
        assert_eq!(build_csp_frame_ancestors(&[], true), "frame-ancestors *");
        assert_eq!(
            build_csp_frame_ancestors(&["https://a.com/".into(), "https://b.com".into()], false),
            "frame-ancestors 'self' https://a.com https://b.com"
        );
    }
}
