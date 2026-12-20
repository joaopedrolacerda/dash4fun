use std::collections::HashSet;

use crate::lexer::{cached_regex, parse_localized_number, ParseContext};
use crate::parsers::ParsedInput;
use crate::shapes::{CanonicalData, FlowData, FlowLink, FlowNode};
use crate::traits::ParserPlugin;

/// Extrai fluxos e relações direcionadas:
/// - `Tráfego -> Site: 500`
/// - `Site => Compra (80)`
/// - `A -> B: R$ 1,5 mil`
pub struct FlowParser;

impl ParserPlugin for FlowParser {
    fn id(&self) -> &str {
        "flow"
    }

    fn priority(&self) -> u16 {
        10
    }

    fn parse(&self, ctx: &ParseContext) -> Option<ParsedInput> {
        let re_colon = cached_regex(r"^(.+?)\s*(?:->|=>|→)\s*(.+?)\s*[:=\-]\s*(.+)$");
        let re_paren = cached_regex(r"^(.+?)\s*(?:->|=>|→)\s*(.+?)\s*\(([^()]+)\)\s*$");

        let mut links = Vec::new();
        let mut node_set = HashSet::new();
        let mut node_order = Vec::new();
        let mut unit: Option<String> = None;

        for raw_line in ctx.body.lines() {
            let line = raw_line.trim();
            if line.is_empty() {
                continue;
            }
            if !line.contains("->") && !line.contains("=>") && !line.contains('→') {
                return None;
            }

            let (src, dst, val_str) = if let Some(cap) = re_colon.captures(line) {
                (
                    cap.get(1)?.as_str().trim(),
                    cap.get(2)?.as_str().trim(),
                    cap.get(3)?.as_str().trim(),
                )
            } else if let Some(cap) = re_paren.captures(line) {
                (
                    cap.get(1)?.as_str().trim(),
                    cap.get(2)?.as_str().trim(),
                    cap.get(3)?.as_str().trim(),
                )
            } else {
                return None;
            };

            let num = parse_localized_number(val_str)?;
            if unit.is_none() {
                unit = num.unit;
            }

            if node_set.insert(src.to_string()) {
                node_order.push(FlowNode {
                    name: src.to_string(),
                });
            }
            if node_set.insert(dst.to_string()) {
                node_order.push(FlowNode {
                    name: dst.to_string(),
                });
            }

            links.push(FlowLink {
                source: src.to_string(),
                target: dst.to_string(),
                value: num.value,
            });
        }

        if links.is_empty() {
            return None;
        }

        Some(ParsedInput {
            parser_id: self.id().to_string(),
            data: CanonicalData::Flow(FlowData {
                nodes: node_order,
                links,
                unit,
            }),
            title: ctx.title.clone(),
            warnings: Vec::new(),
            tokens: ctx.tokens.clone(),
        })
    }
}
