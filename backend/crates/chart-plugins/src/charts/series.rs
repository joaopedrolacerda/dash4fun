use chart_core::{
    CanonicalData, ChartBuildInput, ChartMetadata, ChartPlugin, CoreError, DataShapeKind,
    ThemePlugin,
};
use serde_json::{json, Value};

use super::{add_legend, axis_style, base_option, make_meta};

#[derive(Clone, Copy)]
enum SeriesVariant {
    Bar,
    BarHorizontal,
    BarStacked,
    BarStacked100,
    Lollipop,
    Waterfall,
    Line,
    Spline,
    StepLine,
    Area,
    AreaStacked,
    Combo,
    Pareto,
}

pub struct SeriesChartPlugin {
    variant: SeriesVariant,
    meta: ChartMetadata,
}

pub fn register_series_charts() -> Vec<SeriesChartPlugin> {
    let specs: Vec<(SeriesVariant, &str, &str, &str, &[&str])> = vec![
        (SeriesVariant::Bar, "bar", "Barras Verticais", "Comparação clássica de categorias ou séries agrupadas.", &["barra", "barras", "bar", "coluna", "colunas"]),
        (SeriesVariant::BarHorizontal, "bar-horizontal", "Barras Horizontais", "Ideal para rankings e rótulos extensos.", &["barra horizontal", "barras horizontais", "ranking", "hbar"]),
        (SeriesVariant::BarStacked, "bar-stacked", "Barras Empilhadas", "Soma de múltiplas séries por categoria.", &["empilhada", "empilhadas", "stacked"]),
        (SeriesVariant::BarStacked100, "bar-stacked-100", "Barras Empilhadas 100%", "Participação percentual de cada série por categoria.", &["empilhada 100%", "100% stacked"]),
        (SeriesVariant::Lollipop, "lollipop", "Lollipop (Pirulito)", "Versão minimalista de barras com haste e ponto.", &["lollipop", "pirulito", "haste"]),
        (SeriesVariant::Waterfall, "waterfall", "Cascata (Waterfall)", "Mostra variações positivas/negativas acumuladas.", &["cascata", "waterfall", "ponte"]),
        (SeriesVariant::Line, "line", "Linha", "Evolução contínua de séries ao longo do tempo ou categorias.", &["linha", "linhas", "line", "evolucao"]),
        (SeriesVariant::Spline, "spline", "Linha Suave (Spline)", "Evolução com curvas interpoladas suaves.", &["spline", "suave", "curva", "smooth"]),
        (SeriesVariant::StepLine, "step-line", "Linha em Degraus", "Transições discretas sem interpolação inclinada.", &["degrau", "degraus", "step", "step-line"]),
        (SeriesVariant::Area, "area", "Área", "Série linear com preenchimento inferior.", &["area", "área"]),
        (SeriesVariant::AreaStacked, "area-stacked", "Área Empilhada", "Evolução acumulada de múltiplas séries.", &["area empilhada", "área empilhada", "stacked area"]),
        (SeriesVariant::Combo, "combo", "Combinado (Barra + Linha)", "Combina barras na 1ª série e linha nas demais.", &["combo", "combinado", "misto"]),
        (SeriesVariant::Pareto, "pareto", "Pareto (80/20)", "Barras ordenadas + curva percentual acumulada.", &["pareto", "80/20", "acumulado"]),
    ];

    specs
        .into_iter()
        .map(|(variant, id, name, desc, kw)| SeriesChartPlugin {
            variant,
            meta: make_meta(id, name, "Séries", desc, vec![DataShapeKind::Series], vec![], kw),
        })
        .collect()
}

impl ChartPlugin for SeriesChartPlugin {
    fn id(&self) -> &str {
        &self.meta.id
    }

    fn meta(&self) -> &ChartMetadata {
        &self.meta
    }

    fn can_render(&self, data: &CanonicalData) -> bool {
        matches!(data, CanonicalData::Series(s) if !s.labels.is_empty() && !s.series.is_empty())
    }

    fn build_option(
        &self,
        input: &ChartBuildInput<'_>,
        theme: &dyn ThemePlugin,
    ) -> Result<Value, CoreError> {
        let s = match input.data {
            CanonicalData::Series(sd) => sd,
            other => {
                return Err(CoreError::IncompatibleChart {
                    chart_id: self.id().to_string(),
                    shape: other.kind().as_str().to_string(),
                });
            }
        };

        let mut opt = base_option(input.title, theme, "axis");
        let style = axis_style(theme);

        match self.variant {
            SeriesVariant::BarHorizontal => {
                opt["xAxis"] = json!({
                    "type": "value",
                    "axisLine": style["axisLine"],
                    "axisLabel": style["axisLabel"],
                    "splitLine": style["splitLine"]
                });
                opt["yAxis"] = json!({
                    "type": "category",
                    "data": s.labels,
                    "inverse": true,
                    "axisLine": style["axisLine"],
                    "axisLabel": style["axisLabel"]
                });
                opt["series"] = Value::Array(
                    s.series
                        .iter()
                        .map(|ds| {
                            json!({
                                "name": ds.name,
                                "type": "bar",
                                "data": ds.values,
                                "barMaxWidth": 36
                            })
                        })
                        .collect(),
                );
                add_legend(&mut opt, s.series.len() > 1, theme);
            }
            SeriesVariant::BarStacked100 => {
                let totals: Vec<f64> = (0..s.labels.len())
                    .map(|i| {
                        s.series
                            .iter()
                            .filter_map(|ds| ds.values.get(i).copied().flatten())
                            .map(|v| v.abs())
                            .sum::<f64>()
                            .max(1e-9)
                    })
                    .collect();
                opt["xAxis"] = category_axis(&s.labels, &style);
                opt["yAxis"] = json!({
                    "type": "value",
                    "max": 100,
                    "axisLabel": { "color": theme.tokens().muted_text_color, "formatter": "{value}%" },
                    "splitLine": style["splitLine"]
                });
                opt["series"] = Value::Array(
                    s.series
                        .iter()
                        .map(|ds| {
                            let pct_vals: Vec<f64> = ds
                                .values
                                .iter()
                                .enumerate()
                                .map(|(i, v)| {
                                    let val = v.unwrap_or(0.0);
                                    ((val / totals[i]) * 1000.0).round() / 10.0
                                })
                                .collect();
                            json!({
                                "name": ds.name,
                                "type": "bar",
                                "stack": "total",
                                "data": pct_vals
                            })
                        })
                        .collect(),
                );
                add_legend(&mut opt, true, theme);
            }
            SeriesVariant::Lollipop => {
                opt["xAxis"] = category_axis(&s.labels, &style);
                opt["yAxis"] = value_axis(&style);
                let mut series = Vec::new();
                for ds in &s.series {
                    series.push(json!({
                        "name": ds.name,
                        "type": "bar",
                        "barWidth": 3,
                        "data": ds.values,
                        "tooltip": { "show": false }
                    }));
                    series.push(json!({
                        "name": ds.name,
                        "type": "scatter",
                        "symbolSize": 14,
                        "data": ds.values
                    }));
                }
                opt["series"] = Value::Array(series);
                add_legend(&mut opt, s.series.len() > 1, theme);
            }
            SeriesVariant::Waterfall => {
                let first = &s.series[0];
                let mut helpers = Vec::with_capacity(s.labels.len());
                let mut positives = Vec::with_capacity(s.labels.len());
                let mut negatives = Vec::with_capacity(s.labels.len());
                let mut running = 0.0_f64;

                for v in &first.values {
                    let delta = v.unwrap_or(0.0);
                    if delta >= 0.0 {
                        helpers.push(running);
                        positives.push(Some(delta));
                        negatives.push(None);
                    } else {
                        helpers.push(running + delta);
                        positives.push(None);
                        negatives.push(Some(delta.abs()));
                    }
                    running += delta;
                }

                let mut labels = s.labels.clone();
                labels.push("Total".to_string());
                helpers.push(0.0);
                positives.push(Some(running));
                negatives.push(None);

                opt["xAxis"] = category_axis(&labels, &style);
                opt["yAxis"] = value_axis(&style);
                opt["series"] = json!([
                    {
                        "name": "Base",
                        "type": "bar",
                        "stack": "waterfall",
                        "silent": true,
                        "itemStyle": { "color": "transparent" },
                        "data": helpers
                    },
                    {
                        "name": "Ganho / Total",
                        "type": "bar",
                        "stack": "waterfall",
                        "itemStyle": { "color": "#10B981" },
                        "data": positives
                    },
                    {
                        "name": "Queda",
                        "type": "bar",
                        "stack": "waterfall",
                        "itemStyle": { "color": "#EF4444" },
                        "data": negatives
                    }
                ]);
                add_legend(&mut opt, true, theme);
            }
            SeriesVariant::Pareto => {
                let first = &s.series[0];
                let mut pairs: Vec<(String, f64)> = s
                    .labels
                    .iter()
                    .enumerate()
                    .map(|(i, lbl)| (lbl.clone(), first.values.get(i).copied().flatten().unwrap_or(0.0).max(0.0)))
                    .collect();
                pairs.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));

                let total: f64 = pairs.iter().map(|(_, v)| *v).sum::<f64>().max(1e-9);
                let mut acc = 0.0_f64;
                let labels: Vec<String> = pairs.iter().map(|(l, _)| l.clone()).collect();
                let bar_vals: Vec<f64> = pairs.iter().map(|(_, v)| *v).collect();
                let pct_vals: Vec<f64> = pairs
                    .iter()
                    .map(|(_, v)| {
                        acc += *v;
                        ((acc / total) * 1000.0).round() / 10.0
                    })
                    .collect();

                opt["xAxis"] = category_axis(&labels, &style);
                opt["yAxis"] = json!([
                    {
                        "type": "value",
                        "axisLabel": style["axisLabel"],
                        "splitLine": style["splitLine"]
                    },
                    {
                        "type": "value",
                        "min": 0,
                        "max": 100,
                        "axisLabel": { "color": theme.tokens().muted_text_color, "formatter": "{value}%" },
                        "splitLine": { "show": false }
                    }
                ]);
                opt["series"] = json!([
                    { "name": first.name, "type": "bar", "data": bar_vals },
                    { "name": "% Acumulado", "type": "line", "yAxisIndex": 1, "smooth": true, "data": pct_vals }
                ]);
                add_legend(&mut opt, true, theme);
            }
            SeriesVariant::Combo => {
                opt["xAxis"] = category_axis(&s.labels, &style);
                opt["yAxis"] = value_axis(&style);
                opt["series"] = Value::Array(
                    s.series
                        .iter()
                        .enumerate()
                        .map(|(i, ds)| {
                            if i == 0 {
                                json!({ "name": ds.name, "type": "bar", "data": ds.values })
                            } else {
                                json!({ "name": ds.name, "type": "line", "smooth": true, "data": ds.values })
                            }
                        })
                        .collect(),
                );
                add_legend(&mut opt, s.series.len() > 1, theme);
            }
            _ => {
                opt["xAxis"] = category_axis(&s.labels, &style);
                opt["yAxis"] = value_axis(&style);
                opt["series"] = Value::Array(
                    s.series
                        .iter()
                        .map(|ds| match self.variant {
                            SeriesVariant::Bar => json!({
                                "name": ds.name, "type": "bar", "data": ds.values, "barMaxWidth": 42
                            }),
                            SeriesVariant::BarStacked => json!({
                                "name": ds.name, "type": "bar", "stack": "total", "data": ds.values
                            }),
                            SeriesVariant::Line => json!({
                                "name": ds.name, "type": "line", "data": ds.values
                            }),
                            SeriesVariant::Spline => json!({
                                "name": ds.name, "type": "line", "smooth": true, "data": ds.values
                            }),
                            SeriesVariant::StepLine => json!({
                                "name": ds.name, "type": "line", "step": "middle", "data": ds.values
                            }),
                            SeriesVariant::Area => json!({
                                "name": ds.name, "type": "line", "smooth": true, "areaStyle": { "opacity": 0.28 }, "data": ds.values
                            }),
                            SeriesVariant::AreaStacked => json!({
                                "name": ds.name, "type": "line", "stack": "total", "smooth": true, "areaStyle": { "opacity": 0.35 }, "data": ds.values
                            }),
                            _ => unreachable!(),
                        })
                        .collect(),
                );
                add_legend(&mut opt, s.series.len() > 1, theme);
            }
        }

        Ok(opt)
    }
}

fn category_axis(labels: &[String], style: &Value) -> Value {
    json!({
        "type": "category",
        "data": labels,
        "axisLine": style["axisLine"],
        "axisLabel": style["axisLabel"]
    })
}

fn value_axis(style: &Value) -> Value {
    json!({
        "type": "value",
        "axisLine": style["axisLine"],
        "axisLabel": style["axisLabel"],
        "splitLine": style["splitLine"]
    })
}
