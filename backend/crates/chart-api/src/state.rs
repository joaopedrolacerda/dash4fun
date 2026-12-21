use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use chart_core::{ChartEngine, ThemePlugin};
use chart_plugins::{default_engine, themes::builtin_themes};
use chart_render::NativeSvgRenderer;
use moka::future::Cache;
use mongodb::Client as MongoClient;
use reqwest::redirect::Policy;
use reqwest::Client as HttpClient;
use tokio::sync::RwLock;
use tracing::warn;

use crate::config::{AppConfig, RouteConfig};
use crate::secrets::SecretResolver;

pub const DEV_JWT_SECRET_FALLBACK: &str = "dev-insecure-jwt-secret-change-in-production";
pub const DEV_ADMIN_KEY_FALLBACK: &str = "dev-insecure-admin-key-change-in-production";

#[derive(Debug, Clone)]
pub struct CachedResponse {
    pub content_type: String,
    pub body: Vec<u8>,
}

pub struct AppState {
    pub engine: ChartEngine,
    pub renderer: NativeSvgRenderer,
    pub config: AppConfig,
    pub routes_by_id: HashMap<String, RouteConfig>,
    pub cache: Cache<String, CachedResponse>,
    pub mongo_clients: RwLock<HashMap<String, MongoClient>>,
    pub http_client: HttpClient,
    pub secrets: Arc<SecretResolver>,
    pub embed_jwt_secret: String,
    pub admin_api_key: String,
}

impl AppState {
    pub fn from_config(config: AppConfig) -> Self {
        let engine = default_engine();

        let mut theme_map = HashMap::new();
        let mut fallback = None;
        for t in builtin_themes() {
            if t.id() == "default" {
                fallback = Some(t.tokens().clone());
            }
            theme_map.insert(t.id().to_string(), t.tokens().clone());
        }
        let renderer = NativeSvgRenderer::new(theme_map, fallback.expect("tema default obrigatório"));

        let mut routes_by_id = HashMap::new();
        for r in &config.routes {
            routes_by_id.insert(r.id.clone(), r.clone());
        }

        let cache = Cache::builder()
            .max_capacity(config.server.cache_max_entries)
            .time_to_live(Duration::from_secs(config.server.default_cache_ttl_seconds.max(1)))
            .build();

        let embed_jwt_secret = resolve_secret(
            &config.embed.jwt_secret_env,
            config.embed.allow_dev_secret,
            DEV_JWT_SECRET_FALLBACK,
        );
        let admin_api_key = resolve_secret(
            &config.embed.admin_api_key_env,
            config.embed.allow_dev_secret,
            DEV_ADMIN_KEY_FALLBACK,
        );

        let http_client = HttpClient::builder()
            .timeout(Duration::from_secs(10))
            .redirect(Policy::none())
            .build()
            .expect("Falha ao inicializar cliente HTTP do proxy");
        let secrets = Arc::new(SecretResolver::from_env());

        Self {
            engine,
            renderer,
            config,
            routes_by_id,
            cache,
            mongo_clients: RwLock::new(HashMap::new()),
            http_client,
            secrets,
            embed_jwt_secret,
            admin_api_key,
        }
    }
}

fn resolve_secret(env_name: &str, allow_dev: bool, dev_fallback: &str) -> String {
    match std::env::var(env_name) {
        Ok(val) if !val.trim().is_empty() => val,
        _ if allow_dev => {
            warn!(
                env = env_name,
                "Variável de ambiente não definida; usando segredo de DESENVOLVIMENTO (desative allow_dev_secret em produção)"
            );
            dev_fallback.to_string()
        }
        _ => String::new(),
    }
}
