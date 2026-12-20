pub mod distribution;
pub mod flow_hierarchy;
pub mod indicator;
pub mod proportion;
pub mod series;

use chart_core::{ChartMetadata, ThemePlugin};
use serde_json::{json, Value};

/// Base comum para ECharts option respeitando os tokens do `ThemePlugin`.
pub fn base_option(title: Option<&str>, theme: &dyn ThemePlugin, trigger: &str) -> Value {
    let t = theme.tokens();
    let mut opt = json!({
        "backgroundColor": t.background,
        "color": t.palette,
        "textStyle": {
            "color": t.text_color,
            "fontFamily": t.font_family
        },
        "tooltip": {
            "trigger": trigger,
            "backgroundColor": t.tooltip_background,
            "borderColor": t.tooltip_border,
            "textStyle": { "color": "#F8FAFC" }
        },
        "grid": {
            "left": "6%",
            "right": "5%",
            "top": if title.is_some() { "16%" } else { "10%" },
            "bottom": "12%",
            "containLabel": true
        }
    });

    if let Some(title_text) = title {
        opt["title"] = json!({
            "text": title_text,
            "left": "center",
            "top": 12,
            "textStyle": {
                "color": t.text_color,
                "fontSize": 16,
                "fontWeight": 600
            }
        });
    }

    opt
}

pub fn axis_style(theme: &dyn ThemePlugin) -> Value {
    let t = theme.tokens();
    json!({
        "axisLine": { "lineStyle": { "color": t.axis_line_color } },
        "axisLabel": { "color": t.muted_text_color },
        "splitLine": { "lineStyle": { "color": t.grid_line_color } }
    })
}

pub fn add_legend(opt: &mut Value, show: bool, theme: &dyn ThemePlugin) {
    if show {
        opt["legend"] = json!({
            "bottom": 4,
            "textStyle": { "color": theme.tokens().muted_text_color }
        });
    }
}

pub fn make_meta(
    id: &str,
    name: &str,
    family: &str,
    description: &str,
    supported_shapes: Vec<chart_core::DataShapeKind>,
    supported_matrix_kinds: Vec<chart_core::MatrixKind>,
    keywords: &[&str],
) -> ChartMetadata {
    ChartMetadata {
        id: id.to_string(),
        name: name.to_string(),
        family: family.to_string(),
        description: description.to_string(),
        supported_shapes,
        supported_matrix_kinds,
        keywords: keywords.iter().map(|s| s.to_string()).collect(),
    }
}
