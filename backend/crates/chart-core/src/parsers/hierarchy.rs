use crate::lexer::{parse_localized_number, ParseContext};
use crate::parsers::ParsedInput;
use crate::shapes::{CanonicalData, HierarchyData, HierarchyNode};
use crate::traits::ParserPlugin;

/// Extrai estruturas hierárquicas:
/// 1. Caminhos com `>`: `Empresa > Tech > Backend: 12`
/// 2. Árvore indentada:
/// ```text
/// Empresa
///   Tech
///     Backend: 12
///     Frontend: 8
/// ```
pub struct HierarchyParser;

impl ParserPlugin for HierarchyParser {
    fn id(&self) -> &str {
        "hierarchy"
    }

    fn priority(&self) -> u16 {
        20
    }

    fn parse(&self, ctx: &ParseContext) -> Option<ParsedInput> {
        if let Some(parsed) = parse_path_hierarchy(ctx) {
            return Some(parsed);
        }
        parse_indented_hierarchy(ctx)
    }
}

fn parse_path_hierarchy(ctx: &ParseContext) -> Option<ParsedInput> {
    let mut roots: Vec<HierarchyNode> = Vec::new();
    let mut unit: Option<String> = None;
    let mut matched = 0usize;

    for raw_line in ctx.body.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        if !line.contains('>') {
            return None;
        }
        let (path_part, val_part) = line.rsplit_once(':')?;
        let segments: Vec<&str> = path_part
            .split('>')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .collect();
        if segments.len() < 2 {
            return None;
        }
        let num = parse_localized_number(val_part.trim())?;
        if unit.is_none() {
            unit = num.unit;
        }

        insert_path(&mut roots, &segments, num.value);
        matched += 1;
    }

    if matched == 0 {
        return None;
    }

    Some(ParsedInput {
        parser_id: "hierarchy".to_string(),
        data: CanonicalData::Hierarchy(HierarchyData { roots, unit }),
        title: ctx.title.clone(),
        warnings: Vec::new(),
        tokens: ctx.tokens.clone(),
    })
}

fn insert_path(nodes: &mut Vec<HierarchyNode>, segments: &[&str], value: f64) {
    let head = segments[0];
    let pos = nodes.iter().position(|n| n.name == head);
    let idx = match pos {
        Some(i) => i,
        None => {
            nodes.push(HierarchyNode {
                name: head.to_string(),
                value: None,
                children: Vec::new(),
            });
            nodes.len() - 1
        }
    };

    if segments.len() == 1 {
        nodes[idx].value = Some(nodes[idx].value.unwrap_or(0.0) + value);
    } else {
        insert_path(&mut nodes[idx].children, &segments[1..], value);
    }
}

fn parse_indented_hierarchy(ctx: &ParseContext) -> Option<ParsedInput> {
    let lines: Vec<(usize, &str)> = ctx
        .body
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| {
            let indent = l
                .chars()
                .take_while(|c| *c == ' ' || *c == '\t')
                .map(|c| if c == '\t' { 2 } else { 1 })
                .sum::<usize>();
            (indent, l.trim())
        })
        .collect();

    if lines.len() < 3 {
        return None;
    }

    let has_indent = lines.iter().any(|(i, _)| *i > 0);
    if !has_indent {
        return None;
    }

    // Precisa ter pelo menos um nó pai sem valor numérico e folhas com valor (ou todos em formato de árvore)
    let mut stack: Vec<(usize, HierarchyNode)> = Vec::new();
    let mut roots: Vec<HierarchyNode> = Vec::new();
    let mut unit: Option<String> = None;
    let mut has_numeric_leaf = false;

    for (indent, text) in lines {
        let cleaned = text
            .trim_start_matches('-')
            .trim_start_matches('*')
            .trim();

        let (name, value) = if let Some((k, v)) = cleaned.rsplit_once(':') {
            let v_trim = v.trim();
            if v_trim.is_empty() {
                (k.trim().to_string(), None)
            } else if let Some(num) = parse_localized_number(v_trim) {
                if unit.is_none() {
                    unit = num.unit;
                }
                has_numeric_leaf = true;
                (k.trim().to_string(), Some(num.value))
            } else {
                return None;
            }
        } else {
            (cleaned.to_string(), None)
        };

        let node = HierarchyNode {
            name,
            value,
            children: Vec::new(),
        };

        while let Some((top_indent, _)) = stack.last() {
            if *top_indent >= indent {
                let (_, finished) = stack.pop().unwrap();
                if let Some((_, parent)) = stack.last_mut() {
                    parent.children.push(finished);
                } else {
                    roots.push(finished);
                }
            } else {
                break;
            }
        }

        stack.push((indent, node));
    }

    while let Some((_, finished)) = stack.pop() {
        if let Some((_, parent)) = stack.last_mut() {
            parent.children.push(finished);
        } else {
            roots.push(finished);
        }
    }

    let has_nesting = roots.iter().any(|r| !r.children.is_empty());
    if !has_nesting || !has_numeric_leaf {
        return None;
    }

    Some(ParsedInput {
        parser_id: "hierarchy".to_string(),
        data: CanonicalData::Hierarchy(HierarchyData { roots, unit }),
        title: ctx.title.clone(),
        warnings: Vec::new(),
        tokens: ctx.tokens.clone(),
    })
}
