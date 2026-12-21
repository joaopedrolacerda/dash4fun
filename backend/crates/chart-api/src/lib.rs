pub mod config;
pub mod embed_html;
pub mod handlers;
pub mod http_source;
pub mod mongo;
pub mod secrets;
pub mod state;

use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{Query, State};
use axum::http::HeaderMap;
use axum::routing::{get, post};
use axum::Router;
use tower_http::cors::{Any, CorsLayer};

use crate::config::RouteConfig;
use crate::state::AppState;

/// Constrói o router Axum 0.8 com rotas padrão, `/embed/{route_id}` e todas as rotas dinâmicas do `routes.yaml`.
pub fn build_router(state: Arc<AppState>) -> Router {
    let mut router = Router::new()
        .route("/health", get(handlers::health))
        .route("/api/types", get(handlers::list_types))
        .route("/api/routes", get(handlers::list_routes))
        .route("/api/preview-series", post(handlers::preview_series))
        .route("/api/parse", post(handlers::parse_text))
        .route("/api/parse-dashboard", post(handlers::parse_dashboard))
        .route("/api/render", post(handlers::render_chart))
        .route("/api/embed/token", post(handlers::mint_embed_token))
        .route("/api/secrets/status", get(handlers::secrets_status))
        .route(
            "/api/sources/http/inspect",
            post(handlers::http_source_inspect),
        )
        .route("/api/sources/http/query", post(handlers::http_source_query))
        .route("/api/sources/mongodb/status", get(handlers::mongo_status))
        .route(
            "/api/sources/mongodb/collections",
            post(handlers::mongo_collections),
        )
        .route("/api/sources/mongodb/inspect", post(handlers::mongo_inspect))
        .route("/api/sources/mongodb/values", post(handlers::mongo_values))
        .route("/api/sources/mongodb/query", post(handlers::mongo_query))
        .route("/embed/{route_id}", get(handlers::embed_iframe_page))
        .route(
            "/api/routes/{route_id}",
            get(handlers::handle_named_route).post(handlers::handle_named_route),
        );

    // Registra cada caminho customizado configurado em routes.yaml (ex: /charts/vendas-trimestre)
    for route in state.config.routes.clone() {
        let path = route.path.clone();
        if path == "/health"
            || path.starts_with("/api/")
            || path.starts_with("/embed/")
            || path.contains('{')
        {
            continue;
        }

        let r_for_get = route.clone();
        let r_for_post = route.clone();
        let method = route.method.to_ascii_uppercase();

        let method_router = match method.as_str() {
            "POST" => post(
                move |State(st): State<Arc<AppState>>,
                      headers: HeaderMap,
                      Query(q): Query<std::collections::HashMap<String, String>>,
                      body: Bytes| {
                    let rc: RouteConfig = r_for_post.clone();
                    async move { handlers::execute_route(st, rc, headers, q, body).await }
                },
            ),
            "GET" => get(
                move |State(st): State<Arc<AppState>>,
                      headers: HeaderMap,
                      Query(q): Query<std::collections::HashMap<String, String>>,
                      body: Bytes| {
                    let rc: RouteConfig = r_for_get.clone();
                    async move { handlers::execute_route(st, rc, headers, q, body).await }
                },
            ),
            _ => get(
                move |State(st): State<Arc<AppState>>,
                      headers: HeaderMap,
                      Query(q): Query<std::collections::HashMap<String, String>>,
                      body: Bytes| {
                    let rc: RouteConfig = r_for_get.clone();
                    async move { handlers::execute_route(st, rc, headers, q, body).await }
                },
            )
            .post(
                move |State(st): State<Arc<AppState>>,
                      headers: HeaderMap,
                      Query(q): Query<std::collections::HashMap<String, String>>,
                      body: Bytes| {
                    let rc: RouteConfig = r_for_post.clone();
                    async move { handlers::execute_route(st, rc, headers, q, body).await }
                },
            ),
        };

        router = router.route(&path, method_router);
    }

    router
        .layer(
            CorsLayer::new()
                .allow_origin(Any)
                .allow_methods(Any)
                .allow_headers(Any),
        )
        .with_state(state)
}
