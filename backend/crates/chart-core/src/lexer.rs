use std::sync::OnceLock;

use regex::Regex;

use crate::shapes::AxisKind;
use crate::spec::{NumberFormatConfig, ReferenceLineConfig, SortOrder, StyleOverride, TokenKind, TokenSpan};
use crate::transform::{AggOp, CompareOp, FillStrategy, TransformStep};

/// Contexto pré-processado pelo lexer antes de executar os parsers.
#[derive(Debug, Clone)]
pub struct ParseContext {
    pub raw_text: String,
    pub body: String,
    pub title: Option<String>,
    pub chart_hint: Option<String>,
    pub theme_hint: Option<String>,
    pub unit_hint: Option<String>,
    pub max_points_hint: Option<usize>,
    pub top_n_hint: Option<usize>,
    pub sort_hint: Option<SortOrder>,
    pub style_hint: Option<StyleOverride>,
    pub transform_hints: Vec<TransformStep>,
    pub tokens: Vec<TokenSpan>,
}

/// Valor numérico normalizado junto com unidade opcional detectada.
#[derive(Debug, Clone, PartialEq)]
pub struct ParsedNumber {
    pub value: f64,
    pub unit: Option<String>,
}

/// Pré-extrai diretivas (`@theme`, `@unit`, `@title`, `@max_points`), dica de gráfico
/// e título entre aspas no cabeçalho ou em frases introdutórias PT/EN.
pub fn prepare_context(raw_text: &str) -> ParseContext {
    let normalized = raw_text.replace("\r\n", "\n").replace('\r', "\n");
    let mut title = None;
    let mut chart_hint = None;
    let mut theme_hint = None;
    let mut unit_hint = None;
    let mut max_points_hint = None;
    let mut top_n_hint = None;
    let mut sort_hint = None;
    let mut style_hint: Option<StyleOverride> = None;
    let mut transform_hints: Vec<TransformStep> = Vec::new();
    let mut tokens = Vec::new();
    let mut body_lines = Vec::new();

    let directive_re = cached_regex(r"^@([a-zA-Z_]+)(?:\s+(.*))?$");
    let header_re = cached_regex(r#"(?i)^(?:gr[aá]fico\s+(?:de\s+)?)?([a-zA-ZÀ-ÿ0-9\-/%\s]{2,30}?)\s+"([^"]+)"\s*$"#);
    let prose_header_re = cached_regex(
        r"(?i)^gr[aá]fico\s+de\s+([a-zA-ZÀ-ÿ0-9\-/%\s]{2,28}?)(?:\s+(?:de|da|do|dos|das|sobre|para)\s+([^:\n]+?))?\s*:\s*(.*)$",
    );
    let en_prose_header_re = cached_regex(
        r"(?i)^([a-zA-Z0-9\-\s]{2,24}?)\s+chart(?:\s+(?:of|for)\s+([^:\n]+?))?\s*:\s*(.*)$",
    );
    let intent_header_re = cached_regex(
        r"(?i)^(?:(?:quero|mostre|mostrar|gerar|criar|crie|exibir|show|compare|create)\s+)?(ranking|evolu[cç][aã]o|tend[eê]ncia|hist[oó]rico|distribui[cç][aã]o|propor[cç][aã]o|participa[cç][aã]o|divis[aã]o|funil|funnel|comparar|meta)(?:\s+(?:de|da|do|dos|das|por|pelo|pela|em|no|na|sobre|para|by|per|of|for)\s+([^:\n]+?))?\s*:\s*(.+)$",
    );
    let top_n_re = cached_regex(r"(?i)\b(?:top\s+(\d+)|os\s+(\d+)\s+(?:maiores|principais))\b");

    let mut offset = 0usize;
    let mut seen_content = false;

    for raw_line in normalized.split('\n') {
        let line_len = raw_line.len();
        let trimmed = raw_line.trim();
        let line_start = offset + (raw_line.len() - raw_line.trim_start().len());
        offset += line_len + 1;

        if trimmed.is_empty() {
            if seen_content {
                body_lines.push(String::new());
            }
            continue;
        }

        // Diretivas @chave [valor]
        if let Some(cap) = directive_re.captures(trimmed) {
            let key = cap[1].to_ascii_lowercase();
            let val = cap
                .get(2)
                .map(|m| m.as_str().trim().trim_matches('"').to_string())
                .unwrap_or_default();
            match key.as_str() {
                "title" | "titulo" if !val.is_empty() => title = Some(val),
                "chart" | "grafico" | "tipo" if !val.is_empty() => chart_hint = match_chart_keyword(&val),
                "theme" | "tema" if !val.is_empty() => theme_hint = Some(val.to_ascii_lowercase()),
                "unit" | "unidade" if !val.is_empty() => unit_hint = Some(val),
                "max_points" | "maxpoints" => {
                    if let Ok(n) = val.parse::<usize>() {
                        max_points_hint = Some(n);
                    }
                }
                "top_n" | "topn" | "top" => {
                    if let Ok(n) = val.parse::<usize>() {
                        top_n_hint = Some(n);
                    }
                }
                "sort" | "ordenar" => {
                    let v = fold_pt(&val);
                    if matches!(v.as_str(), "asc" | "crescente") {
                        sort_hint = Some(SortOrder::Asc);
                    } else if matches!(v.as_str(), "desc" | "decrescente") {
                        sort_hint = Some(SortOrder::Desc);
                    }
                }
                "agg" | "agrupar" => {
                    let agg = match fold_pt(&val).as_str() {
                        "sum" | "soma" => Some(AggOp::Sum),
                        "count" | "contar" | "contagem" => Some(AggOp::Count),
                        "avg" | "media" => Some(AggOp::Avg),
                        "median" | "mediana" => Some(AggOp::Median),
                        "min" | "minimo" => Some(AggOp::Min),
                        "max" | "maximo" => Some(AggOp::Max),
                        "first" | "primeiro" => Some(AggOp::First),
                        "last" | "ultimo" => Some(AggOp::Last),
                        _ => None,
                    };
                    if let Some(op) = agg {
                        transform_hints.push(TransformStep::GroupBy { agg: op });
                    }
                }
                "filter" | "filtrar" => {
                    let re_flt = cached_regex(r"^(>=|<=|!=|==|>|<)\s*(-?[0-9.,]+)$");
                    if let Some(fcap) = re_flt.captures(val.trim()) {
                        let cmp = match &fcap[1] {
                            ">" => CompareOp::Gt,
                            ">=" => CompareOp::Gte,
                            "<" => CompareOp::Lt,
                            "<=" => CompareOp::Lte,
                            "==" => CompareOp::Eq,
                            _ => CompareOp::Neq,
                        };
                        if let Some(num) = parse_localized_number(&fcap[2]) {
                            transform_hints.push(TransformStep::FilterValue {
                                cmp,
                                value: num.value,
                            });
                        }
                    }
                }
                "pct" | "percent" => {
                    transform_hints.push(TransformStep::NormalizePct);
                }
                "cumsum" | "acumulado" => {
                    transform_hints.push(TransformStep::CumulativeSum);
                }
                "avg" | "moving_avg" | "media_movel" => {
                    if let Ok(w) = val.parse::<usize>() {
                        if w >= 1 {
                            transform_hints.push(TransformStep::MovingAverage { window: w });
                        }
                    }
                }
                "pct_change" | "variacao" => {
                    transform_hints.push(TransformStep::PctChange);
                }
                "diff" => {
                    transform_hints.push(TransformStep::Diff);
                }
                "scale" | "escala" => {
                    if let Some(num) = parse_localized_number(&val) {
                        transform_hints.push(TransformStep::Scale { factor: num.value });
                    }
                }
                "round" | "arredondar" => {
                    if let Ok(d) = val.parse::<u32>() {
                        transform_hints.push(TransformStep::Round { decimals: d });
                    }
                }
                "fill_nulls" => {
                    let strategy = match fold_pt(&val).as_str() {
                        "avg" | "media" => FillStrategy::Avg,
                        "prev" | "anterior" => FillStrategy::Prev,
                        _ => FillStrategy::Zero,
                    };
                    transform_hints.push(TransformStep::FillNulls { strategy });
                }
                "drop_nulls" => {
                    transform_hints.push(TransformStep::DropNulls);
                }
                "colors" | "cores" | "palette" | "paleta" if !val.is_empty() => {
                    let colors: Vec<String> = val
                        .split([',', ';', ' '])
                        .map(|c| c.trim().to_string())
                        .filter(|c| !c.is_empty())
                        .collect();
                    if !colors.is_empty() {
                        style_hint.get_or_insert_with(StyleOverride::default).palette = Some(colors);
                    }
                }
                "bg" | "fundo" | "background" if !val.is_empty() => {
                    style_hint.get_or_insert_with(StyleOverride::default).background = Some(val);
                }
                "text" | "texto" | "text_color" if !val.is_empty() => {
                    style_hint.get_or_insert_with(StyleOverride::default).text_color = Some(val);
                }
                "grid" | "grade" if !val.is_empty() => {
                    style_hint.get_or_insert_with(StyleOverride::default).grid_line_color = Some(val);
                }
                "font" | "fonte" if !val.is_empty() => {
                    style_hint.get_or_insert_with(StyleOverride::default).font_family = Some(val);
                }
                "pointer" | "ponteiro" if !val.is_empty() => {
                    let norm = fold_pt(&val);
                    let mapped = match norm.as_str() {
                        "triangle" | "seta" | "triangulo" => "triangle",
                        "none" | "nenhum" | "off" => "none",
                        _ => "needle",
                    };
                    style_hint.get_or_insert_with(StyleOverride::default).gauge_pointer = Some(mapped.to_string());
                }
                "subtitle" | "subtitulo" if !val.is_empty() => {
                    style_hint.get_or_insert_with(StyleOverride::default).subtitle = Some(val);
                }
                "labels" | "rotulos" => {
                    let on = parse_bool_flag(&val, true);
                    style_hint.get_or_insert_with(StyleOverride::default).show_data_labels = Some(on);
                }
                "legend" | "legenda" if !val.is_empty() => {
                    let mapped = match fold_pt(&val).as_str() {
                        "top" | "topo" | "cima" => Some("top"),
                        "bottom" | "rodape" | "baixo" => Some("bottom"),
                        "left" | "esquerda" => Some("left"),
                        "right" | "direita" => Some("right"),
                        "none" | "off" | "oculta" | "ocultar" => Some("none"),
                        _ => None,
                    };
                    if let Some(pos) = mapped {
                        style_hint.get_or_insert_with(StyleOverride::default).legend_position = Some(pos.to_string());
                    }
                }
                "radius" | "raio" => {
                    if let Ok(r) = val.parse::<u16>() {
                        style_hint.get_or_insert_with(StyleOverride::default).bar_radius = Some(r);
                    }
                }
                "gradient" | "gradiente" => {
                    let on = parse_bool_flag(&val, true);
                    style_hint.get_or_insert_with(StyleOverride::default).gradient = Some(on);
                }
                "shadow" | "sombra" => {
                    let on = parse_bool_flag(&val, true);
                    style_hint.get_or_insert_with(StyleOverride::default).shadow = Some(on);
                }
                "grid_style" | "estilo_grade" if !val.is_empty() => {
                    let mapped = match fold_pt(&val).as_str() {
                        "solid" | "solida" => Some("solid"),
                        "dashed" | "tracejada" => Some("dashed"),
                        "dotted" | "pontilhada" => Some("dotted"),
                        "none" | "off" | "oculta" => Some("none"),
                        _ => None,
                    };
                    if let Some(gs) = mapped {
                        style_hint.get_or_insert_with(StyleOverride::default).grid_style = Some(gs.to_string());
                    }
                }
                "ref" | "meta" if !val.is_empty() => {
                    let mut parts = val.splitn(2, char::is_whitespace);
                    if let Some(num_str) = parts.next() {
                        if let Some(num) = parse_localized_number(num_str) {
                            let label = parts
                                .next()
                                .map(|s| s.trim().trim_matches('"').to_string())
                                .filter(|s| !s.is_empty());
                            style_hint.get_or_insert_with(StyleOverride::default).reference_line =
                                Some(ReferenceLineConfig {
                                    value: num.value,
                                    label,
                                    color: None,
                                });
                        }
                    }
                }
                "mark_avg" | "media" => {
                    let on = parse_bool_flag(&val, true);
                    style_hint.get_or_insert_with(StyleOverride::default).mark_avg = Some(on);
                }
                "mark_minmax" | "minmax" => {
                    let on = parse_bool_flag(&val, true);
                    style_hint.get_or_insert_with(StyleOverride::default).mark_minmax = Some(on);
                }
                "format" | "formato" if !val.is_empty() => {
                    let mapped = match fold_pt(&val).as_str() {
                        "brl" | "r$" | "reais" | "real" => "brl",
                        "usd" | "us$" | "dolar" => "usd",
                        "eur" | "euro" => "eur",
                        "percent" | "%" | "pct" => "percent",
                        "compact" | "compacto" => "compact",
                        "decimal" | "numero" => "decimal",
                        _ => "auto",
                    };
                    style_hint.get_or_insert_with(StyleOverride::default).number_format =
                        Some(NumberFormatConfig {
                            mode: mapped.to_string(),
                            decimals: None,
                            locale: Some("pt-BR".to_string()),
                            prefix: None,
                            suffix: None,
                        });
                }
                _ => {
                    body_lines.push(raw_line.to_string());
                    seen_content = true;
                    continue;
                }
            }
            tokens.push(TokenSpan {
                start: line_start,
                end: line_start + trimmed.len(),
                kind: TokenKind::Directive,
            });
            continue;
        }

        // Cabeçalho estilo DSL: `barras "Vendas 2026"` ou `sankey "Funil"`
        if !seen_content {
            if let Some(cap) = header_re.captures(trimmed) {
                let maybe_kw = cap[1].trim();
                if let Some(id) = match_chart_keyword(maybe_kw) {
                    chart_hint = Some(id);
                    title = Some(cap[2].trim().to_string());
                    tokens.push(TokenSpan {
                        start: line_start,
                        end: line_start + trimmed.len(),
                        kind: TokenKind::Title,
                    });
                    continue;
                }
            }

            // Só uma keyword de gráfico isolada na primeira linha: `sankey` / `donut`
            if let Some(id) = match_chart_keyword(trimmed) {
                chart_hint = Some(id);
                tokens.push(TokenSpan {
                    start: line_start,
                    end: line_start + trimmed.len(),
                    kind: TokenKind::Directive,
                });
                continue;
            }

            // Cabeçalho em frase PT-BR: `Gráfico de linha de receita: em janeiro foi R$ 10 mil...`
            if let Some(cap) = prose_header_re.captures(trimmed) {
                if let Some(id) = match_chart_keyword(cap[1].trim()) {
                    chart_hint = Some(id);
                    if let Some(t) = cap.get(2) {
                        let t_str = t.as_str().trim();
                        if !t_str.is_empty() {
                            title = Some(capitalize_first(t_str));
                        }
                    }
                    tokens.push(TokenSpan {
                        start: line_start,
                        end: line_start + cap[0].find(':').unwrap_or(trimmed.len()),
                        kind: TokenKind::Title,
                    });
                    let rest = cap[3].trim();
                    if !rest.is_empty() {
                        body_lines.push(rest.to_string());
                        seen_content = true;
                    }
                    continue;
                }
            }

            // Cabeçalho em frase EN: `Line chart of revenue: Jan 10k, Feb 15k`
            if let Some(cap) = en_prose_header_re.captures(trimmed) {
                if let Some(id) = match_chart_keyword(cap[1].trim()) {
                    chart_hint = Some(id);
                    if let Some(t) = cap.get(2) {
                        let t_str = t.as_str().trim();
                        if !t_str.is_empty() {
                            title = Some(capitalize_first(t_str));
                        }
                    }
                    let rest = cap[3].trim();
                    if !rest.is_empty() {
                        body_lines.push(rest.to_string());
                        seen_content = true;
                    }
                    continue;
                }
            }

            // Cabeçalho natural de intenção: `ranking de vendedores: Ana 45 mil, Bruno 62 mil`
            // ou `meta de vendas: atingimos 82 mil de 100 mil`
            if let Some(cap) = intent_header_re.captures(trimmed) {
                let intent = fold_pt(cap[1].trim());
                let maybe_title = cap.get(2).map(|m| m.as_str().trim()).unwrap_or("");
                let rest = cap[3].trim();

                let is_ratio_meta = intent == "meta";
                if is_ratio_meta {
                    let lbl = if maybe_title.is_empty() {
                        "Meta".to_string()
                    } else {
                        capitalize_first(maybe_title)
                    };
                    if title.is_none() {
                        title = Some(lbl.clone());
                    }
                    body_lines.push(format!("{lbl}: {rest}"));
                    seen_content = true;
                    continue;
                }

                let mapped_chart = match intent.as_str() {
                    "ranking" => {
                        sort_hint = Some(SortOrder::Desc);
                        Some("bar-horizontal".to_string())
                    }
                    "evolucao" | "tendencia" | "historico" => Some("line".to_string()),
                    "distribuicao" | "proporcao" | "participacao" | "divisao" => {
                        if fold_pt(maybe_title).contains("pizza") {
                            Some("pie".to_string())
                        } else {
                            Some("donut".to_string())
                        }
                    }
                    "funil" | "funnel" => {
                        if rest.contains("->") || rest.contains("=>") {
                            Some("sankey".to_string())
                        } else {
                            Some("funnel".to_string())
                        }
                    }
                    "comparar" => Some("bar".to_string()),
                    _ => None,
                };

                if let Some(id) = mapped_chart {
                    chart_hint = Some(id);
                    if !maybe_title.is_empty() && title.is_none() {
                        let clean_t = maybe_title
                            .replace("em pizza", "")
                            .replace("em rosca", "")
                            .trim()
                            .to_string();
                        if !clean_t.is_empty() {
                            title = Some(capitalize_first(&clean_t));
                        }
                    }
                    tokens.push(TokenSpan {
                        start: line_start,
                        end: line_start + trimmed.find(':').unwrap_or(trimmed.len()),
                        kind: TokenKind::Title,
                    });
                    if !rest.is_empty() {
                        body_lines.push(rest.to_string());
                        seen_content = true;
                    }
                    continue;
                }
            }

            // Linha de título isolada: `Vendas por Trimestre` antes de pares chave:valor
            if trimmed.starts_with('#') {
                let heading = trimmed.trim_start_matches('#').trim();
                if !heading.is_empty() && title.is_none() {
                    title = Some(heading.to_string());
                    tokens.push(TokenSpan {
                        start: line_start,
                        end: line_start + trimmed.len(),
                        kind: TokenKind::Title,
                    });
                    continue;
                }
            }
        }

        // Fallback: se o usuário mencionou "pizza" ou "linha" em alguma frase e não há hint ainda
        if chart_hint.is_none() && (trimmed.to_lowercase().starts_with("gráfico ") || trimmed.to_lowercase().starts_with("grafico ")) {
            chart_hint = scan_chart_keyword(trimmed);
        }

        seen_content = true;
        body_lines.push(raw_line.to_string());
    }

    // Remove linhas vazias ao final
    while body_lines.last().map(|l| l.trim().is_empty()).unwrap_or(false) {
        body_lines.pop();
    }

    // Detecta modificadores naturais em qualquer ponto do texto (tema, ordenação, top N, unidade)
    let folded_all = fold_pt(&normalized);
    if theme_hint.is_none() {
        if folded_all.contains("tema escuro")
            || folded_all.contains("modo escuro")
            || folded_all.contains("dark mode")
        {
            theme_hint = Some("dark".to_string());
        } else if folded_all.contains("tema corporativo") || folded_all.contains("corporate") {
            theme_hint = Some("corporate".to_string());
        } else if folded_all.contains("tema claro") || folded_all.contains("light mode") {
            theme_hint = Some("default".to_string());
        }
    }
    if sort_hint.is_none() {
        if folded_all.contains("crescente") || folded_all.contains("menor para o maior") {
            sort_hint = Some(SortOrder::Asc);
        } else if folded_all.contains("ordenado")
            || folded_all.contains("decrescente")
            || folded_all.contains("maior para o menor")
            || folded_all.contains("maior pro menor")
        {
            sort_hint = Some(SortOrder::Desc);
        }
    }
    if top_n_hint.is_none() {
        if let Some(cap) = top_n_re.captures(&folded_all) {
            let n_str = cap.get(1).or_else(|| cap.get(2)).map(|m| m.as_str());
            if let Some(n) = n_str.and_then(|s| s.parse::<usize>().ok()) {
                if n > 0 {
                    top_n_hint = Some(n);
                }
            }
        }
    }
    if unit_hint.is_none() {
        if folded_all.contains("em reais") {
            unit_hint = Some("R$".to_string());
        } else if folded_all.contains("em porcentagem") || folded_all.contains("em percentual") {
            unit_hint = Some("%".to_string());
        }
    }

    // Remove frases de modificador isoladas (ex: "top 3", "ordenado", "tema escuro") das linhas de corpo
    let modifier_only_re = cached_regex(
        r"(?i)^(?:(?:tema|modo)\s+(?:escuro|claro|corporativo)|dark\s+mode|light\s+mode|ordenado|decrescente|crescente|do\s+(?:maior|menor)\s+(?:para\s+o|pro)\s+(?:menor|maior)|top\s+\d+|os\s+\d+\s+(?:maiores|principais)|em\s+(?:reais|porcentagem|percentual))$",
    );
    let cleaned_body: Vec<String> = body_lines
        .into_iter()
        .filter(|l| {
            let t = l.trim();
            t.is_empty() || !modifier_only_re.is_match(t)
        })
        .collect();

    ParseContext {
        raw_text: raw_text.to_string(),
        body: cleaned_body.join("\n"),
        title,
        chart_hint,
        theme_hint,
        unit_hint,
        max_points_hint,
        top_n_hint,
        sort_hint,
        style_hint,
        transform_hints,
        tokens,
    }
}

/// Remove acentos básicos e normaliza para lowercase ASCII-friendly para matching determinístico.
pub fn fold_pt(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ã' | 'ä' | 'Á' | 'À' | 'Â' | 'Ã' | 'Ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' | 'É' | 'È' | 'Ê' | 'Ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' | 'Í' | 'Ì' | 'Î' | 'Ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' | 'Ó' | 'Ò' | 'Ô' | 'Õ' | 'Ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' | 'Ú' | 'Ù' | 'Û' | 'Ü' => 'u',
            'ç' | 'Ç' => 'c',
            other => other.to_ascii_lowercase(),
        })
        .collect()
}

/// Mapeia palavras-chave PT/EN para o `id` canônico de um dos 35 gráficos.
pub fn match_chart_keyword(raw: &str) -> Option<String> {
    let k = fold_pt(raw.trim());
    let k = k.trim_matches(|c: char| !c.is_alphanumeric() && c != '-' && c != ' ' && c != '%');
    let id = match k {
        "barra" | "barras" | "bar" | "column" | "columns" | "coluna" | "colunas" => "bar",
        "barra horizontal" | "barras horizontais" | "hbar" | "horizontal bar" | "ranking" => "bar-horizontal",
        "barra empilhada" | "barras empilhadas" | "empilhada" | "empilhadas" | "stacked" | "stacked bar" | "bar-stacked" => "bar-stacked",
        "barra empilhada 100%" | "barras empilhadas 100%" | "empilhada 100%" | "100% stacked" | "bar-stacked-100" => "bar-stacked-100",
        "lollipop" | "pirulito" | "haste" => "lollipop",
        "cascata" | "waterfall" | "ponte" | "bridge" => "waterfall",
        "linha" | "linhas" | "line" | "lines" | "evolucao" | "tendencia" => "line",
        "spline" | "suave" | "linha suave" | "curva" | "smooth" | "smooth line" => "spline",
        "degrau" | "degraus" | "step" | "step line" | "step-line" | "linha em degraus" => "step-line",
        "area" | "areas" | "preenchido" => "area",
        "area empilhada" | "areas empilhadas" | "stacked area" | "area-stacked" => "area-stacked",
        "combo" | "combinado" | "misto" | "barra e linha" => "combo",
        "pareto" | "80/20" | "acumulado" => "pareto",
        "pizza" | "pie" | "setores" | "torta" => "pie",
        "rosca" | "donut" | "doughnut" | "anel" => "donut",
        "meia rosca" | "meia-rosca" | "semi donut" | "semi-donut" | "semicirculo" => "semi-donut",
        "rosa" | "rose" | "nightingale" | "polar" => "rose",
        "funil" | "funnel" | "conversao" => "funnel",
        "radar" | "teia" | "aranha" | "spider" => "radar",
        "histograma" | "histogram" | "distribuicao" | "frequencia" => "histogram",
        "boxplot" | "box" | "quartil" | "quartis" => "boxplot",
        "dispersao" | "scatter" | "pontos" => "scatter",
        "bolha" | "bolhas" | "bubble" => "bubble",
        "heatmap" | "calor" | "mapa de calor" | "matriz" => "heatmap",
        "calendario" | "calendar" | "calendar-heatmap" | "calendario de calor" => "calendar-heatmap",
        "candlestick" | "candle" | "ohlc" | "vela" | "velas" => "candlestick",
        "sankey" | "fluxo" | "flow" => "sankey",
        "grafo" | "rede" | "graph" | "network" => "graph",
        "treemap" | "mapa de arvore" | "blocos" => "treemap",
        "sunburst" | "explosao solar" => "sunburst",
        "arvore" | "tree" | "organograma" | "hierarquia" => "tree",
        "big-number" | "big number" | "bignumber" | "numero grande" => "big-number",
        "gauge" | "velocimetro" | "medidor" => "gauge",
        "progresso" | "progress" | "progress-ring" | "anel de progresso" | "kpi" => "progress-ring",
        "bullet" | "meta" | "alvo" | "target" => "bullet",
        _ => return None,
    };
    Some(id.to_string())
}

fn scan_chart_keyword(text: &str) -> Option<String> {
    let folded = fold_pt(text);
    let phrases = [
        "barra empilhada 100%", "barras empilhadas 100%", "barras horizontais",
        "barra horizontal", "barras empilhadas", "barra empilhada",
        "area empilhada", "mapa de calor", "mapa de arvore", "meia rosca",
        "linha suave", "linha em degraus", "calendario de calor",
        "candlestick", "waterfall", "histograma", "histogram", "boxplot",
        "dispersao", "scatter", "sunburst", "treemap", "lollipop",
        "pareto", "sankey", "funnel", "funil", "radar", "donut", "rosca",
        "pizza", "pie", "gauge", "velocimetro", "bullet", "progresso",
        "heatmap", "bubble", "bolhas", "cascata", "spline", "linha",
        "barras", "barra", "area", "grafo", "arvore", "combo",
    ];
    for p in phrases {
        if folded.contains(p) {
            if let Some(id) = match_chart_keyword(p) {
                return Some(id);
            }
        }
    }
    None
}

/// Normaliza números PT-BR e EN com moedas, percentuais e sufixos (`mil`, `k`, `M`, `milhão`, `bi`, `B`).
/// Exemplos: `"R$ 1.200,50"` → `1200.5`, `"14,5k"` → `14500.0`, `"1,5 mil"` → `1500.0`,
/// `"2,3 milhões"` → `2_300_000.0`, `"40%"` → `40.0`, `"$1,200.50"` → `1200.5`.
pub fn parse_localized_number(raw: &str) -> Option<ParsedNumber> {
    let mut s = raw.trim().to_string();
    if s.is_empty() {
        return None;
    }

    let mut unit: Option<String> = None;
    let mut negative = false;

    // Detecta sinal negativo/positivo antes da moeda (ex: "-R$ 50,25")
    if let Some(rest) = s.strip_prefix('-') {
        s = rest.trim().to_string();
        negative = true;
    } else if let Some(rest) = s.strip_prefix('+') {
        s = rest.trim().to_string();
    }

    // Detecta e remove moedas prefixadas
    for currency in ["R$", "US$", "USD", "BRL", "EUR", "$", "€", "£"] {
        if let Some(rest) = s.strip_prefix(currency) {
            let norm = if currency == "USD" { "US$" } else if currency == "BRL" { "R$" } else if currency == "EUR" { "€" } else { currency };
            unit = Some(norm.to_string());
            s = rest.trim().to_string();
            break;
        }
    }

    // Detecta sinal negativo/positivo entre moeda e número (ex: "R$ -50,25")
    if let Some(rest) = s.strip_prefix('-') {
        s = rest.trim().to_string();
        negative = true;
    } else if let Some(rest) = s.strip_prefix('+') {
        s = rest.trim().to_string();
    }

    // Detecta unidade/multiplicador final
    let re_num = cached_regex(
        r"(?i)^([0-9][0-9.,]*)\s*(%|milh[oõ]es|milh[aã]o|bilh[oõ]es|bilh[aã]o|trilh[oõ]es|trilh[aã]o|mil|bi|mm|m|k|b|un|pts|kg|g|h|ms|s|gb|mb|tb)?$",
    );
    let cap = re_num.captures(&s)?;
    let num_part = &cap[1];
    let suffix_raw = cap.get(2).map(|m| m.as_str()).unwrap_or("");
    let suffix = fold_pt(suffix_raw);

    let mut multiplier = 1.0_f64;
    match suffix.as_str() {
        "%" => {
            if unit.is_none() {
                unit = Some("%".to_string());
            }
        }
        "k" | "mil" => multiplier = 1_000.0,
        "m" | "mm" | "milhao" | "milhoes" => multiplier = 1_000_000.0,
        "b" | "bi" | "bilhao" | "bilhoes" => multiplier = 1_000_000_000.0,
        "trilhao" | "trilhoes" => multiplier = 1_000_000_000_000.0,
        "" => {}
        other => {
            if unit.is_none() {
                unit = Some(other.to_string());
            }
        }
    }

    let base = parse_decimal_separator(num_part)?;
    let mut val = base * multiplier;
    if negative {
        val = -val;
    }

    Some(ParsedNumber { value: val, unit })
}

fn parse_decimal_separator(num_part: &str) -> Option<f64> {
    let has_comma = num_part.contains(',');
    let has_dot = num_part.contains('.');

    let clean = match (has_dot, has_comma) {
        (true, true) => {
            let last_dot = num_part.rfind('.').unwrap();
            let last_comma = num_part.rfind(',').unwrap();
            if last_comma > last_dot {
                // PT-BR: 1.234,56
                num_part.replace('.', "").replace(',', ".")
            } else {
                // EN: 1,234.56
                num_part.replace(',', "")
            }
        }
        (false, true) => {
            let parts: Vec<&str> = num_part.split(',').collect();
            if parts.len() == 2 && parts[1].len() == 3 && parts[0].len() <= 3 && parts[0] != "0" {
                // Pode ser separador de milhar EN: 1,200 ou decimal PT-BR de 3 casas.
                // Para números inteiros como "1,200" ou "25,000", tratamos como milhar se parte decimal for "000" ou se houver >= 2 vírgulas.
                if parts[1] == "000" {
                    num_part.replace(',', "")
                } else {
                    num_part.replace(',', ".")
                }
            } else if parts.len() > 2 {
                num_part.replace(',', "")
            } else {
                num_part.replace(',', ".")
            }
        }
        (true, false) => {
            let parts: Vec<&str> = num_part.split('.').collect();
            if parts.len() > 2 {
                // PT-BR milhares: 1.200.000
                num_part.replace('.', "")
            } else if parts.len() == 2 && parts[1].len() == 3 && parts[0].len() <= 3 && parts[0] != "0" {
                // Ambiguidade comum: "1.200" em PT-BR é 1200; "1.234" pode ser decimal em EN.
                // Se os 3 últimos dígitos forem 000 ou 500, ou no formato 1.200, assumimos milhar PT-BR.
                num_part.replace('.', "")
            } else {
                num_part.to_string()
            }
        }
        (false, false) => num_part.to_string(),
    };

    clean.parse::<f64>().ok()
}

/// Detecta se uma lista de rótulos representa um eixo temporal, numérico ou categórico.
pub fn detect_axis_kind(labels: &[String]) -> AxisKind {
    if labels.is_empty() {
        return AxisKind::Category;
    }

    let temporal_count = labels.iter().filter(|l| is_temporal_label(l)).count();
    if temporal_count * 10 >= labels.len() * 7 {
        return AxisKind::Temporal;
    }

    let numeric_count = labels
        .iter()
        .filter(|l| l.trim().parse::<f64>().is_ok())
        .count();
    if numeric_count == labels.len() {
        return AxisKind::Numeric;
    }

    AxisKind::Category
}

/// Verifica se um rótulo representa mês, trimestre, ano, data ISO/BR ou dia da semana.
pub fn is_temporal_label(raw: &str) -> bool {
    let f = fold_pt(raw.trim());
    let months = [
        "jan", "janeiro", "january", "fev", "fevereiro", "feb", "february",
        "mar", "marco", "march", "abr", "abril", "apr", "april",
        "mai", "maio", "may", "jun", "junho", "june", "jul", "julho", "july",
        "ago", "agosto", "aug", "august", "set", "setembro", "sep", "sept", "september",
        "out", "outubro", "oct", "october", "nov", "novembro", "november",
        "dez", "dezembro", "dec", "december",
    ];
    if months.contains(&f.as_str()) {
        return true;
    }

    let quarters = cached_regex(r"(?i)^(?:q[1-4]|t[1-4]|[1-4]t|[1-2]s|s[1-2])(?:\s*/?\s*\d{2,4})?$");
    let year_re = cached_regex(r"^(?:19|20)\d{2}$");
    let iso_date_re = cached_regex(r"^\d{4}-\d{2}(?:-\d{2})?$");
    let br_date_re = cached_regex(r"^\d{1,2}/\d{1,2}(?:/\d{2,4})?$");
    let month_year_re = cached_regex(r"(?i)^(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez|feb|apr|may|aug|sep|oct|dec)[a-z]*[\s/\-']+\d{2,4}$");

    quarters.is_match(&f)
        || year_re.is_match(&f)
        || iso_date_re.is_match(&f)
        || br_date_re.is_match(&f)
        || month_year_re.is_match(&f)
}

pub fn cached_regex(pattern: &'static str) -> &'static Regex {
    use std::collections::HashMap;
    use std::sync::Mutex;

    static CACHE: OnceLock<Mutex<HashMap<&'static str, &'static Regex>>> = OnceLock::new();
    let map = CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    let mut guard = map.lock().expect("regex cache poisoned");
    if let Some(re) = guard.get(pattern) {
        return re;
    }
    let leaked: &'static Regex = Box::leak(Box::new(
        Regex::new(pattern).unwrap_or_else(|e| panic!("invalid regex '{pattern}': {e}")),
    ));
    guard.insert(pattern, leaked);
    leaked
}

pub fn capitalize_first(s: &str) -> String {
    let mut chars = s.chars();
    match chars.next() {
        None => String::new(),
        Some(f) => f.to_uppercase().collect::<String>() + chars.as_str(),
    }
}

fn parse_bool_flag(raw: &str, default_if_empty: bool) -> bool {
    let f = fold_pt(raw.trim());
    if f.is_empty() {
        return default_if_empty;
    }
    !matches!(f.as_str(), "false" | "off" | "0" | "no" | "nao" | "none" | "ocultar")
}
