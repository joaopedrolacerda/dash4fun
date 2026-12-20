use serde::{Deserialize, Serialize};

/// Classificação semântica do eixo X para orientar a inferência de gráficos.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AxisKind {
    Category,
    Temporal,
    Numeric,
}

/// Discriminador de alto nível dos 5 Data Shapes canônicos.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DataShapeKind {
    Series,
    Matrix,
    Flow,
    Hierarchy,
    Metric,
}

impl DataShapeKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            DataShapeKind::Series => "series",
            DataShapeKind::Matrix => "matrix",
            DataShapeKind::Flow => "flow",
            DataShapeKind::Hierarchy => "hierarchy",
            DataShapeKind::Metric => "metric",
        }
    }
}

/// Subtipo específico de `MatrixData`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MatrixKind {
    Points,
    Grid,
    Calendar,
    Ohlc,
    Boxplot,
}

/// Os 5 formatos canônicos de dados que alimentam todos os gráficos.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "shape", rename_all = "snake_case")]
pub enum CanonicalData {
    Series(SeriesData),
    Matrix(MatrixData),
    Flow(FlowData),
    Hierarchy(HierarchyData),
    Metric(MetricData),
}

impl CanonicalData {
    pub fn kind(&self) -> DataShapeKind {
        match self {
            CanonicalData::Series(_) => DataShapeKind::Series,
            CanonicalData::Matrix(_) => DataShapeKind::Matrix,
            CanonicalData::Flow(_) => DataShapeKind::Flow,
            CanonicalData::Hierarchy(_) => DataShapeKind::Hierarchy,
            CanonicalData::Metric(_) => DataShapeKind::Metric,
        }
    }

    pub fn matrix_kind(&self) -> Option<MatrixKind> {
        match self {
            CanonicalData::Matrix(m) => Some(m.kind()),
            _ => None,
        }
    }

    pub fn point_count(&self) -> usize {
        match self {
            CanonicalData::Series(s) => s.series.iter().map(|ds| ds.values.len()).sum(),
            CanonicalData::Matrix(MatrixData::Points { points, .. }) => points.len(),
            CanonicalData::Matrix(MatrixData::Grid { cells, .. }) => cells.len(),
            CanonicalData::Matrix(MatrixData::Calendar { entries, .. }) => entries.len(),
            CanonicalData::Matrix(MatrixData::Ohlc { entries }) => entries.len(),
            CanonicalData::Matrix(MatrixData::Boxplot { entries }) => entries.len(),
            CanonicalData::Flow(f) => f.links.len(),
            CanonicalData::Hierarchy(h) => h.roots.iter().map(count_hierarchy_nodes).sum(),
            CanonicalData::Metric(m) => m.items.len(),
        }
    }

    pub fn unit(&self) -> Option<&str> {
        match self {
            CanonicalData::Series(s) => s.unit.as_deref(),
            CanonicalData::Flow(f) => f.unit.as_deref(),
            CanonicalData::Hierarchy(h) => h.unit.as_deref(),
            CanonicalData::Metric(m) => m.items.first().and_then(|i| i.unit.as_deref()),
            CanonicalData::Matrix(_) => None,
        }
    }
}

fn count_hierarchy_nodes(node: &HierarchyNode) -> usize {
    1 + node.children.iter().map(count_hierarchy_nodes).sum::<usize>()
}

// ---------------------------------------------------------------------------
// 1. SeriesData
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeriesData {
    pub labels: Vec<String>,
    pub series: Vec<DataSeries>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
    pub x_axis_kind: AxisKind,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DataSeries {
    pub name: String,
    pub values: Vec<Option<f64>>,
}

// ---------------------------------------------------------------------------
// 2. MatrixData
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "matrix_kind", rename_all = "snake_case")]
pub enum MatrixData {
    Points {
        points: Vec<CoordPoint>,
        #[serde(skip_serializing_if = "Option::is_none")]
        x_label: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        y_label: Option<String>,
    },
    Grid {
        x_labels: Vec<String>,
        y_labels: Vec<String>,
        /// Tuplas (x_idx, y_idx, value)
        cells: Vec<(usize, usize, f64)>,
    },
    Calendar {
        #[serde(skip_serializing_if = "Option::is_none")]
        year: Option<i32>,
        /// Pares ("YYYY-MM-DD", value)
        entries: Vec<(String, f64)>,
    },
    Ohlc {
        entries: Vec<OhlcPoint>,
    },
    Boxplot {
        entries: Vec<BoxplotPoint>,
    },
}

impl MatrixData {
    pub fn kind(&self) -> MatrixKind {
        match self {
            MatrixData::Points { .. } => MatrixKind::Points,
            MatrixData::Grid { .. } => MatrixKind::Grid,
            MatrixData::Calendar { .. } => MatrixKind::Calendar,
            MatrixData::Ohlc { .. } => MatrixKind::Ohlc,
            MatrixData::Boxplot { .. } => MatrixKind::Boxplot,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoordPoint {
    pub x: f64,
    pub y: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OhlcPoint {
    pub label: String,
    pub open: f64,
    pub close: f64,
    pub low: f64,
    pub high: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BoxplotPoint {
    pub label: String,
    pub min: f64,
    pub q1: f64,
    pub median: f64,
    pub q3: f64,
    pub max: f64,
}

// ---------------------------------------------------------------------------
// 3. FlowData
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FlowData {
    pub nodes: Vec<FlowNode>,
    pub links: Vec<FlowLink>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FlowNode {
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FlowLink {
    pub source: String,
    pub target: String,
    pub value: f64,
}

// ---------------------------------------------------------------------------
// 4. HierarchyData
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HierarchyData {
    pub roots: Vec<HierarchyNode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HierarchyNode {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<f64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub children: Vec<HierarchyNode>,
}

// ---------------------------------------------------------------------------
// 5. MetricData
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MetricData {
    pub items: Vec<MetricItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MetricItem {
    pub label: String,
    pub value: f64,
    pub min: f64,
    pub max: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
}
