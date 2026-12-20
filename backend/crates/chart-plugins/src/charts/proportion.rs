use chart_core::{
    CanonicalData, ChartBuildInput, ChartMetadata, ChartPlugin, CoreError, DataShapeKind,
    ThemePlugin,
};
use serde_json::{json, Value};

use super::{add_legend, base_option, make_meta};

#[derive(Clone, Copy)]
enum ProportionVariant {
    Pie,
    Donut,
    SemiDonut,
    Rose,
    Funnel,
    Radar,
}

pub struct ProportionChartPlugin {
    variant: ProportionVariant,
    meta: ChartMetadata,
}

pub fn register_proportion_charts() -> Vec<ProportionChartPlugin> {
    let specs: Vec<(ProportionVariant, &str, &str, &str, &[&str])> = vec![
        (ProportionVariant::Pie, "pie", "Pizza", "Distribuição percentual de partes do todo.", &["pizza", "pie", "setores", "torta"]),
        (ProportionVariant::Donut, "donut", "Rosca (Donut)", "Proporção em anel com área central limpa.", &["rosca", "donut", "doughnut", "anel"]),
        (ProportionVariant::SemiDonut, "semi-donut", "Meia-Rosca", "Proporção compacta em semicírculo.", &["meia rosca", "semi-donut", "semicirculo"]),
        (ProportionVariant::Rose, "rose", "Rosa (Nightingale)", "Gráfico polar onde o raio reflete o valor.", &["rosa", "rose", "nightingale", "polar"]),
        (ProportionVariant::Funnel, "funnel", "Funil", "Etapas sequenciais de conversão ou queda.", &["funil", "funnel", "conversao"]),
        (ProportionVariant::Radar, "radar", "Radar (Teia)", "Comparação multidimensional entre variáveis.", &["radar", "teia", "aranha", "spider"]),
    ];

    specs
        .into_iter()
        .map(|(variant, id, name, desc, kw)| ProportionChartPlugin {
            variant,
            meta: make_meta(id, name, "Proporção", desc, vec![DataShapeKind::Series], vec![], kw),
        })
        .collect()
}

impl ChartPlugin for ProportionChartPlugin {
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

        let mut opt = base_option(input.title, theme, "item");
        let first = &s.series[0];
        let items: Vec<Value> = s
            .labels
            .iter()
            .enumerate()
            .map(|(i, lbl)| {
                json!({
                    "name": lbl,
                    "value": first.values.get(i).copied().flatten().unwrap_or(0.0).max(0.0)
                })
            })
            .collect();

        let label_formatter = match s.unit.as_deref() {
            Some("%") => "{b}: {c}%".to_string(),
            Some(u) => format!("{{b}}: {u} {{c}} ({{d}}%)"),
            None => "{b}: {c} ({d}%)".to_string(),
        };
        let label_style = json!({
            "show": true,
            "formatter": label_formatter,
            "color": theme.tokens().text_color
        });

        match self.variant {
            ProportionVariant::Pie => {
                opt["series"] = json!([{
                    "name": first.name,
                    "type": "pie",
                    "radius": "68%",
                    "center": ["50%", "54%"],
                    "label": label_style,
                    "data": items
                }]);
                add_legend(&mut opt, true, theme);
            }
            ProportionVariant::Donut => {
                opt["series"] = json!([{
                    "name": first.name,
                    "type": "pie",
                    "radius": ["44%", "70%"],
                    "center": ["50%", "54%"],
                    "itemStyle": { "borderRadius": 6, "borderColor": theme.tokens().background, "borderWidth": 2 },
                    "label": label_style,
                    "data": items
                }]);
                add_legend(&mut opt, true, theme);
            }
            ProportionVariant::SemiDonut => {
                opt["series"] = json!([{
                    "name": first.name,
                    "type": "pie",
                    "radius": ["48%", "78%"],
                    "center": ["50%", "74%"],
                    "startAngle": 180,
                    "endAngle": 360,
                    "label": label_style,
                    "data": items
                }]);
                add_legend(&mut opt, true, theme);
            }
            ProportionVariant::Rose => {
                opt["series"] = json!([{
                    "name": first.name,
                    "type": "pie",
                    "radius": ["20%", "72%"],
                    "center": ["50%", "54%"],
                    "roseType": "area",
                    "itemStyle": { "borderRadius": 5 },
                    "label": label_style,
                    "data": items
                }]);
                add_legend(&mut opt, true, theme);
            }
            ProportionVariant::Funnel => {
                opt["series"] = json!([{
                    "name": first.name,
                    "type": "funnel",
                    "left": "12%",
                    "width": "76%",
                    "sort": "descending",
                    "gap": 3,
                    "label": { "show": true, "position": "inside" },
                    "data": items
                }]);
                add_legend(&mut opt, true, theme);
            }
            ProportionVariant::Radar => {
                let global_max = s
                    .series
                    .iter()
                    .flat_map(|ds| ds.values.iter().flatten())
                    .copied()
                    .fold(0.0_f64, f64::max)
                    .max(1.0)
                    * 1.15;

                let indicators: Vec<Value> = s
                    .labels
                    .iter()
                    .map(|lbl| json!({ "name": lbl, "max": (global_max * 10.0).round() / 10.0 }))
                    .collect();
                let data_rows: Vec<Value> = s
                    .series
                    .iter()
                    .map(|ds| {
                        let vals: Vec<f64> = ds.values.iter().map(|v| v.unwrap_or(0.0)).collect();
                        json!({ "name": ds.name, "value": vals })
                    })
                    .collect();

                opt["radar"] = json!({
                    "indicator": indicators,
                    "axisName": { "color": theme.tokens().muted_text_color },
                    "splitLine": { "lineStyle": { "color": theme.tokens().grid_line_color } }
                });
                opt["series"] = json!([{
                    "type": "radar",
                    "areaStyle": { "opacity": 0.18 },
                    "data": data_rows
                }]);
                add_legend(&mut opt, true, theme);
            }
        }

        Ok(opt)
    }
}
