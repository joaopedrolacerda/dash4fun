use crate::lexer::{
    cached_regex, capitalize_first, detect_axis_kind, fold_pt, parse_localized_number, ParseContext,
};
use crate::parsers::ParsedInput;
use crate::shapes::{CanonicalData, DataSeries, SeriesData};
use crate::traits::ParserPlugin;

/// Extrai pares (Rótulo, Valor) de texto semiestruturado ou frases naturais PT/EN:
/// - `Item - 120`, `Item = 120`, `Item (45%)`
/// - `"em janeiro foi R$ 10 mil, fevereiro 14,5k e março chegou a 22 mil."`
/// - `"Apple sold 30%, Samsung 25% and Others 45%"`
pub struct NaturalParser;

impl ParserPlugin for NaturalParser {
    fn id(&self) -> &str {
        "natural"
    }

    fn priority(&self) -> u16 {
        70
    }

    fn parse(&self, ctx: &ParseContext) -> Option<ParsedInput> {
        // Tentativa 1: listas por linha `Item - Valor`, `Item = Valor`, `Item (Valor%)`
        if let Some(parsed) = parse_line_pairs(ctx) {
            return Some(parsed);
        }

        // Tentativa 2: frases naturais em linha ou parágrafo corrido
        parse_prose(ctx)
    }
}

fn parse_line_pairs(ctx: &ParseContext) -> Option<ParsedInput> {
    let re_dash = cached_regex(r"^([^=\-()]+?)\s*(?:=|–|—|\s-\s)\s*(.+)$");
    let re_paren = cached_regex(r"^([^()]+?)\s*\(([^()]+)\)\s*$");

    let mut labels = Vec::new();
    let mut values = Vec::new();
    let mut unit: Option<String> = None;

    for raw_line in ctx.body.lines() {
        let line = raw_line.trim().trim_start_matches(['-', '*', '•']).trim();
        if line.is_empty() {
            continue;
        }
        let (k, v) = if let Some(cap) = re_dash.captures(line) {
            (cap.get(1)?.as_str().trim(), cap.get(2)?.as_str().trim())
        } else if let Some(cap) = re_paren.captures(line) {
            (cap.get(1)?.as_str().trim(), cap.get(2)?.as_str().trim())
        } else {
            return None;
        };

        let num = parse_localized_number(v)?;
        if unit.is_none() {
            unit = num.unit;
        }
        labels.push(k.to_string());
        values.push(Some(num.value));
    }

    if labels.is_empty() {
        return None;
    }

    let x_axis_kind = detect_axis_kind(&labels);

    Some(ParsedInput {
        parser_id: "natural".to_string(),
        data: CanonicalData::Series(SeriesData {
            labels,
            series: vec![DataSeries {
                name: ctx.title.clone().unwrap_or_else(|| "Valor".to_string()),
                values,
            }],
            unit,
            x_axis_kind,
        }),
        title: ctx.title.clone(),
        warnings: Vec::new(),
        tokens: ctx.tokens.clone(),
    })
}

fn parse_prose(ctx: &ParseContext) -> Option<ParsedInput> {
    // Divide apenas em separadores de cláusula (mantendo vírgulas decimais como 14,5 intactas)
    let split_re = cached_regex(r"(?i)(?:;\s*|\n+|,\s+|\s+(?:e|and)\s+)");
    let pair_re = cached_regex(
        r"(?i)(?:(?:em|no|na|para|in|for|of)\s+)?([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9\s/.\-:]{0,28}?)\s*(?:foi\s+de|foi|chegou\s+a|ficou\s+em|atingiu|somou|totalizou|faturou|gerou|subiu\s+para|caiu\s+para|teve|com|vendeu|registrou|fez|fizeram|attained|reached|totaled|earned|made|hit|was|is|at|had|with|sold|[:=–—-])?\s*((?:R\$|US\$|BRL|USD|EUR|\$|€|£)?\s*-?\d+(?:[.,]\d+)*(?:\s*(?:%|milh[oõ]es|milh[aã]o|bilh[oõ]es|bilh[aã]o|mil|bi|mm|m|k|b|kg|pts|un))?)",
    );

    let mut labels = Vec::new();
    let mut values = Vec::new();
    let mut unit: Option<String> = None;

    let clauses: Vec<&str> = split_re
        .split(&ctx.body)
        .map(|c| c.trim().trim_end_matches(['.', '!']).trim())
        .filter(|c| !c.is_empty())
        .collect();

    if clauses.len() == 1 {
        // Suporta pares separados por espaço: `SP 45% RJ 30% MG 25%` ou `Jan 120 Fev 150 Mar 90`
        for cap in pair_re.captures_iter(clauses[0]) {
            let raw_label = clean_label(cap[1].trim());
            if raw_label.is_empty() {
                continue;
            }
            if let Some(num) = parse_localized_number(cap[2].trim()) {
                if unit.is_none() {
                    unit = num.unit;
                }
                labels.push(capitalize_first(&raw_label));
                values.push(Some(num.value));
            }
        }
    } else {
        for clause in clauses {
            if let Some(cap) = pair_re.captures(clause) {
                let raw_label = clean_label(cap[1].trim());
                if raw_label.is_empty() {
                    continue;
                }
                if let Some(num) = parse_localized_number(cap[2].trim()) {
                    if unit.is_none() {
                        unit = num.unit;
                    }
                    labels.push(capitalize_first(&raw_label));
                    values.push(Some(num.value));
                }
            }
        }
    }

    if labels.len() < 2 {
        return None;
    }

    let x_axis_kind = detect_axis_kind(&labels);

    Some(ParsedInput {
        parser_id: "natural".to_string(),
        data: CanonicalData::Series(SeriesData {
            labels,
            series: vec![DataSeries {
                name: ctx.title.clone().unwrap_or_else(|| "Valor".to_string()),
                values,
            }],
            unit,
            x_axis_kind,
        }),
        title: ctx.title.clone(),
        warnings: vec!["Dados extraídos de texto natural — verifique os valores reconhecidos.".to_string()],
        tokens: ctx.tokens.clone(),
    })
}

fn clean_label(raw: &str) -> String {
    let stopwords = [
        "em", "no", "na", "nos", "nas", "de", "do", "da", "dos", "das", "para", "por",
        "foi", "chegou", "ficou", "teve", "com", "vendeu", "registrou", "atingiu",
        "somou", "totalizou", "faturou", "gerou", "subiu", "caiu", "fez", "fizeram",
        "atingimos", "a", "o", "as", "os", "um", "uma", "e", "was", "were", "is",
        "are", "reached", "had", "with", "sold", "hit", "totaled", "earned", "made",
        "in", "for", "at", "from", "to", "top", "ordenado", "tema", "escuro",
    ];
    let trimmed = raw.trim_matches(|c: char| c == ':' || c == '-' || c == '=' || c == '–' || c == '—' || c.is_whitespace());
    let mut words: Vec<&str> = trimmed
        .split_whitespace()
        .map(|w| w.trim_matches(|c: char| c == ':' || c == ',' || c == ';'))
        .filter(|w| !w.is_empty())
        .collect();

    // Remove conectores iniciais
    while let Some(first) = words.first() {
        if stopwords.contains(&fold_pt(first).as_str()) {
            words.remove(0);
        } else {
            break;
        }
    }
    // Remove conectores finais (ex: "março chegou a" → "março")
    while let Some(last) = words.last() {
        if stopwords.contains(&fold_pt(last).as_str()) {
            words.pop();
        } else {
            break;
        }
    }

    words.join(" ")
}
