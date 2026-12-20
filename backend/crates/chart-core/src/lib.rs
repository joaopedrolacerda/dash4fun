pub mod engine;
pub mod error;
pub mod inference;
pub mod lexer;
pub mod parsers;
pub mod shapes;
pub mod spec;
pub mod style;
pub mod traits;
pub mod transform;

pub use engine::{ChartEngine, DEFAULT_MAX_POINTS};
pub use error::CoreError;
pub use lexer::{detect_axis_kind, parse_localized_number, prepare_context, ParseContext, ParsedNumber};
pub use parsers::ParsedInput;
pub use shapes::{
    AxisKind, BoxplotPoint, CanonicalData, CoordPoint, DataSeries, DataShapeKind, FlowData,
    FlowLink, FlowNode, HierarchyData, HierarchyNode, MatrixData, MatrixKind, MetricData,
    MetricItem, OhlcPoint, SeriesData,
};
pub use spec::{
    ChartBuildInput, ChartMetadata, ChartRecommendation, ChartSpec, GenerateOptions,
    NumberFormatConfig, ParseDiagnostics, ReferenceLineConfig, SortOrder, StyleOverride,
    ThemeTokens, TokenKind, TokenSpan,
};
pub use traits::{
    AuthContext, AuthPermissions, AuthPlugin, AuthRequest, ChartPlugin, DataSourcePlugin,
    ImageRendererPlugin, ParserPlugin, SourcePayload, SourceRequest, ThemePlugin,
};
pub use transform::{
    apply_transform_steps, AggOp, CompareOp, FillStrategy, LabelMatchOp, SeriesMathOp,
    TransformStep,
};
