pub mod dsl;
pub mod flow;
pub mod frequency;
pub mod hierarchy;
pub mod matrix;
pub mod metric;
pub mod natural;
pub mod table;

use crate::lexer::ParseContext;
use crate::shapes::CanonicalData;
use crate::spec::TokenSpan;
use crate::traits::ParserPlugin;

/// Saída estruturada de um parser antes da inferência de gráfico.
#[derive(Debug, Clone)]
pub struct ParsedInput {
    pub parser_id: String,
    pub data: CanonicalData,
    pub title: Option<String>,
    pub warnings: Vec<String>,
    pub tokens: Vec<TokenSpan>,
}

/// Retorna os 7 parsers determinísticos oficiais na ordem de prioridade correta.
pub fn builtin_parsers() -> Vec<Box<dyn ParserPlugin>> {
    vec![
        Box::new(flow::FlowParser),
        Box::new(hierarchy::HierarchyParser),
        Box::new(matrix::MatrixParser),
        Box::new(metric::MetricParser),
        Box::new(table::TableParser),
        Box::new(dsl::DslParser),
        Box::new(natural::NaturalParser),
        Box::new(frequency::FrequencyParser),
    ]
}

/// Executa o pipeline em cascata (ordenado por prioridade crescente) e retorna o primeiro sucesso.
pub fn run_pipeline(parsers: &[Box<dyn ParserPlugin>], ctx: &ParseContext) -> Option<ParsedInput> {
    let mut order: Vec<usize> = (0..parsers.len()).collect();
    order.sort_by_key(|&i| parsers[i].priority());

    for idx in order {
        if let Some(mut parsed) = parsers[idx].parse(ctx) {
            if parsed.title.is_none() {
                parsed.title = ctx.title.clone();
            }
            if let Some(unit) = &ctx.unit_hint {
                apply_unit_override(&mut parsed.data, unit);
            }
            return Some(parsed);
        }
    }
    None
}

fn apply_unit_override(data: &mut CanonicalData, unit: &str) {
    match data {
        CanonicalData::Series(s) => s.unit = Some(unit.to_string()),
        CanonicalData::Flow(f) => f.unit = Some(unit.to_string()),
        CanonicalData::Hierarchy(h) => h.unit = Some(unit.to_string()),
        CanonicalData::Metric(m) => {
            for item in &mut m.items {
                item.unit = Some(unit.to_string());
            }
        }
        CanonicalData::Matrix(_) => {}
    }
}
