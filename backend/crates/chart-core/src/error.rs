use thiserror::Error;

#[derive(Debug, Error)]
pub enum CoreError {
    #[error("Não foi possível extrair dados estruturados do texto fornecido")]
    ParseFailed,

    #[error("Tipo de gráfico não registrado: {0}")]
    UnknownChartType(String),

    #[error("Tema não registrado: {0}")]
    UnknownTheme(String),

    #[error("O gráfico '{chart_id}' não é compatível com o formato de dados '{shape}'")]
    IncompatibleChart { chart_id: String, shape: String },

    #[error("Erro na fonte de dados: {0}")]
    SourceError(String),

    #[error("Acesso não autorizado: {0}")]
    AuthError(String),

    #[error("Erro ao renderizar gráfico: {0}")]
    RenderError(String),

    #[error("Dados inválidos: {0}")]
    InvalidData(String),

    #[error("Erro de serialização: {0}")]
    Serialization(#[from] serde_json::Error),
}
