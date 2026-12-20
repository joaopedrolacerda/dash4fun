use crate::lexer::{cached_regex, parse_localized_number, ParseContext};
use crate::parsers::ParsedInput;
use crate::shapes::{CanonicalData, CoordPoint, MatrixData, OhlcPoint};
use crate::transform::compute_boxplot;
use crate::traits::ParserPlugin;

/// Extrai os 5 subtipos de `MatrixData`:
/// 1. `Ohlc` (candlestick): `01/03: 100, 108, 97, 112` (open, close, low, high)
/// 2. `Calendar`: `2026-01-15: 12` (múltiplas datas YYYY-MM-DD)
/// 3. `Grid` (heatmap): `Seg / Manhã: 42`
/// 4. `Points` (scatter/bubble): `(10, 25)` ou `(10, 25, 8)` ou `Item: (10, 25)`
/// 5. `Boxplot`: `Time A: 10, 12, 15, 18, 25, 30` (listas >= 4 números com hint ou >= 5 números)
pub struct MatrixParser;

impl ParserPlugin for MatrixParser {
    fn id(&self) -> &str {
        "matrix"
    }

    fn priority(&self) -> u16 {
        30
    }

    fn parse(&self, ctx: &ParseContext) -> Option<ParsedInput> {
        let hint = ctx.chart_hint.as_deref();

        if hint == Some("candlestick") {
            if let Some(p) = parse_ohlc(ctx) {
                return Some(p);
            }
        }

        if let Some(p) = parse_points(ctx) {
            return Some(p);
        }

        if let Some(p) = parse_grid(ctx) {
            return Some(p);
        }

        if hint == Some("calendar-heatmap") || is_calendar_like(&ctx.body) {
            if let Some(p) = parse_calendar(ctx) {
                return Some(p);
            }
        }

        if hint == Some("boxplot") {
            if let Some(p) = parse_boxplot(ctx) {
                return Some(p);
            }
        }

        // Sem hint explícito, só detecta OHLC ou Boxplot se houver evidência forte (>= 4 / >= 5 valores por linha)
        if let Some(p) = parse_boxplot_strict(ctx) {
            return Some(p);
        }

        None
    }
}

fn parse_points(ctx: &ParseContext) -> Option<ParsedInput> {
    let re_labeled = cached_regex(r"^(?:([^:()]+?)\s*:\s*)?\(\s*([^,()]+?)\s*,\s*([^,()]+?)(?:\s*,\s*([^,()]+?))?\s*\)\s*$");
    let mut points = Vec::new();

    for raw_line in ctx.body.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        let cap = re_labeled.captures(line)?;
        let label = cap.get(1).map(|m| m.as_str().trim().to_string());
        let x = parse_localized_number(cap[2].trim())?.value;
        let y = parse_localized_number(cap[3].trim())?.value;
        let size = match cap.get(4) {
            Some(m) => Some(parse_localized_number(m.as_str().trim())?.value),
            None => None,
        };
        points.push(CoordPoint {
            x,
            y,
            size,
            label,
            group: None,
        });
    }

    if points.len() < 2 {
        return None;
    }

    Some(ParsedInput {
        parser_id: "matrix".to_string(),
        data: CanonicalData::Matrix(MatrixData::Points {
            points,
            x_label: None,
            y_label: None,
        }),
        title: ctx.title.clone(),
        warnings: Vec::new(),
        tokens: ctx.tokens.clone(),
    })
}

fn parse_grid(ctx: &ParseContext) -> Option<ParsedInput> {
    let re_grid = cached_regex(r"^([^/:]+?)\s*/\s*([^:]+?)\s*:\s*(.+)$");
    let mut x_labels: Vec<String> = Vec::new();
    let mut y_labels: Vec<String> = Vec::new();
    let mut cells = Vec::new();

    for raw_line in ctx.body.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        let cap = re_grid.captures(line)?;
        let x_name = cap[1].trim();
        let y_name = cap[2].trim();
        // Evita confundir datas DD/MM com grid
        if x_name.chars().all(|c| c.is_ascii_digit()) && y_name.chars().all(|c| c.is_ascii_digit()) {
            return None;
        }
        let val = parse_localized_number(cap[3].trim())?.value;

        let xi = match x_labels.iter().position(|s| s == x_name) {
            Some(i) => i,
            None => {
                x_labels.push(x_name.to_string());
                x_labels.len() - 1
            }
        };
        let yi = match y_labels.iter().position(|s| s == y_name) {
            Some(i) => i,
            None => {
                y_labels.push(y_name.to_string());
                y_labels.len() - 1
            }
        };
        cells.push((xi, yi, val));
    }

    if cells.len() < 2 || x_labels.len() < 2 || y_labels.len() < 2 {
        return None;
    }

    Some(ParsedInput {
        parser_id: "matrix".to_string(),
        data: CanonicalData::Matrix(MatrixData::Grid {
            x_labels,
            y_labels,
            cells,
        }),
        title: ctx.title.clone(),
        warnings: Vec::new(),
        tokens: ctx.tokens.clone(),
    })
}

fn is_calendar_like(body: &str) -> bool {
    let re_date = cached_regex(r"^\d{4}-\d{2}-\d{2}\s*[:=]\s*.+$");
    let lines: Vec<&str> = body.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    lines.len() >= 3 && lines.iter().all(|l| re_date.is_match(l))
}

fn parse_calendar(ctx: &ParseContext) -> Option<ParsedInput> {
    let re_date = cached_regex(r"^(\d{4}-\d{2}-\d{2})\s*[:=]\s*(.+)$");
    let mut entries = Vec::new();
    let mut year: Option<i32> = None;

    for raw_line in ctx.body.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        let cap = re_date.captures(line)?;
        let date = cap[1].to_string();
        if year.is_none() {
            year = date[0..4].parse::<i32>().ok();
        }
        let val = parse_localized_number(cap[2].trim())?.value;
        entries.push((date, val));
    }

    if entries.is_empty() {
        return None;
    }

    Some(ParsedInput {
        parser_id: "matrix".to_string(),
        data: CanonicalData::Matrix(MatrixData::Calendar { year, entries }),
        title: ctx.title.clone(),
        warnings: Vec::new(),
        tokens: ctx.tokens.clone(),
    })
}

fn parse_ohlc(ctx: &ParseContext) -> Option<ParsedInput> {
    let mut entries = Vec::new();

    for raw_line in ctx.body.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        let (label, rest) = line.split_once(':')?;
        let nums: Vec<f64> = rest
            .split(',')
            .filter_map(|p| parse_localized_number(p.trim()).map(|n| n.value))
            .collect();
        if nums.len() != 4 {
            return None;
        }
        entries.push(OhlcPoint {
            label: label.trim().to_string(),
            open: nums[0],
            close: nums[1],
            low: nums[2],
            high: nums[3],
        });
    }

    if entries.is_empty() {
        return None;
    }

    Some(ParsedInput {
        parser_id: "matrix".to_string(),
        data: CanonicalData::Matrix(MatrixData::Ohlc { entries }),
        title: ctx.title.clone(),
        warnings: Vec::new(),
        tokens: ctx.tokens.clone(),
    })
}

fn parse_boxplot(ctx: &ParseContext) -> Option<ParsedInput> {
    let mut entries = Vec::new();

    for raw_line in ctx.body.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        let (label, rest) = line.split_once(':')?;
        let nums: Vec<f64> = rest
            .split([',', ';'])
            .filter_map(|p| parse_localized_number(p.trim()).map(|n| n.value))
            .collect();
        if nums.len() < 4 {
            return None;
        }
        if let Some(bp) = compute_boxplot(label.trim(), &nums) {
            entries.push(bp);
        }
    }

    if entries.is_empty() {
        return None;
    }

    Some(ParsedInput {
        parser_id: "matrix".to_string(),
        data: CanonicalData::Matrix(MatrixData::Boxplot { entries }),
        title: ctx.title.clone(),
        warnings: Vec::new(),
        tokens: ctx.tokens.clone(),
    })
}

fn parse_boxplot_strict(ctx: &ParseContext) -> Option<ParsedInput> {
    let mut entries = Vec::new();
    for raw_line in ctx.body.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        let (label, rest) = line.split_once(':')?;
        let parts: Vec<&str> = rest.split(',').map(str::trim).filter(|s| !s.is_empty()).collect();
        if parts.len() < 5 {
            return None;
        }
        let nums: Vec<f64> = parts
            .iter()
            .filter_map(|p| parse_localized_number(p).map(|n| n.value))
            .collect();
        if nums.len() != parts.len() {
            return None;
        }
        entries.push(compute_boxplot(label.trim(), &nums)?);
    }

    if entries.is_empty() {
        return None;
    }

    Some(ParsedInput {
        parser_id: "matrix".to_string(),
        data: CanonicalData::Matrix(MatrixData::Boxplot { entries }),
        title: ctx.title.clone(),
        warnings: Vec::new(),
        tokens: ctx.tokens.clone(),
    })
}
