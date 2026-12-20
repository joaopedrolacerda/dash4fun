use crate::lexer::{detect_axis_kind, parse_localized_number, ParseContext};
use crate::parsers::ParsedInput;
use crate::shapes::{CanonicalData, DataSeries, SeriesData};
use crate::traits::ParserPlugin;

/// Extrai tabelas Markdown (`| ... |`), TSV (`\t`), CSV (`,`) e CSV com ponto-e-vírgula (`;`).
pub struct TableParser;

impl ParserPlugin for TableParser {
    fn id(&self) -> &str {
        "table"
    }

    fn priority(&self) -> u16 {
        50
    }

    fn parse(&self, ctx: &ParseContext) -> Option<ParsedInput> {
        let lines: Vec<&str> = ctx
            .body
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .collect();
        if lines.len() < 2 {
            return None;
        }

        // 1. Tabela Markdown
        if lines.iter().all(|l| l.contains('|')) {
            return parse_markdown_table(&lines, ctx);
        }

        // 2. Delimitadores estruturados: TSV, ';', ','
        for delim in ['\t', ';', ','] {
            if let Some(parsed) = parse_delimited(&lines, delim, ctx) {
                return Some(parsed);
            }
        }

        None
    }
}

fn parse_markdown_table(lines: &[&str], ctx: &ParseContext) -> Option<ParsedInput> {
    let mut rows: Vec<Vec<String>> = Vec::new();
    for line in lines {
        let inner = line.trim().trim_matches('|');
        let cells: Vec<String> = inner.split('|').map(|c| c.trim().to_string()).collect();
        if cells.len() < 2 {
            return None;
        }
        // Ignora linha separadora `| --- | ---: |`
        let is_sep = cells
            .iter()
            .all(|c| !c.is_empty() && c.chars().all(|ch| ch == '-' || ch == ':' || ch == ' '));
        if is_sep {
            continue;
        }
        rows.push(cells);
    }
    build_series_from_rows(&rows, ctx, true)
}

fn parse_delimited(lines: &[&str], delim: char, ctx: &ParseContext) -> Option<ParsedInput> {
    // Evita confundir frases ou linhas DSL "Label: 1, 2" com CSV puro
    if delim == ',' && lines.iter().any(|l| l.contains(':')) {
        return None;
    }

    let first_count = lines[0].matches(delim).count();
    if first_count == 0 {
        return None;
    }

    let rows: Vec<Vec<String>> = lines
        .iter()
        .map(|l| split_csv_row(l, delim))
        .collect();

    let cols = rows[0].len();
    if cols < 2 || rows.iter().any(|r| r.len() != cols) {
        return None;
    }

    // Verifica se a primeira linha é cabeçalho (colunas >= 1 não numéricas)
    let first_row_numeric = rows[0][1..]
        .iter()
        .all(|c| parse_localized_number(c).is_some());
    build_series_from_rows(&rows, ctx, !first_row_numeric)
}

fn split_csv_row(line: &str, delim: char) -> Vec<String> {
    let mut cells = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;

    for ch in line.chars() {
        if ch == '"' {
            in_quotes = !in_quotes;
        } else if ch == delim && !in_quotes {
            cells.push(cur.trim().to_string());
            cur.clear();
        } else {
            cur.push(ch);
        }
    }
    cells.push(cur.trim().to_string());
    cells
}

fn build_series_from_rows(
    rows: &[Vec<String>],
    ctx: &ParseContext,
    has_header: bool,
) -> Option<ParsedInput> {
    let (headers, data_rows) = if has_header {
        if rows.len() < 2 {
            return None;
        }
        (Some(&rows[0]), &rows[1..])
    } else {
        (None, rows)
    };

    let num_cols = data_rows[0].len() - 1;
    if num_cols == 0 {
        return None;
    }

    let mut labels = Vec::with_capacity(data_rows.len());
    let mut series_values: Vec<Vec<Option<f64>>> = vec![Vec::with_capacity(data_rows.len()); num_cols];
    let mut unit: Option<String> = None;
    let mut valid_numbers = 0usize;

    for row in data_rows {
        labels.push(row[0].clone());
        for col in 0..num_cols {
            let cell = row[col + 1].trim();
            if cell.is_empty() || cell == "-" || cell.eq_ignore_ascii_case("null") {
                series_values[col].push(None);
            } else if let Some(num) = parse_localized_number(cell) {
                if unit.is_none() {
                    unit = num.unit;
                }
                valid_numbers += 1;
                series_values[col].push(Some(num.value));
            } else {
                return None;
            }
        }
    }

    if valid_numbers == 0 {
        return None;
    }

    let series: Vec<DataSeries> = series_values
        .into_iter()
        .enumerate()
        .map(|(i, values)| {
            let name = headers
                .and_then(|h| h.get(i + 1).cloned())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| format!("Série {}", i + 1));
            DataSeries { name, values }
        })
        .collect();

    let x_axis_kind = detect_axis_kind(&labels);

    Some(ParsedInput {
        parser_id: "table".to_string(),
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
