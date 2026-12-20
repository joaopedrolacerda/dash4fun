use chart_core::{
    CanonicalData, ChartBuildInput, ChartMetadata, ChartPlugin, CoreError, DataShapeKind,
    ThemePlugin,
};
use serde_json::{json, Value};

use super::{axis_style, base_option, make_meta};

#[derive(Clone, Copy)]
enum IndicatorVariant {
    Gauge,
    ProgressRing,
    Bullet,
}

pub struct IndicatorChartPlugin {
    variant: IndicatorVariant,
    meta: ChartMetadata,
}

pub fn register_indicator_charts() -> Vec<IndicatorChartPlugin> {
    vec![
        IndicatorChartPlugin {
            variant: IndicatorVariant::Gauge,
            meta: make_meta(
                "gauge",
                "Velocímetro (Gauge)",
                "Indicador",
                "Medidor clássico para KPIs e metas únicas.",
                vec![DataShapeKind::Metric],
                vec![],
                &["gauge", "velocimetro", "medidor"],
            ),
        },
        IndicatorChartPlugin {
            variant: IndicatorVariant::ProgressRing,
            meta: make_meta(
                "progress-ring",
                "Anel de Progresso",
                "Indicador",
                "Progresso circular compacto e moderno.",
                vec![DataShapeKind::Metric],
                vec![],
                &["progresso", "progress", "progress-ring", "kpi"],
            ),
        },
        IndicatorChartPlugin {
            variant: IndicatorVariant::Bullet,
            meta: make_meta(
                "bullet",
                "Bullet Chart (Meta)",
                "Indicador",
                "Compara valor realizado contra capacidade máxima e marcador de meta.",
                vec![DataShapeKind::Metric],
                vec![],
                &["bullet", "meta", "alvo", "target"],
            ),
        },
    ]
}

impl ChartPlugin for IndicatorChartPlugin {
    fn id(&self) -> &str {
        &self.meta.id
    }

    fn meta(&self) -> &ChartMetadata {
        &self.meta
    }

    fn can_render(&self, data: &CanonicalData) -> bool {
        matches!(data, CanonicalData::Metric(m) if !m.items.is_empty())
    }

    fn build_option(
        &self,
        input: &ChartBuildInput<'_>,
        theme: &dyn ThemePlugin,
    ) -> Result<Value, CoreError> {
        let m = match input.data {
            CanonicalData::Metric(md) => md,
            other => {
                return Err(CoreError::IncompatibleChart {
                    chart_id: self.id().to_string(),
                    shape: other.kind().as_str().to_string(),
                });
            }
        };

        let mut opt = base_option(input.title, theme, "item");
        let item = &m.items[0];
        let unit = item.unit.as_deref().unwrap_or("");
        let primary_color = theme
            .tokens()
            .palette
            .first()
            .cloned()
            .unwrap_or_else(|| "#2563EB".to_string());

        match self.variant {
            IndicatorVariant::Gauge => {
                let pointer_mode = theme
                    .tokens()
                    .gauge_pointer
                    .as_deref()
                    .unwrap_or("needle");
                let show_inner_title = input
                    .title
                    .map(|t| !t.eq_ignore_ascii_case(&item.label))
                    .unwrap_or(true);

                let (pointer_cfg, anchor_cfg, detail_offset, title_offset) = match pointer_mode {
                    "none" => (
                        json!({ "show": false }),
                        json!({ "show": false }),
                        json!([0, "6%"]),
                        json!([0, "34%"]),
                    ),
                    "triangle" => (
                        json!({
                            "show": true,
                            "icon": "triangle",
                            "length": 10,
                            "width": 10,
                            "offsetCenter": [0, "-76%"],
                            "itemStyle": { "color": primary_color }
                        }),
                        json!({ "show": false }),
                        json!([0, "10%"]),
                        json!([0, "36%"]),
                    ),
                    _ => (
                        json!({
                            "show": true,
                            "length": "54%",
                            "width": 7,
                            "offsetCenter": [0, "-8%"],
                            "itemStyle": { "color": primary_color }
                        }),
                        json!({
                            "show": true,
                            "showAbove": true,
                            "size": 12,
                            "itemStyle": {
                                "borderWidth": 3,
                                "borderColor": primary_color,
                                "color": theme.tokens().background
                            }
                        }),
                        json!([0, "32%"]),
                        json!([0, "54%"]),
                    ),
                };

                opt["series"] = json!([{
                    "type": "gauge",
                    "startAngle": 205,
                    "endAngle": -25,
                    "center": ["50%", "62%"],
                    "radius": "92%",
                    "min": item.min,
                    "max": item.max,
                    "splitNumber": 4,
                    "progress": {
                        "show": true,
                        "roundCap": true,
                        "width": 14,
                        "itemStyle": { "color": primary_color }
                    },
                    "axisLine": {
                        "roundCap": true,
                        "lineStyle": {
                            "width": 14,
                            "color": [[1.0, theme.tokens().grid_line_color]]
                        }
                    },
                    "axisTick": {
                        "distance": -22,
                        "splitNumber": 4,
                        "lineStyle": { "width": 1, "color": theme.tokens().axis_line_color }
                    },
                    "splitLine": {
                        "distance": -26,
                        "length": 8,
                        "lineStyle": { "width": 2, "color": theme.tokens().muted_text_color }
                    },
                    "axisLabel": {
                        "distance": 20,
                        "color": theme.tokens().muted_text_color,
                        "fontSize": 10
                    },
                    "pointer": pointer_cfg,
                    "anchor": anchor_cfg,
                    "detail": {
                        "valueAnimation": true,
                        "offsetCenter": detail_offset,
                        "formatter": format!("{{value}}{unit}"),
                        "color": theme.tokens().text_color,
                        "fontSize": 24,
                        "fontWeight": 700
                    },
                    "title": {
                        "show": show_inner_title,
                        "offsetCenter": title_offset,
                        "color": theme.tokens().muted_text_color,
                        "fontSize": 12
                    },
                    "data": [{ "value": item.value, "name": item.label }]
                }]);
            }
            IndicatorVariant::ProgressRing => {
                opt["series"] = json!([{
                    "type": "gauge",
                    "startAngle": 90,
                    "endAngle": -270,
                    "min": item.min,
                    "max": item.max,
                    "pointer": { "show": false },
                    "progress": {
                        "show": true,
                        "overlap": false,
                        "roundCap": true,
                        "itemStyle": { "color": primary_color }
                    },
                    "axisLine": { "lineStyle": { "width": 18, "color": [[1.0, theme.tokens().grid_line_color]] } },
                    "splitLine": { "show": false },
                    "axisTick": { "show": false },
                    "axisLabel": { "show": false },
                    "detail": {
                        "fontSize": 26,
                        "offsetCenter": [0, 0],
                        "color": theme.tokens().text_color,
                        "formatter": format!("{{value}}{unit}")
                    },
                    "title": {
                        "offsetCenter": [0, "34%"],
                        "color": theme.tokens().muted_text_color
                    },
                    "data": [{ "value": item.value, "name": item.label }]
                }]);
            }
            IndicatorVariant::Bullet => {
                let style = axis_style(theme);
                let labels: Vec<&str> = m.items.iter().map(|i| i.label.as_str()).collect();
                let max_caps: Vec<f64> = m.items.iter().map(|i| i.max).collect();
                let actuals: Vec<f64> = m.items.iter().map(|i| i.value).collect();
                let targets: Vec<f64> = m
                    .items
                    .iter()
                    .map(|i| i.target.unwrap_or(i.max * 0.85))
                    .collect();

                opt["xAxis"] = json!({
                    "type": "value",
                    "axisLabel": style["axisLabel"],
                    "splitLine": style["splitLine"]
                });
                opt["yAxis"] = json!({
                    "type": "category",
                    "data": labels,
                    "axisLine": style["axisLine"],
                    "axisLabel": style["axisLabel"]
                });
                opt["series"] = json!([
                    {
                        "name": "Capacidade / Máximo",
                        "type": "bar",
                        "barWidth": 36,
                        "barGap": "-100%",
                        "silent": true,
                        "itemStyle": { "color": theme.tokens().grid_line_color },
                        "data": max_caps
                    },
                    {
                        "name": "Realizado",
                        "type": "bar",
                        "barWidth": 18,
                        "itemStyle": { "color": primary_color },
                        "data": actuals
                    },
                    {
                        "name": "Meta",
                        "type": "scatter",
                        "symbol": "rect",
                        "symbolSize": [4, 34],
                        "itemStyle": { "color": "#EF4444" },
                        "data": targets
                    }
                ]);
            }
        }

        Ok(opt)
    }
}
