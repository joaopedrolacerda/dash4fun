use chart_core::{
    CanonicalData, ChartBuildInput, ChartMetadata, ChartPlugin, CoreError, DataShapeKind,
    HierarchyNode, ThemePlugin,
};
use serde_json::{json, Value};

use super::{base_option, make_meta};

#[derive(Clone, Copy)]
enum FlowHierarchyVariant {
    Sankey,
    Graph,
    Treemap,
    Sunburst,
    Tree,
}

pub struct FlowHierarchyChartPlugin {
    variant: FlowHierarchyVariant,
    meta: ChartMetadata,
}

pub fn register_flow_hierarchy_charts() -> Vec<FlowHierarchyChartPlugin> {
    vec![
        FlowHierarchyChartPlugin {
            variant: FlowHierarchyVariant::Sankey,
            meta: make_meta(
                "sankey",
                "Sankey (Fluxo)",
                "Fluxo",
                "Visualiza volume transferido entre origens e destinos.",
                vec![DataShapeKind::Flow],
                vec![],
                &["sankey", "fluxo", "flow"],
            ),
        },
        FlowHierarchyChartPlugin {
            variant: FlowHierarchyVariant::Graph,
            meta: make_meta(
                "graph",
                "Grafo de Rede",
                "Fluxo",
                "Relacionamentos e conexões em layout force-directed.",
                vec![DataShapeKind::Flow],
                vec![],
                &["grafo", "rede", "graph", "network"],
            ),
        },
        FlowHierarchyChartPlugin {
            variant: FlowHierarchyVariant::Treemap,
            meta: make_meta(
                "treemap",
                "Treemap",
                "Hierarquia",
                "Blocos proporcionais para representar dados hierárquicos.",
                vec![DataShapeKind::Hierarchy],
                vec![],
                &["treemap", "mapa de arvore", "blocos"],
            ),
        },
        FlowHierarchyChartPlugin {
            variant: FlowHierarchyVariant::Sunburst,
            meta: make_meta(
                "sunburst",
                "Sunburst",
                "Hierarquia",
                "Anéis concêntricos para explorar múltiplos níveis hierárquicos.",
                vec![DataShapeKind::Hierarchy],
                vec![],
                &["sunburst", "explosao solar"],
            ),
        },
        FlowHierarchyChartPlugin {
            variant: FlowHierarchyVariant::Tree,
            meta: make_meta(
                "tree",
                "Árvore (Tree)",
                "Hierarquia",
                "Estrutura de árvore ou organograma.",
                vec![DataShapeKind::Hierarchy],
                vec![],
                &["arvore", "tree", "organograma", "hierarquia"],
            ),
        },
    ]
}

impl ChartPlugin for FlowHierarchyChartPlugin {
    fn id(&self) -> &str {
        &self.meta.id
    }

    fn meta(&self) -> &ChartMetadata {
        &self.meta
    }

    fn can_render(&self, data: &CanonicalData) -> bool {
        match (self.variant, data) {
            (FlowHierarchyVariant::Sankey | FlowHierarchyVariant::Graph, CanonicalData::Flow(f)) => {
                !f.links.is_empty()
            }
            (
                FlowHierarchyVariant::Treemap | FlowHierarchyVariant::Sunburst | FlowHierarchyVariant::Tree,
                CanonicalData::Hierarchy(h),
            ) => !h.roots.is_empty(),
            _ => false,
        }
    }

    fn build_option(
        &self,
        input: &ChartBuildInput<'_>,
        theme: &dyn ThemePlugin,
    ) -> Result<Value, CoreError> {
        let mut opt = base_option(input.title, theme, "item");

        match (self.variant, input.data) {
            (FlowHierarchyVariant::Sankey, CanonicalData::Flow(f)) => {
                opt["series"] = json!([{
                    "type": "sankey",
                    "emphasis": { "focus": "adjacency" },
                    "label": { "color": theme.tokens().text_color },
                    "data": f.nodes.iter().map(|n| json!({ "name": n.name })).collect::<Vec<_>>(),
                    "links": f.links.iter().map(|l| json!({
                        "source": l.source,
                        "target": l.target,
                        "value": l.value
                    })).collect::<Vec<_>>()
                }]);
                Ok(opt)
            }
            (FlowHierarchyVariant::Graph, CanonicalData::Flow(f)) => {
                opt["series"] = json!([{
                    "type": "graph",
                    "layout": "force",
                    "roam": true,
                    "label": { "show": true, "position": "right", "color": theme.tokens().text_color },
                    "force": { "repulsion": 220, "edgeLength": 110 },
                    "edgeSymbol": ["none", "arrow"],
                    "data": f.nodes.iter().map(|n| json!({ "name": n.name, "symbolSize": 28 })).collect::<Vec<_>>(),
                    "links": f.links.iter().map(|l| json!({
                        "source": l.source,
                        "target": l.target,
                        "value": l.value
                    })).collect::<Vec<_>>()
                }]);
                Ok(opt)
            }
            (FlowHierarchyVariant::Treemap, CanonicalData::Hierarchy(h)) => {
                opt["series"] = json!([{
                    "type": "treemap",
                    "roam": false,
                    "breadcrumb": { "show": true },
                    "data": h.roots.iter().map(hierarchy_to_json).collect::<Vec<_>>()
                }]);
                Ok(opt)
            }
            (FlowHierarchyVariant::Sunburst, CanonicalData::Hierarchy(h)) => {
                opt["series"] = json!([{
                    "type": "sunburst",
                    "radius": ["15%", "88%"],
                    "data": h.roots.iter().map(hierarchy_to_json).collect::<Vec<_>>()
                }]);
                Ok(opt)
            }
            (FlowHierarchyVariant::Tree, CanonicalData::Hierarchy(h)) => {
                let root = if h.roots.len() == 1 {
                    hierarchy_to_json(&h.roots[0])
                } else {
                    json!({
                        "name": input.title.unwrap_or("Raiz"),
                        "children": h.roots.iter().map(hierarchy_to_json).collect::<Vec<_>>()
                    })
                };
                opt["series"] = json!([{
                    "type": "tree",
                    "orient": "LR",
                    "expandAndCollapse": true,
                    "label": { "position": "left", "verticalAlign": "middle", "color": theme.tokens().text_color },
                    "leaves": { "label": { "position": "right", "verticalAlign": "middle" } },
                    "data": [root]
                }]);
                Ok(opt)
            }
            _ => Err(CoreError::IncompatibleChart {
                chart_id: self.id().to_string(),
                shape: input.data.kind().as_str().to_string(),
            }),
        }
    }
}

fn hierarchy_to_json(node: &HierarchyNode) -> Value {
    let mut obj = json!({ "name": node.name });
    if let Some(v) = node.value {
        obj["value"] = json!(v);
    } else if !node.children.is_empty() {
        let sum: f64 = node.children.iter().map(node_total).sum();
        obj["value"] = json!(sum);
    }
    if !node.children.is_empty() {
        obj["children"] = Value::Array(node.children.iter().map(hierarchy_to_json).collect());
    }
    obj
}

fn node_total(node: &HierarchyNode) -> f64 {
    if node.children.is_empty() {
        node.value.unwrap_or(0.0)
    } else {
        node.children.iter().map(node_total).sum()
    }
}
