use crate::lexer::{cached_regex, fold_pt, parse_localized_number, ParseContext};
use crate::parsers::ParsedInput;
use crate::shapes::{CanonicalData, MetricData, MetricItem};
use crate::traits::ParserPlugin;

/// Extrai indicadores únicos ou múltiplos (Gauge, Progress Ring, Bullet):
/// - `meta: 78 de 100`
/// - `progresso 65%`
/// - `SLA: 94,5% (meta 98%)`
/// - `Vendas: 72 / 100`
pub struct MetricParser;

impl ParserPlugin for MetricParser {
    fn id(&self) -> &str {
        "metric"
    }

    fn priority(&self) -> u16 {
        40
    }

    fn parse(&self, ctx: &ParseContext) -> Option<ParsedInput> {
        let lines: Vec<&str> = ctx
            .body
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .collect();
        if lines.is_empty() || lines.len() > 6 {
            return None;
        }

        let re_ratio = cached_regex(
            r"(?i)^(?:([^:()]+?)\s*[:=]\s*)?(?:(?:atingimos|alcan[cç]amos|chegamos\s+a|estamos\s+em|reached|at|hit)\s+)?((?:R\$|US\$|€|£)?\s*[0-9.,]+(?:\s*(?:%|milh[oõ]es|milh[aã]o|bilh[oõ]es|bilh[aã]o|mil|bi|k|m))?)\s*(?:de|/|of)\s*((?:R\$|US\$|€|£)?\s*[0-9.,]+(?:\s*(?:%|milh[oõ]es|milh[aã]o|bilh[oõ]es|bilh[aã]o|mil|bi|k|m))?)(?:\s*\((?:meta|alvo|target)\s*[:=]?\s*([^()]+)\))?\s*$",
        );
        let re_meta_actual = cached_regex(
            r"(?i)^(?:meta|alvo|target)\s*[:=]?\s*([R$€£\s]*[0-9.,]+(?:\s*(?:%|mil|k|m|bi))?)\s*[,;]\s*(?:atual|realizado|current|actual)\s*[:=]?\s*([R$€£\s]*[0-9.,]+(?:\s*(?:%|mil|k|m|bi))?)\s*$",
        );
        let re_single_target = cached_regex(
            r"(?i)^([^:()]+?)\s*[:=]?\s*([R$€£\s]*[0-9.,]+\s*%?)\s*\((?:meta|alvo|target)\s*[:=]?\s*([^()]+)\)\s*$",
        );
        let re_pct_only = cached_regex(
            r"(?i)^(progresso|progress|meta|sla|nps|kpi|score|atingimento|conversao|conversão|indice|índice|taxa|uso|cpu|memoria|memória|velocimetro|velocímetro|gauge)(?:\s+de\s+[^:]+)?\s*[:=]?\s*([0-9.,]+\s*%?)\s*$",
        );

        let mut items = Vec::new();
        let hint_is_metric = matches!(
            ctx.chart_hint.as_deref(),
            Some("big-number") | Some("gauge") | Some("progress-ring") | Some("bullet")
        );

        for line in &lines {
            if let Some(cap) = re_meta_actual.captures(line) {
                let target_num = parse_localized_number(cap[1].trim())?;
                let val_num = parse_localized_number(cap[2].trim())?;
                let is_pct = val_num.unit.as_deref() == Some("%") || target_num.unit.as_deref() == Some("%");
                let max = if is_pct {
                    100.0_f64.max(val_num.value).max(target_num.value)
                } else {
                    (target_num.value * 1.2).max(val_num.value)
                };
                items.push(MetricItem {
                    label: ctx.title.clone().unwrap_or_else(|| "Meta".to_string()),
                    value: val_num.value,
                    min: 0.0,
                    max,
                    target: Some(target_num.value),
                    unit: val_num.unit.or(target_num.unit),
                });
                continue;
            }

            if let Some(cap) = re_ratio.captures(line) {
                let label = cap
                    .get(1)
                    .map(|m| m.as_str().trim().to_string())
                    .unwrap_or_else(|| "Indicador".to_string());
                let val_num = parse_localized_number(cap[2].trim())?;
                let max_num = parse_localized_number(cap[3].trim())?;
                let target = cap
                    .get(4)
                    .and_then(|m| parse_localized_number(m.as_str().trim()).map(|n| n.value));
                let unit = val_num.unit.or(max_num.unit);
                items.push(MetricItem {
                    label,
                    value: val_num.value,
                    min: 0.0,
                    max: max_num.value.max(val_num.value),
                    target,
                    unit,
                });
                continue;
            }

            if let Some(cap) = re_single_target.captures(line) {
                let label = cap[1].trim().to_string();
                let val_num = parse_localized_number(cap[2].trim())?;
                let target_num = parse_localized_number(cap[3].trim())?;
                let is_pct = val_num.unit.as_deref() == Some("%");
                let max = if is_pct {
                    100.0_f64.max(val_num.value).max(target_num.value)
                } else {
                    (target_num.value * 1.2).max(val_num.value)
                };
                items.push(MetricItem {
                    label,
                    value: val_num.value,
                    min: 0.0,
                    max,
                    target: Some(target_num.value),
                    unit: val_num.unit.or(target_num.unit),
                });
                continue;
            }

            if let Some(cap) = re_pct_only.captures(line) {
                let raw_label = cap[1].trim();
                let val_num = parse_localized_number(cap[2].trim())?;
                let max = if val_num.unit.as_deref() == Some("%") || val_num.value <= 100.0 {
                    100.0
                } else {
                    val_num.value * 1.2
                };
                let label = if fold_pt(raw_label) == "gauge" || fold_pt(raw_label) == "velocimetro" {
                    ctx.title.clone().unwrap_or_else(|| "Indicador".to_string())
                } else {
                    raw_label.to_string()
                };
                items.push(MetricItem {
                    label,
                    value: val_num.value,
                    min: 0.0,
                    max,
                    target: None,
                    unit: val_num.unit,
                });
                continue;
            }

            // Se o usuário pediu explicitamente gauge/progress-ring/bullet e passou 1 linha "Nome: 72"
            if hint_is_metric && lines.len() == 1 {
                if let Some((k, v)) = line.split_once(':') {
                    let num = parse_localized_number(v.trim())?;
                    items.push(MetricItem {
                        label: k.trim().to_string(),
                        value: num.value,
                        min: 0.0,
                        max: if num.value <= 100.0 { 100.0 } else { num.value * 1.2 },
                        target: None,
                        unit: num.unit,
                    });
                    continue;
                }
            }

            return None;
        }

        if items.is_empty() {
            return None;
        }

        Some(ParsedInput {
            parser_id: self.id().to_string(),
            data: CanonicalData::Metric(MetricData { items }),
            title: ctx.title.clone(),
            warnings: Vec::new(),
            tokens: ctx.tokens.clone(),
        })
    }
}
