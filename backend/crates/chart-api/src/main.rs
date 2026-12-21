use std::net::SocketAddr;
use std::sync::Arc;

use chart_api::build_router;
use chart_api::config::AppConfig;
use chart_api::state::AppState;
use tracing::info;
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() {
    let _ = dotenvy::dotenv();

    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    let config_path = std::env::var("T2C_CONFIG_PATH")
        .unwrap_or_else(|_| "config/routes.yaml".to_string());

    let config = AppConfig::from_yaml_file(&config_path)
        .unwrap_or_else(|e| panic!("Falha ao carregar configuração '{config_path}': {e}"));

    let addr: SocketAddr = format!("{}:{}", config.server.host, config.server.port)
        .parse()
        .expect("Endereço host:port inválido");

    let route_count = config.routes.len();
    let state = Arc::new(AppState::from_config(config));
    let app = build_router(state);

    info!(%addr, routes = route_count, "Text2Chart API iniciada");

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Falha ao abrir porta TCP");
    axum::serve(listener, app)
        .await
        .expect("Erro no servidor HTTP Axum");
}
