use chart_core::{
    transform::compute_histogram_bins, CanonicalData, ChartBuildInput, ChartMetadata, ChartPlugin,
    CoreError, DataShapeKind, MatrixData, MatrixKind, ThemePlugin,
};
use serde_json::{json, Value};

use super::{axis_style, base_option, make_meta};

#[derive(Clone, Copy)]
enum DistributionVariant {
    Histogram,
    Boxplot,
    Scatter,
    Bubble,
    Heatmap,
    CalendarHeatmap,
    Candlestick,
}

pub struct DistributionChartPlugin {
    variant: DistributionVariant,
    meta: ChartMetadata,
}

pub fn register_distribution_charts() -> Vec<DistributionChartPlugin> {
    vec![
        DistributionChartPlugin {
            variant: DistributionVariant::Histogram,
            meta: make_meta(
                "histogram",
                "Histograma",
                "Distribuição",
                "Frequência de valores agrupados automaticamente em faixas (Sturges).",
                vec![DataShapeKind::Series],
                vec![],
                &["histograma", "histogram", "distribuicao", "frequencia"],
            ),
        },
        DistributionChartPlugin {
            variant: DistributionVariant::Boxplot,
            meta: make_meta(
                "boxplot",
                "Boxplot (Quartis)",
                "Distribuição",
                "Resumo estatístico com mínimo, Q1, mediana, Q3 e máximo.",
                vec![DataShapeKind::Matrix],
                vec![MatrixKind::Boxplot],
                &["boxplot", "quartil", "quartis", "box"],
            ),
        },
        DistributionChartPlugin {
            variant: DistributionVariant::Scatter,
            meta: make_meta(
                "scatter",
                "Dispersão (Scatter)",
                "Distribuição",
                "Correlação entre duas variáveis numéricas (x, y).",
                vec![DataShapeKind::Matrix],
                vec![MatrixKind::Points],
                &["dispersao", "scatter", "pontos"],
            ),
        },
        DistributionChartPlugin {
            variant: DistributionVariant::Bubble,
            meta: make_meta(
                "bubble",
                "Bolhas (Bubble)",
                "Distribuição",
                "Três dimensões numéricas (x, y, tamanho da bolha).",
                vec![DataShapeKind::Matrix],
                vec![MatrixKind::Points],
                &["bolha", "bolhas", "bubble"],
            ),
        },
        DistributionChartPlugin {
            variant: DistributionVariant::Heatmap,
            meta: make_meta(
                "heatmap",
                "Mapa de Calor (Heatmap)",
                "Distribuição",
                "Intensidade de valores em matriz bidimensional.",
                vec![DataShapeKind::Matrix],
                vec![MatrixKind::Grid],
                &["calor", "heatmap", "matriz"],
            ),
        },
        DistributionChartPlugin {
            variant: DistributionVariant::CalendarHeatmap,
            meta: make_meta(
                "calendar-heatmap",
                "Calendário de Calor",
                "Distribuição",
                "Intensidade diária no estilo mapa de contribuições anual.",
                vec![DataShapeKind::Matrix],
                vec![MatrixKind::Calendar],
                &["calendario", "calendar", "calendar-heatmap"],
            ),
        },
        DistributionChartPlugin {
            variant: DistributionVariant::Candlestick,
            meta: make_meta(
                "candlestick",
                "Candlestick (OHLC)",
                "Distribuição",
                "Série financeira de abertura, fechamento, mínima e máxima.",
                vec![DataShapeKind::Matrix],
                vec![MatrixKind::Ohlc],
                &["candlestick", "candle", "ohlc", "vela"],
            ),
        },
    ]
}

impl ChartPlugin for DistributionChartPlugin {
    fn id(&self) -> &str {
        &self.meta.id
    }

    fn meta(&self) -> &ChartMetadata {
        &self.meta
    }

    fn can_render(&self, data: &CanonicalData) -> bool {
        match (self.variant, data) {
            (DistributionVariant::Histogram, CanonicalData::Series(s)) => {
                !s.series.is_empty() && !s.labels.is_empty()
            }
            (DistributionVariant::Boxplot, CanonicalData::Matrix(MatrixData::Boxplot { entries })) => {
                !entries.is_empty()
            }
            (
                DistributionVariant::Scatter | DistributionVariant::Bubble,
                CanonicalData::Matrix(MatrixData::Points { points, .. }),
            ) => !points.is_empty(),
            (DistributionVariant::Heatmap, CanonicalData::Matrix(MatrixData::Grid { cells, .. })) => {
                !cells.is_empty()
            }
            (
                DistributionVariant::CalendarHeatmap,
                CanonicalData::Matrix(MatrixData::Calendar { entries, .. }),
            ) => !entries.is_empty(),
            (
                DistributionVariant::Candlestick,
                CanonicalData::Matrix(MatrixData::Ohlc { entries }),
            ) => !entries.is_empty(),
            _ => false,
        }
    }

    fn build_option(
        &self,
        input: &ChartBuildInput<'_>,
        theme: &dyn ThemePlugin,
    ) -> Result<Value, CoreError> {
        let style = axis_style(theme);

        match (self.variant, input.data) {
            (DistributionVariant::Histogram, CanonicalData::Series(s)) => {
                let raw_vals: Vec<f64> = s.series[0].values.iter().flatten().copied().collect();
                let binned = compute_histogram_bins(&raw_vals, None);
                let mut opt = base_option(input.title, theme, "axis");
                opt["xAxis"] = json!({
                    "type": "category",
                    "data": binned.labels,
                    "axisLine": style["axisLine"],
                    "axisLabel": style["axisLabel"]
                });
                opt["yAxis"] = json!({
                    "type": "value",
                    "axisLabel": style["axisLabel"],
                    "splitLine": style["splitLine"]
                });
                opt["series"] = json!([{
                    "name": "Frequência",
                    "type": "bar",
                    "barWidth": "94%",
                    "data": binned.series.first().map(|ds| &ds.values).cloned().unwrap_or_default()
                }]);
                Ok(opt)
            }
            (DistributionVariant::Boxplot, CanonicalData::Matrix(MatrixData::Boxplot { entries })) => {
                let mut opt = base_option(input.title, theme, "item");
                let labels: Vec<&str> = entries.iter().map(|e| e.label.as_str()).collect();
                let rows: Vec<[f64; 5]> = entries
                    .iter()
                    .map(|e| [e.min, e.q1, e.median, e.q3, e.max])
                    .collect();
                opt["xAxis"] = json!({
                    "type": "category",
                    "data": labels,
                    "axisLine": style["axisLine"],
                    "axisLabel": style["axisLabel"]
                });
                opt["yAxis"] = json!({
                    "type": "value",
                    "axisLabel": style["axisLabel"],
                    "splitLine": style["splitLine"]
                });
                opt["series"] = json!([{
                    "name": "Distribuição",
                    "type": "boxplot",
                    "data": rows
                }]);
                Ok(opt)
            }
            (
                DistributionVariant::Scatter,
                CanonicalData::Matrix(MatrixData::Points { points, x_label, y_label }),
            ) => {
                let mut opt = base_option(input.title, theme, "item");
                let coords: Vec<Value> = points
                    .iter()
                    .map(|p| json!([p.x, p.y, p.label.as_deref().unwrap_or("")]))
                    .collect();
                opt["xAxis"] = json!({
                    "type": "value",
                    "name": x_label,
                    "axisLine": style["axisLine"],
                    "axisLabel": style["axisLabel"],
                    "splitLine": style["splitLine"]
                });
                opt["yAxis"] = json!({
                    "type": "value",
                    "name": y_label,
                    "axisLine": style["axisLine"],
                    "axisLabel": style["axisLabel"],
                    "splitLine": style["splitLine"]
                });
                opt["series"] = json!([{
                    "type": "scatter",
                    "symbolSize": 12,
                    "data": coords
                }]);
                Ok(opt)
            }
            (
                DistributionVariant::Bubble,
                CanonicalData::Matrix(MatrixData::Points { points, x_label, y_label }),
            ) => {
                let mut opt = base_option(input.title, theme, "item");
                let max_size = points
                    .iter()
                    .filter_map(|p| p.size)
                    .fold(1.0_f64, f64::max)
                    .max(1.0);
                let coords: Vec<Value> = points
                    .iter()
                    .map(|p| {
                        let s = p.size.unwrap_or(10.0);
                        let radius = 12.0 + (s / max_size) * 40.0;
                        json!({
                            "name": p.label.as_deref().unwrap_or(""),
                            "value": [p.x, p.y, s],
                            "symbolSize": radius.round()
                        })
                    })
                    .collect();
                opt["xAxis"] = json!({
                    "type": "value",
                    "name": x_label,
                    "axisLine": style["axisLine"],
                    "axisLabel": style["axisLabel"],
                    "splitLine": style["splitLine"]
                });
                opt["yAxis"] = json!({
                    "type": "value",
                    "name": y_label,
                    "axisLine": style["axisLine"],
                    "axisLabel": style["axisLabel"],
                    "splitLine": style["splitLine"]
                });
                opt["series"] = json!([{
                    "type": "scatter",
                    "itemStyle": { "opacity": 0.78 },
                    "data": coords
                }]);
                Ok(opt)
            }
            (
                DistributionVariant::Heatmap,
                CanonicalData::Matrix(MatrixData::Grid { x_labels, y_labels, cells }),
            ) => {
                let mut opt = base_option(input.title, theme, "item");
                let min_v = cells.iter().map(|c| c.2).fold(f64::INFINITY, f64::min);
                let max_v = cells.iter().map(|c| c.2).fold(f64::NEG_INFINITY, f64::max);
                let data_cells: Vec<[f64; 3]> =
                    cells.iter().map(|&(x, y, v)| [x as f64, y as f64, v]).collect();

                opt["xAxis"] = json!({ "type": "category", "data": x_labels, "axisLabel": style["axisLabel"] });
                opt["yAxis"] = json!({ "type": "category", "data": y_labels, "axisLabel": style["axisLabel"] });
                opt["visualMap"] = json!({
                    "min": min_v,
                    "max": max_v.max(min_v + 1.0),
                    "orient": "horizontal",
                    "left": "center",
                    "bottom": 0,
                    "textStyle": { "color": theme.tokens().muted_text_color }
                });
                opt["series"] = json!([{
                    "type": "heatmap",
                    "data": data_cells,
                    "label": { "show": true }
                }]);
                Ok(opt)
            }
            (
                DistributionVariant::CalendarHeatmap,
                CanonicalData::Matrix(MatrixData::Calendar { year, entries }),
            ) => {
                let mut opt = base_option(input.title, theme, "item");
                let range_year = year.unwrap_or(2026);
                let max_v = entries
                    .iter()
                    .map(|(_, v)| *v)
                    .fold(1.0_f64, f64::max)
                    .max(1.0);
                let data_rows: Vec<Value> =
                    entries.iter().map(|(d, v)| json!([d, v])).collect();
                opt["visualMap"] = json!({
                    "min": 0,
                    "max": max_v,
                    "orient": "horizontal",
                    "left": "center",
                    "bottom": 8,
                    "textStyle": { "color": theme.tokens().muted_text_color }
                });
                opt["calendar"] = json!({
                    "range": range_year.to_string(),
                    "top": 64,
                    "left": 32,
                    "right": 24,
                    "cellSize": ["auto", 14]
                });
                opt["series"] = json!([{
                    "type": "heatmap",
                    "coordinateSystem": "calendar",
                    "data": data_rows
                }]);
                Ok(opt)
            }
            (
                DistributionVariant::Candlestick,
                CanonicalData::Matrix(MatrixData::Ohlc { entries }),
            ) => {
                let mut opt = base_option(input.title, theme, "axis");
                let labels: Vec<&str> = entries.iter().map(|e| e.label.as_str()).collect();
                let ohlc: Vec<[f64; 4]> = entries
                    .iter()
                    .map(|e| [e.open, e.close, e.low, e.high])
                    .collect();
                opt["xAxis"] = json!({
                    "type": "category",
                    "data": labels,
                    "axisLine": style["axisLine"],
                    "axisLabel": style["axisLabel"]
                });
                opt["yAxis"] = json!({
                    "type": "value",
                    "scale": true,
                    "axisLabel": style["axisLabel"],
                    "splitLine": style["splitLine"]
                });
                opt["series"] = json!([{
                    "type": "candlestick",
                    "data": ohlc,
                    "itemStyle": {
                        "color": "#10B981",
                        "color0": "#EF4444",
                        "borderColor": "#10B981",
                        "borderColor0": "#EF4444"
                    }
                }]);
                Ok(opt)
            }
            _ => Err(CoreError::IncompatibleChart {
                chart_id: self.id().to_string(),
                shape: input.data.kind().as_str().to_string(),
            }),
        }
    }
}
