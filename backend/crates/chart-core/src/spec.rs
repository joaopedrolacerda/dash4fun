use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::shapes::{CanonicalData, DataShapeKind, MatrixKind};
use crate::transform::TransformStep;

/// Direção de ordenação determinística aplicada a `SeriesData`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SortOrder {
    Asc,
    Desc,
}

/// Configuração determinística de formatação numérica.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct NumberFormatConfig {
    /// `"auto" | "brl" | "usd" | "eur" | "percent" | "compact" | "decimal"`
    pub mode: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decimals: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub locale: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prefix: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub suffix: Option<String>,
}

/// Linha de referência / meta horizontal ou vertical.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReferenceLineConfig {
    pub value: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

/// Sobrescritas visuais customizadas (paleta, fundo, textos, grade, geometria, efeitos e destaques).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct StyleOverride {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub muted_text_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub grid_line_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub axis_line_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub palette: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_family: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gauge_pointer: Option<String>,

    // Tipografia & Título
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subtitle: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title_align: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title_size: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_size: Option<u16>,

    // Rótulos & Legenda
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub show_data_labels: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub data_label_position: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub legend_position: Option<String>,

    // Formatação numérica
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub number_format: Option<NumberFormatConfig>,

    // Geometria & Efeitos
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bar_radius: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bar_width: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gradient: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_width: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_style: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub smooth: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub show_symbols: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub area_opacity: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub donut_inner_radius: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pie_pad_angle: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pie_border_radius: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shadow: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub grid_style: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub animation: Option<bool>,

    // Marcações & Destaque
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reference_line: Option<ReferenceLineConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mark_avg: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mark_minmax: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub highlight_items: Option<HashMap<String, String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mute_others: Option<bool>,
}

impl StyleOverride {
    pub fn apply_to(&self, tokens: &mut ThemeTokens) {
        if let Some(bg) = &self.background {
            if !bg.trim().is_empty() {
                tokens.background = bg.trim().to_string();
            }
        }
        if let Some(tc) = &self.text_color {
            if !tc.trim().is_empty() {
                tokens.text_color = tc.trim().to_string();
            }
        }
        if let Some(mtc) = &self.muted_text_color {
            if !mtc.trim().is_empty() {
                tokens.muted_text_color = mtc.trim().to_string();
            }
        }
        if let Some(glc) = &self.grid_line_color {
            if !glc.trim().is_empty() {
                tokens.grid_line_color = glc.trim().to_string();
            }
        }
        if let Some(alc) = &self.axis_line_color {
            if !alc.trim().is_empty() {
                tokens.axis_line_color = alc.trim().to_string();
            }
        }
        if let Some(pal) = &self.palette {
            let clean: Vec<String> = pal
                .iter()
                .map(|c| c.trim().to_string())
                .filter(|c| !c.is_empty())
                .collect();
            if !clean.is_empty() {
                tokens.palette = clean;
            }
        }
        if let Some(ff) = &self.font_family {
            if !ff.trim().is_empty() {
                tokens.font_family = ff.trim().to_string();
            }
        }
        if let Some(gp) = &self.gauge_pointer {
            let norm = gp.trim().to_ascii_lowercase();
            if matches!(norm.as_str(), "needle" | "triangle" | "none") {
                tokens.gauge_pointer = Some(norm);
            }
        }
    }
}

/// Opções de entrada para geração de gráficos.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct GenerateOptions {
    #[serde(default)]
    pub chart_type: Option<String>,
    #[serde(default)]
    pub auto_compatible: bool,
    #[serde(default)]
    pub theme: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub unit: Option<String>,
    #[serde(default)]
    pub max_points: Option<usize>,
    #[serde(default)]
    pub top_n: Option<usize>,
    #[serde(default)]
    pub sort_order: Option<SortOrder>,
    #[serde(default)]
    pub style: Option<StyleOverride>,
    #[serde(default)]
    pub transforms: Vec<TransformStep>,
}

/// Metadados de um `ChartPlugin` para descoberta, UI e inferência.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChartMetadata {
    pub id: String,
    pub name: String,
    pub family: String,
    pub description: String,
    pub supported_shapes: Vec<DataShapeKind>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub supported_matrix_kinds: Vec<MatrixKind>,
    #[serde(default)]
    pub keywords: Vec<String>,
}

/// Recomendação produzida pelo motor de inferência determinístico.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChartRecommendation {
    pub chart_id: String,
    pub name: String,
    pub score: u32,
    pub reason: String,
}

/// Marcação de token no texto original para destaque ao vivo na UI Studio.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TokenSpan {
    pub start: usize,
    pub end: usize,
    pub kind: TokenKind,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TokenKind {
    Directive,
    Title,
    Label,
    Value,
    Unit,
    Operator,
}

/// Diagnóstico retornado junto com o `ChartSpec` para transparência total.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParseDiagnostics {
    pub parser_id: String,
    pub detected_shape: DataShapeKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detected_matrix_kind: Option<MatrixKind>,
    pub original_points: usize,
    pub rendered_points: usize,
    pub downsampled: bool,
    #[serde(default)]
    pub warnings: Vec<String>,
    #[serde(default)]
    pub tokens: Vec<TokenSpan>,
}

/// Especificação canônica devolvida pelo `ChartEngine` para UI, Embed e Renderers.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChartSpec {
    pub chart_type: String,
    pub chart_name: String,
    pub theme: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub data: CanonicalData,
    pub option: serde_json::Value,
    pub recommendations: Vec<ChartRecommendation>,
    pub compatible_charts: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolved_theme: Option<ThemeTokens>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub applied_style: Option<StyleOverride>,
    pub diagnostics: ParseDiagnostics,
}

/// Tokens visuais de um `ThemePlugin`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ThemeTokens {
    pub background: String,
    pub text_color: String,
    pub muted_text_color: String,
    pub grid_line_color: String,
    pub axis_line_color: String,
    pub tooltip_background: String,
    pub tooltip_border: String,
    pub palette: Vec<String>,
    pub font_family: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gauge_pointer: Option<String>,
}

/// Dados consolidados entregues ao `ChartPlugin::build_option`.
#[derive(Debug, Clone)]
pub struct ChartBuildInput<'a> {
    pub title: Option<&'a str>,
    pub data: &'a CanonicalData,
    /// Total of a single measure before visual downsampling, after transformations.
    pub original_total: Option<f64>,
}
