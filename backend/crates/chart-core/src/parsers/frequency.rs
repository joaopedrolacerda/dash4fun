use std::collections::HashMap;

use crate::lexer::ParseContext;
use crate::parsers::ParsedInput;
use crate::shapes::{AxisKind, CanonicalData, DataSeries, SeriesData};
use crate::traits::ParserPlugin;
use crate::transform::{AggOp, TransformStep};

/// Conta ocorrências em listas categóricas SEM números (ex: `"Pago, Pago, Pendente, Cancelado, Pago"`).
/// Só ativa quando há pelo menos 3 tokens e (alguma repetição OU diretiva `@agg count` explícita).
pub struct FrequencyParser;

impl ParserPlugin for FrequencyParser {
    fn id(&self) -> &str {
        "frequency"
    }

    fn priority(&self) -> u16 {
        80
    }

    fn parse(&self, ctx: &ParseContext) -> Option<ParsedInput> {
        let explicit_count = ctx
            .transform_hints
            .iter()
            .any(|s| matches!(s, TransformStep::GroupBy { agg: AggOp::Count }));

        let tokens: Vec<&str> = ctx
            .body
            .split([',', ';', '\n'])
            .map(|t| t.trim().trim_start_matches(['-', '*', '•']).trim())
            .filter(|t| !t.is_empty())
            .collect();

        if tokens.len() < 3 && !(explicit_count && !tokens.is_empty()) {
            return None;
        }

        // Rejeita se parecer frase longa com muitos espaços em vez de rótulos categóricos curtos
        if tokens.iter().any(|t| t.split_whitespace().count() > 4) {
            return None;
        }

        let mut order: Vec<String> = Vec::new();
        let mut counts: HashMap<String, f64> = HashMap::new();
        let mut has_duplicate = false;

        for tok in tokens {
            let key = tok.to_string();
            if let Some(c) = counts.get_mut(&key) {
                *c += 1.0;
                has_duplicate = true;
            } else {
                order.push(key.clone());
                counts.insert(key, 1.0);
            }
        }

        if !has_duplicate && !explicit_count {
            return None;
        }

        let values = order.iter().map(|k| Some(counts[k])).collect();

        Some(ParsedInput {
            parser_id: self.id().to_string(),
            data: CanonicalData::Series(SeriesData {
                labels: order,
                series: vec![DataSeries {
                    name: "Contagem".to_string(),
                    values,
                }],
                unit: Some("un".to_string()),
                x_axis_kind: AxisKind::Category,
            }),
            title: ctx.title.clone(),
            warnings: vec!["Lista categórica agrupada automaticamente por contagem (COUNT).".to_string()],
            tokens: ctx.tokens.clone(),
        })
    }
}
