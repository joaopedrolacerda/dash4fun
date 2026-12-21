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
        #[serde(default = "default_method")]
        method: String,
        #[serde(default)]
        body: Option<serde_json::Value>,
        #[serde(default)]
        items_path: Option<String>,
        #[serde(default = "default_http_label")]
        label_field: String,
        #[serde(default = "default_http_values")]
        value_fields: Vec<String>,
        #[serde(default)]
        auth_secret_ref: Option<String>,
        #[serde(default)]
        auth_header_name: Option<String>,
        #[serde(default)]
        auth_scheme: Option<String>,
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
    Mongodb {
        #[serde(default = "default_mongo_uri_env")]
        uri_env: String,
        database: String,
        collection: String,
        #[serde(default)]
        mode: crate::mongo::MongoQueryMode,
        #[serde(default)]
        filter: Option<serde_json::Value>,
        #[serde(default)]
        pipeline: Option<Vec<serde_json::Value>>,
        #[serde(default)]
        sort: Option<serde_json::Value>,
        #[serde(default)]
        limit: Option<i64>,
        label_field: String,
        value_fields: Vec<String>,
    },
}

fn default_mongo_uri_env() -> String {
    "MONGODB_URI".to_string()
}

fn default_http_label() -> String {
    "name".to_string()
}

fn default_http_values() -> Vec<String> {
    vec!["value".to_string()]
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
            SourceConfig::Mongodb { .. } => "mongodb",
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_mongodb_route_from_yaml() {
        let yaml = r#"
routes:
  - id: "vendas-mongo"
    path: "/charts/vendas-mongo"
    method: "GET"
    source:
      type: "mongodb"
      uri_env: "MONGODB_URI"
      database: "loja"
      collection: "vendas"
      mode: "aggregate"
      pipeline:
        - $group:
            _id: "$categoria"
            total:
              $sum: "$valor"
      label_field: "_id"
      value_fields: ["total"]
"#;
        let cfg = AppConfig::from_yaml_str(yaml).unwrap();
        assert_eq!(cfg.routes.len(), 1);
        assert_eq!(cfg.routes[0].source.source_type(), "mongodb");
        match &cfg.routes[0].source {
            SourceConfig::Mongodb {
                uri_env,
                database,
                collection,
                mode,
                label_field,
                value_fields,
                ..
            } => {
                assert_eq!(uri_env, "MONGODB_URI");
                assert_eq!(database, "loja");
                assert_eq!(collection, "vendas");
                assert_eq!(*mode, crate::mongo::MongoQueryMode::Aggregate);
                assert_eq!(label_field, "_id");
                assert_eq!(value_fields, &vec!["total".to_string()]);
            }
            _ => panic!("Esperava SourceConfig::Mongodb"),
        }
    }

    #[test]
    fn parses_http_route_with_secret_ref_from_yaml() {
        let yaml = r#"
routes:
  - id: "vendas-http"
    path: "/charts/vendas-http"
    method: "GET"
    source:
      type: "http"
      url: "https://api.exemplo.com/vendas"
      auth_secret_ref: "azure-kv://api-sales-token"
      auth_header_name: "Authorization"
      auth_scheme: "Bearer"
      items_path: "data.items"
      label_field: "mes"
      value_fields: ["total", "meta"]
"#;
        let cfg = AppConfig::from_yaml_str(yaml).unwrap();
        assert_eq!(cfg.routes[0].source.source_type(), "http");
        match &cfg.routes[0].source {
            SourceConfig::Http {
                auth_secret_ref,
                items_path,
                value_fields,
                ..
            } => {
                assert_eq!(
                    auth_secret_ref.as_deref(),
                    Some("azure-kv://api-sales-token")
                );
                assert_eq!(items_path.as_deref(), Some("data.items"));
                assert_eq!(value_fields, &vec!["total".to_string(), "meta".to_string()]);
            }
            _ => panic!("Esperava SourceConfig::Http"),
        }
    }
}
