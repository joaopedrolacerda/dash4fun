use std::path::Path;

use chart_core::CoreError;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    #[serde(default)]
    pub server: ServerConfig,
    #[serde(default)]
    pub embed: EmbedConfig,
    #[serde(default)]
    pub routes: Vec<RouteConfig>,
}

impl AppConfig {
    pub fn from_yaml_str(yaml: &str) -> Result<Self, CoreError> {
        serde_yaml::from_str(yaml)
            .map_err(|e| CoreError::InvalidData(format!("Erro ao ler routes.yaml: {e}")))
    }

    pub fn from_yaml_file(path: impl AsRef<Path>) -> Result<Self, CoreError> {
        let content = std::fs::read_to_string(path.as_ref()).map_err(|e| {
            CoreError::InvalidData(format!(
                "Não foi possível ler '{}': {e}",
                path.as_ref().display()
            ))
        })?;
        Self::from_yaml_str(&content)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServerConfig {
    #[serde(default = "default_host")]
    pub host: String,
    #[serde(default = "default_port")]
    pub port: u16,
    #[serde(default = "default_cache_entries")]
    pub cache_max_entries: u64,
    #[serde(default = "default_cache_ttl")]
    pub default_cache_ttl_seconds: u64,
}

impl Default for ServerConfig {
    fn default() -> Self {
        Self {
            host: default_host(),
            port: default_port(),
            cache_max_entries: default_cache_entries(),
            default_cache_ttl_seconds: default_cache_ttl(),
        }
    }
}

fn default_host() -> String {
    "127.0.0.1".to_string()
}
fn default_port() -> u16 {
    8080
}
fn default_cache_entries() -> u64 {
    1000
}
fn default_cache_ttl() -> u64 {
    60
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EmbedConfig {
    #[serde(default = "default_jwt_env")]
    pub jwt_secret_env: String,
    #[serde(default = "default_admin_env")]
    pub admin_api_key_env: String,
    #[serde(default)]
    pub allow_dev_secret: bool,
    #[serde(default = "default_ttl")]
    pub default_ttl_seconds: u64,
}

impl Default for EmbedConfig {
    fn default() -> Self {
        Self {
            jwt_secret_env: default_jwt_env(),
            admin_api_key_env: default_admin_env(),
            allow_dev_secret: false,
            default_ttl_seconds: default_ttl(),
        }
    }
}

fn default_jwt_env() -> String {
    "T2C_EMBED_JWT_SECRET".to_string()
}
fn default_admin_env() -> String {
    "T2C_ADMIN_API_KEY".to_string()
}
fn default_ttl() -> u64 {
    600
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RouteConfig {
    pub id: String,
    pub path: String,
    #[serde(default = "default_method")]
    pub method: String,
    #[serde(default)]
    pub description: Option<String>,
    pub source: SourceConfig,
    #[serde(default)]
    pub transform: TransformConfig,
    #[serde(default)]
    pub chart: ChartRouteConfig,
    #[serde(default)]
    pub auth: AuthRouteConfig,
}

fn default_method() -> String {
    "GET".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum SourceConfig {
    Text {
        #[serde(default)]
        default_text: Option<String>,
    },
    Http {
        url: String,
    },
    GcpBigquery {
        connection: String,
        query: String,
    },
    GcpFirestore {
        connection: String,
        collection: String,
    },
    GcpCloudSql {
        connection: String,
        query: String,
    },
    Mcp {
        server: String,
        tool: String,
    },
}

impl SourceConfig {
    pub fn source_type(&self) -> &'static str {
        match self {
            SourceConfig::Text { .. } => "text",
            SourceConfig::Http { .. } => "http",
            SourceConfig::GcpBigquery { .. } => "gcp-bigquery",
            SourceConfig::GcpFirestore { .. } => "gcp-firestore",
            SourceConfig::GcpCloudSql { .. } => "gcp-cloud-sql",
            SourceConfig::Mcp { .. } => "mcp",
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TransformConfig {
    #[serde(default)]
    pub max_points: Option<usize>,
    #[serde(default)]
    pub top_n: Option<usize>,
    #[serde(default)]
    pub steps: Vec<chart_core::TransformStep>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChartRouteConfig {
    #[serde(default = "default_chart_type")]
    pub default_type: String,
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_format")]
    pub format: String,
    #[serde(default)]
    pub width: Option<u32>,
    #[serde(default)]
    pub height: Option<u32>,
    #[serde(default)]
    pub cache_ttl_seconds: Option<u64>,
    #[serde(default)]
    pub allowed_types: Vec<String>,
    #[serde(default)]
    pub style: Option<chart_core::StyleOverride>,
}

impl Default for ChartRouteConfig {
    fn default() -> Self {
        Self {
            default_type: default_chart_type(),
            theme: default_theme(),
            format: default_format(),
            width: None,
            height: None,
            cache_ttl_seconds: None,
            allowed_types: Vec::new(),
            style: None,
        }
    }
}

fn default_chart_type() -> String {
    "auto".to_string()
}
fn default_theme() -> String {
    "default".to_string()
}
fn default_format() -> String {
    "json".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthRouteConfig {
    #[serde(default = "default_auth_mode")]
    pub mode: String,
    #[serde(default)]
    pub api_key_env: Option<String>,
    #[serde(default)]
    pub publishable_key_env: Option<String>,
    #[serde(default)]
    pub allowed_origins: Vec<String>,
    #[serde(default)]
    pub required_locked_params: Vec<String>,
}

impl Default for AuthRouteConfig {
    fn default() -> Self {
        Self {
            mode: default_auth_mode(),
            api_key_env: None,
            publishable_key_env: None,
            allowed_origins: Vec::new(),
            required_locked_params: Vec::new(),
        }
    }
}

fn default_auth_mode() -> String {
    "public".to_string()
}
