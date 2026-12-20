use crate::lexer::{detect_axis_kind, parse_localized_number, ParseContext};
use crate::parsers::ParsedInput;
use crate::shapes::{CanonicalData, DataSeries, SeriesData};
use crate::traits::ParserPlugin;

/// Extrai sintaxe DSL limpa (`Rótulo: Valor` ou multi-série `Rótulo: v1, v2`).
/// Rejeita linhas cujo lado direito contenha texto longo em prosa (passando para `NaturalParser`).
pub struct DslParser;

impl ParserPlugin for DslParser {
    fn id(&self) -> &str {
        "dsl"
    }

    fn priority(&self) -> u16 {
        60
    }

    fn parse(&self, ctx: &ParseContext) -> Option<ParsedInput> {
        let lines: Vec<&str> = ctx
            .body
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .collect();

        if lines.is_empty() {
            return None;
        }

        let mut labels = Vec::new();
        let mut raw_rows: Vec<Vec<Option<f64>>> = Vec::new();
        let mut series_names: Option<Vec<String>> = None;
        let mut unit: Option<String> = None;

        for (idx, raw_line) in lines.iter().enumerate() {
            let line = raw_line
                .trim_start_matches(['-', '*', '•'])
                .trim();

            let (key, val_part) = line.split_once(':')?;
            let key = key.trim();
            let val_part = val_part.trim();
            if key.is_empty() || val_part.is_empty() {
                return None;
            }

            // Linha opcional de cabeçalho de séries: `series: Receita, Custo` ou `séries: ...`
            if idx == 0 {
                let k_low = key.to_ascii_lowercase();
                if matches!(k_low.as_str(), "series" | "séries" | "colunas" | "columns" | "legenda") {
                    series_names = Some(
                        val_part
                            .split([',', ';', '|'])
                            .map(|s| s.trim().to_string())
                            .filter(|s| !s.is_empty())
                            .collect(),
                    );
                    continue;
                }
            }

            // Cada item separado por vírgula/pipe precisa ser estritamente um número localizado válido.
            let parts: Vec<&str> = if val_part.contains('|') {
                val_part.split('|').map(str::trim).collect()
            } else if val_part.contains(';') {
                val_part.split(';').map(str::trim).collect()
            } else if let Some(single) = parse_localized_number(val_part) {
                // Evita quebrar "1,5" ou "1,200.50" em duas séries
                if unit.is_none() {
                    unit = single.unit;
                }
                labels.push(key.to_string());
                raw_rows.push(vec![Some(single.value)]);
                continue;
            } else {
                val_part.split(',').map(str::trim).collect()
            };

            let mut row_vals = Vec::with_capacity(parts.len());
            for p in parts {
                if p == "-" || p.eq_ignore_ascii_case("null") {
                    row_vals.push(None);
                } else {
                    let num = parse_localized_number(p)?;
                    if unit.is_none() {
                        unit = num.unit;
                    }
                    row_vals.push(Some(num.value));
                }
            }

            labels.push(key.to_string());
            raw_rows.push(row_vals);
        }

        if labels.is_empty() {
            return None;
        }

        let max_cols = raw_rows.iter().map(Vec::len).max().unwrap_or(0);
        if max_cols == 0 {
            return None;
        }

        let series: Vec<DataSeries> = (0..max_cols)
            .map(|col| {
                let name = series_names
                    .as_ref()
                    .and_then(|names| names.get(col).cloned())
                    .unwrap_or_else(|| {
                        if max_cols == 1 {
                            ctx.title.clone().unwrap_or_else(|| "Valor".to_string())
                        } else {
                            format!("Série {}", col + 1)
                        }
                    });
                let values = raw_rows
                    .iter()
                    .map(|row| row.get(col).copied().flatten())
                    .collect();
                DataSeries { name, values }
            })
            .collect();

        let x_axis_kind = detect_axis_kind(&labels);

        Some(ParsedInput {
            parser_id: self.id().to_string(),
            data: CanonicalData::Series(SeriesData {
                labels,
                series,
                unit,
                x_axis_kind,
            }),
            title: ctx.title.clone(),
            warnings: Vec::new(),
            tokens: ctx.tokens.clone(),
        })
    }
}
