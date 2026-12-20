use std::collections::HashMap;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};

use crate::error::CoreError;
use crate::lexer::ParseContext;
use crate::parsers::ParsedInput;
use crate::shapes::CanonicalData;
use crate::spec::{ChartBuildInput, ChartMetadata, ChartSpec, ThemeTokens};

/// 1. Plugin de extração de texto -> `CanonicalData`.
pub trait ParserPlugin: Send + Sync {
    fn id(&self) -> &str;
    /// Menor valor executa primeiro na cascata de parsers.
    fn priority(&self) -> u16;
    fn parse(&self, ctx: &ParseContext) -> Option<ParsedInput>;
}

/// 2. Plugin de tipo de gráfico (ECharts option builder).
pub trait ChartPlugin: Send + Sync {
    fn id(&self) -> &str;
    fn meta(&self) -> &ChartMetadata;
    fn can_render(&self, data: &CanonicalData) -> bool;
    fn build_option(
        &self,
        input: &ChartBuildInput<'_>,
        theme: &dyn ThemePlugin,
    ) -> Result<serde_json::Value, CoreError>;
}

/// 3. Plugin de tema visual (paleta, tipografia, superfícies).
pub trait ThemePlugin: Send + Sync {
    fn id(&self) -> &str;
    fn name(&self) -> &str;
    fn tokens(&self) -> &ThemeTokens;
}

// ---------------------------------------------------------------------------
// Contratos plugáveis para as Fases 2–4 (Fontes, Auth/Iframe, Renderização)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SourceRequest {
    pub route_id: String,
    pub params: HashMap<String, String>,
    pub locked_params: HashMap<String, String>,
    pub body: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SourcePayload {
    Text {
        content: String,
    },
    Data {
        data: CanonicalData,
        title: Option<String>,
    },
    Json {
        value: serde_json::Value,
    },
}

/// 4. Conector de fonte externa (Texto, GCP BigQuery/Firestore/Cloud SQL/GCS, HTTP API, MCP Client).
#[async_trait]
pub trait DataSourcePlugin: Send + Sync {
    fn source_type(&self) -> &str;
    async fn fetch(&self, req: &SourceRequest) -> Result<SourcePayload, CoreError>;
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AuthRequest {
    pub route_id: String,
    pub headers: HashMap<String, String>,
    pub query: HashMap<String, String>,
    pub origin: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AuthPermissions {
    pub export_png: bool,
    pub switch_chart: bool,
    pub edit_text: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AuthContext {
    pub subject: Option<String>,
    pub locked_params: HashMap<String, String>,
    pub allowed_frame_ancestors: Vec<String>,
    pub permissions: AuthPermissions,
}

/// 5. Estratégia plugável de autenticação para API e Iframe Embed.
#[async_trait]
pub trait AuthPlugin: Send + Sync {
    fn mode(&self) -> &str;
    async fn verify(&self, req: &AuthRequest) -> Result<AuthContext, CoreError>;
}

/// 6. Renderizador server-side de imagem estática (SVG / PNG via resvg).
pub trait ImageRendererPlugin: Send + Sync {
    fn id(&self) -> &str;
    fn supports_format(&self, format: &str) -> bool;
    fn render(
        &self,
        spec: &ChartSpec,
        format: &str,
        width: u32,
        height: u32,
    ) -> Result<Vec<u8>, CoreError>;
}
