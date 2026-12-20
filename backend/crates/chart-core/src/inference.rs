use crate::shapes::{AxisKind, CanonicalData, MatrixData};
use crate::spec::ChartRecommendation;
use crate::traits::ChartPlugin;

/// Motor de inferência determinístico por pontuação.
/// Avalia todos os `ChartPlugin`s compatíveis com os dados extraídos e devolve um ranking
/// ordenado com justificativas legíveis.
pub fn recommend_charts(
    data: &CanonicalData,
    plugins: &[Box<dyn ChartPlugin>],
    explicit_hint: Option<&str>,
) -> Vec<ChartRecommendation> {
    let mut recs: Vec<ChartRecommendation> = plugins
        .iter()
        .filter(|p| p.can_render(data))
        .map(|p| {
            let (mut score, mut reason) = score_chart(p.id(), data);
            if explicit_hint == Some(p.id()) {
                score = score.saturating_add(100);
                reason = format!("Solicitado explicitamente pelo usuário ({})", p.meta().name);
            }
            ChartRecommendation {
                chart_id: p.id().to_string(),
                name: p.meta().name.clone(),
                score,
                reason,
            }
        })
        .collect();

    recs.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.chart_id.cmp(&b.chart_id)));
    recs
}

fn score_chart(chart_id: &str, data: &CanonicalData) -> (u32, String) {
    match data {
        CanonicalData::Flow(_) => match chart_id {
            "sankey" => (95, "Dados em formato de fluxo (origem -> destino)".into()),
            "graph" => (80, "Alternativa de rede para visualizar relações".into()),
            _ => (10, "Compatível com fluxo".into()),
        },
        CanonicalData::Hierarchy(_) => match chart_id {
            "treemap" => (95, "Hierarquia com valores numéricos agregáveis".into()),
            "sunburst" => (88, "Alternativa radial para hierarquias".into()),
            "tree" => (82, "Alternativa em árvore/organograma".into()),
            _ => (10, "Compatível com hierarquia".into()),
        },
        CanonicalData::Metric(m) => {
            let has_target = m.items.iter().any(|i| i.target.is_some());
            match chart_id {
                "bullet" if has_target => (96, "Indicador com meta/alvo explícito".into()),
                "gauge" if m.items.len() == 1 && !has_target => {
                    (95, "Indicador único ideal para velocímetro".into())
                }
                "progress-ring" => (85, "Alternativa compacta de progresso".into()),
                "gauge" => (82, "Medidor clássico de indicador".into()),
                "bullet" => (80, "Comparação de indicador contra referência".into()),
                _ => (10, "Compatível com indicador".into()),
            }
        }
        CanonicalData::Matrix(matrix) => match matrix {
            MatrixData::Points { points, .. } => {
                let has_size = points.iter().any(|p| p.size.is_some());
                match chart_id {
                    "bubble" if has_size => (96, "Coordenadas (x, y, tamanho) detectadas".into()),
                    "scatter" if !has_size => (95, "Pares numéricos (x, y) detectados".into()),
                    "scatter" => (82, "Dispersão sem usar dimensão de tamanho".into()),
                    "bubble" => (72, "Bolhas com raio uniforme".into()),
                    _ => (10, "Compatível com pontos".into()),
                }
            }
            MatrixData::Grid { .. } => match chart_id {
                "heatmap" => (97, "Matriz categórica (X / Y: valor)".into()),
                _ => (10, "Compatível com grade".into()),
            },
            MatrixData::Calendar { .. } => match chart_id {
                "calendar-heatmap" => (98, "Série diária YYYY-MM-DD detectada".into()),
                _ => (10, "Compatível com calendário".into()),
            },
            MatrixData::Ohlc { .. } => match chart_id {
                "candlestick" => (98, "Dados financeiros OHLC detectados".into()),
                _ => (10, "Compatível com OHLC".into()),
            },
            MatrixData::Boxplot { .. } => match chart_id {
                "boxplot" => (98, "Distribuição estatística por quartis".into()),
                _ => (10, "Compatível com boxplot".into()),
            },
        },
        CanonicalData::Series(s) => {
            let single_series = s.series.len() == 1;
            let count = s.labels.len();
            let all_positive = s
                .series
                .iter()
                .flat_map(|ds| ds.values.iter().flatten())
                .all(|&v| v >= 0.0);
            let sum_first: f64 = s
                .series
                .first()
                .map(|ds| ds.values.iter().flatten().sum())
                .unwrap_or(0.0);
            let is_pct_whole = single_series
                && s.unit.as_deref() == Some("%")
                && all_positive
                && (85.0..=115.0).contains(&sum_first)
                && (2..=10).contains(&count);
            let has_negative = s
                .series
                .iter()
                .flat_map(|ds| ds.values.iter().flatten())
                .any(|&v| v < 0.0);

            if is_pct_whole {
                return match chart_id {
                    "donut" => (94, "Percentuais somando ~100% (proporção)".into()),
                    "pie" => (92, "Percentuais somando ~100% (partes do todo)".into()),
                    "semi-donut" => (80, "Visualização compacta de proporção".into()),
                    "rose" => (75, "Alternativa radial de proporção".into()),
                    "bar" => (70, "Comparação direta dos percentuais".into()),
                    _ => (40, "Compatível com séries percentuais".into()),
                };
            }

            if s.x_axis_kind == AxisKind::Temporal {
                return match chart_id {
                    "line" => (94, "Eixo temporal detectado (evolução no tempo)".into()),
                    "spline" => (88, "Curva suave para série temporal".into()),
                    "area" if single_series => (86, "Área enfatiza volume ao longo do tempo".into()),
                    "area-stacked" if !single_series => (87, "Múltiplas séries temporais acumuladas".into()),
                    "bar" => (78, "Comparação discreta por período".into()),
                    "combo" if s.series.len() >= 2 => (84, "Múltiplas séries temporais (barra + linha)".into()),
                    "step-line" => (74, "Mudanças em degraus ao longo do tempo".into()),
                    _ => (45, "Compatível com série temporal".into()),
                };
            }

            // Categórico / Numérico
            match chart_id {
                "bar" if single_series => (92, "Comparação entre categorias".into()),
                "bar-stacked" if !single_series => (89, "Múltiplas séries por categoria".into()),
                "bar" if !single_series => (91, "Barras agrupadas comparam séries por categoria".into()),
                "bar-horizontal" if count >= 7 => (93, "Muitas categorias ficam mais legíveis na horizontal".into()),
                "bar-horizontal" => (83, "Bom para rankings e rótulos longos".into()),
                "waterfall" if has_negative && single_series => (87, "Valores positivos e negativos (ponte/variação)".into()),
                "pareto" if single_series && all_positive && count >= 3 => (76, "Análise 80/20 de concentração".into()),
                "combo" if s.series.len() >= 2 => (82, "Combina barra e linha para duas séries".into()),
                "radar" if s.series.len() >= 1 && (3..=8).contains(&count) => (72, "Comparação multidimensional em teia".into()),
                "pie" if single_series && all_positive && (2..=6).contains(&count) => (78, "Poucas categorias positivas (parte-todo)".into()),
                "donut" if single_series && all_positive && (2..=6).contains(&count) => (79, "Poucas categorias positivas (parte-todo)".into()),
                "lollipop" if single_series => (77, "Alternativa leve às barras verticais".into()),
                "funnel" if single_series && all_positive && (2..=7).contains(&count) => (71, "Representação de etapas/conversão".into()),
                "histogram" if single_series && count >= 4 => (68, "Distribuição de valores em faixas".into()),
                _ => (42, "Compatível com dados em séries".into()),
            }
        }
    }
}
