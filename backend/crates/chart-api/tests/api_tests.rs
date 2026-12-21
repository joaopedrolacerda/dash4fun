use std::sync::Arc;

use axum::body::{to_bytes, Body};
use axum::http::{header, Request, StatusCode};
use chart_api::build_router;
use chart_api::config::AppConfig;
use chart_api::state::{AppState, DEV_ADMIN_KEY_FALLBACK};
use serde_json::{json, Value};
use tower::ServiceExt;

fn test_app() -> axum::Router {
    let yaml = include_str!("../../../config/routes.yaml");
    let config = AppConfig::from_yaml_str(yaml).expect("routes.yaml válido");
    let state = Arc::new(AppState::from_config(config));
    build_router(state)
}

#[tokio::test]
async fn test_health_types_and_routes() {
    let app = test_app();

    let res = app
        .clone()
        .oneshot(Request::get("/health").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let body = to_bytes(res.into_body(), usize::MAX).await.unwrap();
    let v: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(v["status"], "ok");
    assert_eq!(v["charts_registered"], 35);

    let res = app
        .clone()
        .oneshot(Request::get("/api/types").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let v: Value = serde_json::from_slice(&to_bytes(res.into_body(), usize::MAX).await.unwrap()).unwrap();
    assert_eq!(v["count"], 35);

    let res = app
        .oneshot(Request::get("/api/routes").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let v: Value = serde_json::from_slice(&to_bytes(res.into_body(), usize::MAX).await.unwrap()).unwrap();
    assert_eq!(v["count"], 5);
}

#[tokio::test]
async fn test_parse_and_render_svg_png() {
    let app = test_app();

    let payload = json!({
        "text": "Gráfico de linha de receita: em janeiro foi R$ 10 mil, fevereiro 14,5k e março chegou a 22 mil."
    });
    let res = app
        .clone()
        .oneshot(
            Request::post("/api/parse")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(payload.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let v: Value = serde_json::from_slice(&to_bytes(res.into_body(), usize::MAX).await.unwrap()).unwrap();
    assert_eq!(v["chart_type"], "line");
    assert_eq!(v["title"], "Receita");

    // SVG
    let res_svg = app
        .clone()
        .oneshot(
            Request::post("/api/render?format=svg&width=640&height=360")
                .header(header::CONTENT_TYPE, "text/plain")
                .body(Body::from("A: 10\nB: 25\nC: 18"))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res_svg.status(), StatusCode::OK);
    assert!(res_svg.headers().get(header::CONTENT_TYPE).unwrap().to_str().unwrap().contains("image/svg+xml"));
    let svg = String::from_utf8(to_bytes(res_svg.into_body(), usize::MAX).await.unwrap().to_vec()).unwrap();
    assert!(svg.starts_with("<svg"));

    // PNG
    let res_png = app
        .oneshot(
            Request::post("/api/render?format=png&width=640&height=360")
                .header(header::CONTENT_TYPE, "text/plain")
                .body(Body::from("A: 10\nB: 25\nC: 18"))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res_png.status(), StatusCode::OK);
    assert_eq!(res_png.headers().get(header::CONTENT_TYPE).unwrap(), "image/png");
    let png = to_bytes(res_png.into_body(), usize::MAX).await.unwrap();
    assert!(png.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]));
}

#[tokio::test]
async fn test_dynamic_route_cache_hit_miss() {
    let app = test_app();

    let res1 = app
        .clone()
        .oneshot(Request::get("/charts/vendas-trimestre").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res1.status(), StatusCode::OK);
    assert_eq!(res1.headers().get("x-cache").unwrap(), "MISS");

    let res2 = app
        .oneshot(Request::get("/charts/vendas-trimestre").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res2.status(), StatusCode::OK);
    assert_eq!(res2.headers().get("x-cache").unwrap(), "HIT");
}

#[tokio::test]
async fn test_embed_jwt_locked_params_and_csp_headers() {
    let app = test_app();

    // 1. Sem token -> 401
    let unauth = app
        .clone()
        .oneshot(Request::get("/charts/kpi-sla").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(unauth.status(), StatusCode::UNAUTHORIZED);

    // 2. Emite JWT via /api/embed/token com tenant_id travado
    let token_req = json!({
        "sub": "usr_42",
        "route": "kpi-sla",
        "locked_params": { "tenant_id": "acme-corp" },
        "allowed_origins": ["https://portal.cliente.com"],
        "ttl_seconds": 300
    });
    let mint_res = app
        .clone()
        .oneshot(
            Request::post("/api/embed/token")
                .header(header::CONTENT_TYPE, "application/json")
                .header("x-api-key", DEV_ADMIN_KEY_FALLBACK)
                .body(Body::from(token_req.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(mint_res.status(), StatusCode::OK);
    let mint_json: Value =
        serde_json::from_slice(&to_bytes(mint_res.into_body(), usize::MAX).await.unwrap()).unwrap();
    let jwt = mint_json["token"].as_str().unwrap();

    // 3. Tenta sobrescrever tenant_id via query string (?tenant_id=evil) -> locked_params VENCE!
    let ok_res = app
        .clone()
        .oneshot(
            Request::get("/charts/kpi-sla?format=json&tenant_id=evil-tenant")
                .header(header::AUTHORIZATION, format!("Bearer {jwt}"))
                .header(header::ORIGIN, "https://portal.cliente.com")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ok_res.status(), StatusCode::OK);
    let csp = ok_res
        .headers()
        .get(header::CONTENT_SECURITY_POLICY)
        .unwrap()
        .to_str()
        .unwrap()
        .to_string();
    assert!(csp.contains("frame-ancestors"));
    assert!(csp.contains("https://portal.cliente.com"));
    assert_eq!(ok_res.headers().get(header::REFERRER_POLICY).unwrap(), "no-referrer");

    let spec: Value =
        serde_json::from_slice(&to_bytes(ok_res.into_body(), usize::MAX).await.unwrap()).unwrap();
    let title = spec["title"].as_str().unwrap();
    assert!(title.contains("acme-corp"), "locked_params não foi aplicado! title='{title}'");
    assert!(!title.contains("evil-tenant"), "query string conseguiu sobrescrever locked_params!");

    // 4. Origem não autorizada -> 401
    let bad_origin = app
        .clone()
        .oneshot(
            Request::get("/charts/kpi-sla")
                .header(header::AUTHORIZATION, format!("Bearer {jwt}"))
                .header(header::ORIGIN, "https://attacker.example.com")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(bad_origin.status(), StatusCode::UNAUTHORIZED);

    // 5. Página HTML do iframe /embed/kpi-sla inclui CSP e Referrer-Policy
    let iframe_res = app
        .oneshot(Request::get("/embed/kpi-sla").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(iframe_res.status(), StatusCode::OK);
    assert!(iframe_res
        .headers()
        .get(header::CONTENT_SECURITY_POLICY)
        .unwrap()
        .to_str()
        .unwrap()
        .contains("frame-ancestors"));
    assert_eq!(
        iframe_res.headers().get(header::REFERRER_POLICY).unwrap(),
        "no-referrer"
    );
    let html = String::from_utf8(to_bytes(iframe_res.into_body(), usize::MAX).await.unwrap().to_vec()).unwrap();
    assert!(html.contains("t2c:ready"));
}

#[tokio::test]
async fn test_parse_dashboard_multi_block() {
    let app = test_app();

    let payload = json!({
        "text": "ranking de vendedores: Ana 45 mil, Bruno 62 mil, Carla 38 mil\n---\nmeta de vendas: atingimos 82 mil de 100 mil\n---\nSP 45% RJ 30% MG 25%",
        "theme": "dark"
    });
    let res = app
        .oneshot(
            Request::post("/api/parse-dashboard")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(payload.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let v: Value = serde_json::from_slice(&to_bytes(res.into_body(), usize::MAX).await.unwrap()).unwrap();
    assert_eq!(v["count"], 3);
    assert_eq!(v["widgets"][0]["chart_type"], "bar-horizontal");
    assert_eq!(v["widgets"][1]["diagnostics"]["detected_shape"], "metric");
    assert_eq!(v["widgets"][2]["chart_type"], "donut");
}

#[tokio::test]
async fn test_parse_with_transforms_sum_and_pct() {
    let app = test_app();

    let payload = json!({
        "text": "SP: 100\nRJ: 50\nSP: 50",
        "transforms": [
            { "op": "group_by", "agg": "sum" },
            { "op": "normalize_pct" }
        ]
    });
    let res = app
        .oneshot(
            Request::post("/api/parse")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(payload.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let v: Value = serde_json::from_slice(&to_bytes(res.into_body(), usize::MAX).await.unwrap()).unwrap();
    assert_eq!(v["data"]["labels"], json!(["SP", "RJ"]));
    assert_eq!(v["data"]["unit"], "%");
    assert_eq!(v["data"]["series"][0]["values"], json!([75.0, 25.0]));
}

#[tokio::test]
async fn test_secrets_status_and_http_ssrf_blocked() {
    let app = test_app();

    let status_res = app
        .clone()
        .oneshot(Request::get("/api/secrets/status").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(status_res.status(), StatusCode::OK);
    let body = to_bytes(status_res.into_body(), usize::MAX).await.unwrap();
    let v: Value = serde_json::from_slice(&body).unwrap();
    let ids: Vec<&str> = v["providers"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["id"].as_str().unwrap())
        .collect();
    assert_eq!(ids, vec!["env", "file", "azure-kv", "gcp-sm", "vault"]);

    let ssrf_res = app
        .oneshot(
            Request::post("/api/sources/http/inspect")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    json!({ "url": "http://169.254.169.254/latest/meta-data" }).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ssrf_res.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn parse_auto_compatible_is_opt_in() {
    for auto in [false, true] {
        let mut payload = json!({"text": "A: 10\nB: 5\nC: 3", "chart_type": "scatter"});
        if auto {
            payload["auto_compatible"] = json!(true);
        }
        let response = test_app().oneshot(
            Request::post("/api/parse")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(payload.to_string()))
                .unwrap(),
        ).await.unwrap();
        if !auto {
            assert!(response.status().is_client_error());
            continue;
        }
        assert_eq!(response.status(), StatusCode::OK);
        let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        let spec: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(spec["data"]["shape"], "series");
        assert_eq!(spec["chart_type"], spec["compatible_charts"][0]);
        assert_ne!(spec["chart_type"], "scatter");
    }
}

#[tokio::test]
async fn preview_reuses_series_and_rejects_mismatched_rows() {
    let mut data = json!({
        "shape":"series", "labels":["DONE","OPEN"], "x_axis_kind":"category",
        "series":[{"name":"Documentos","values":[1,2]}]
    });
    for valid in [true, false] {
        if !valid {
            data["labels"] = json!(["DONE"]);
        }
        let payload = json!({"data":data, "chart_type":"bar"});
        let response = test_app().oneshot(
            Request::post("/api/preview-series")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(payload.to_string()))
                .unwrap(),
        ).await.unwrap();
        if !valid {
            assert_eq!(response.status(), StatusCode::BAD_REQUEST);
            continue;
        }
        assert_eq!(response.status(), StatusCode::OK);
        let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        let spec: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(spec["chart_type"], "bar");
        assert_eq!(spec["data"]["labels"], data["labels"]);
        assert_eq!(spec["data"]["series"][0]["values"], json!([1.0,2.0]));
    }
}
