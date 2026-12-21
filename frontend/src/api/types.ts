export type DataShapeKind = 'series' | 'matrix' | 'flow' | 'hierarchy' | 'metric';
export type MatrixKind = 'points' | 'grid' | 'calendar' | 'ohlc' | 'boxplot';
export type AxisKind = 'category' | 'temporal' | 'numeric';

export interface DataSeries {
  name: string;
  values: (number | null)[];
}

export interface SeriesData {
  shape: 'series';
  labels: string[];
  series: DataSeries[];
  unit?: string;
  x_axis_kind: AxisKind;
}

export interface CoordPoint {
  x: number;
  y: number;
  size?: number;
  label?: string;
  group?: string;
}

export interface OhlcPoint {
  label: string;
  open: number;
  close: number;
  low: number;
  high: number;
}

export interface BoxplotPoint {
  label: string;
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
}

export type MatrixData =
  | {
      shape: 'matrix';
      matrix_kind: 'points';
      points: CoordPoint[];
      x_label?: string;
      y_label?: string;
    }
  | {
      shape: 'matrix';
      matrix_kind: 'grid';
      x_labels: string[];
      y_labels: string[];
      cells: [number, number, number][];
    }
  | {
      shape: 'matrix';
      matrix_kind: 'calendar';
      year?: number;
      entries: [string, number][];
    }
  | {
      shape: 'matrix';
      matrix_kind: 'ohlc';
      entries: OhlcPoint[];
    }
  | {
      shape: 'matrix';
      matrix_kind: 'boxplot';
      entries: BoxplotPoint[];
    };

export interface FlowData {
  shape: 'flow';
  nodes: { name: string }[];
  links: { source: string; target: string; value: number }[];
  unit?: string;
}

export interface HierarchyNode {
  name: string;
  value?: number;
  children?: HierarchyNode[];
}

export interface HierarchyData {
  shape: 'hierarchy';
  roots: HierarchyNode[];
  unit?: string;
}

export interface MetricItem {
  label: string;
  value: number;
  min: number;
  max: number;
  target?: number;
  unit?: string;
}

export interface MetricData {
  shape: 'metric';
  items: MetricItem[];
}

export type CanonicalData =
  | SeriesData
  | MatrixData
  | FlowData
  | HierarchyData
  | MetricData;

export interface ChartMetadata {
  id: string;
  name: string;
  family: string;
  description: string;
  supported_shapes: DataShapeKind[];
  supported_matrix_kinds?: MatrixKind[];
  keywords: string[];
}

export interface ChartRecommendation {
  chart_id: string;
  name: string;
  score: number;
  reason: string;
}

export interface ParseDiagnostics {
  parser_id: string;
  detected_shape: DataShapeKind;
  detected_matrix_kind?: MatrixKind;
  original_points: number;
  rendered_points: number;
  downsampled: boolean;
  warnings: string[];
}

export interface ThemeTokens {
  background: string;
  text_color: string;
  muted_text_color: string;
  grid_line_color: string;
  axis_line_color: string;
  tooltip_background: string;
  tooltip_border: string;
  palette: string[];
  font_family: string;
  gauge_pointer?: 'needle' | 'triangle' | 'none';
}

export type NumberFormatMode =
  | 'auto'
  | 'brl'
  | 'usd'
  | 'eur'
  | 'percent'
  | 'compact'
  | 'decimal';

export interface NumberFormatConfig {
  mode: NumberFormatMode;
  decimals?: number;
  locale?: string;
  prefix?: string;
  suffix?: string;
}

export interface ReferenceLineConfig {
  value: number;
  label?: string;
  color?: string;
}

export interface StyleOverride {
  background?: string;
  text_color?: string;
  muted_text_color?: string;
  grid_line_color?: string;
  axis_line_color?: string;
  palette?: string[];
  font_family?: string;
  gauge_pointer?: 'needle' | 'triangle' | 'none';

  // Tipografia & Título
  subtitle?: string;
  title_align?: 'left' | 'center' | 'right';
  title_size?: number;
  font_size?: number;

  // Rótulos & Legenda
  show_data_labels?: boolean;
  data_label_position?: 'top' | 'inside' | 'outside' | 'right' | 'left' | 'bottom';
  legend_position?: 'top' | 'bottom' | 'left' | 'right' | 'none';

  // Formatação numérica
  number_format?: NumberFormatConfig;

  // Geometria & Efeitos
  bar_radius?: number;
  bar_width?: number;
  gradient?: boolean;
  line_width?: number;
  line_style?: 'solid' | 'dashed' | 'dotted';
  smooth?: boolean;
  show_symbols?: boolean;
  area_opacity?: number;
  donut_inner_radius?: number;
  pie_pad_angle?: number;
  pie_border_radius?: number;
  shadow?: boolean;
  grid_style?: 'solid' | 'dashed' | 'dotted' | 'none';
  animation?: boolean;

  // Marcações & Destaque
  reference_line?: ReferenceLineConfig;
  mark_avg?: boolean;
  mark_minmax?: boolean;
  highlight_items?: Record<string, string>;
  mute_others?: boolean;
}

export interface ChartSpec {
  chart_type: string;
  chart_name: string;
  theme: string;
  title?: string;
  data: CanonicalData;
  option: Record<string, unknown>;
  recommendations: ChartRecommendation[];
  compatible_charts: string[];
  resolved_theme?: ThemeTokens;
  applied_style?: StyleOverride;
  diagnostics: ParseDiagnostics;
}

export interface ThemeSummary {
  id: string;
  name: string;
}

export interface TypesCatalogResponse {
  count: number;
  charts: ChartMetadata[];
  themes: ThemeSummary[];
  parsers: string[];
}

export interface RouteSummary {
  id: string;
  path: string;
  method: string;
  description?: string;
  source_type: string;
  default_chart: string;
  theme: string;
  format: string;
  auth_mode: string;
  allowed_types: string[];
}

export interface RoutesListResponse {
  count: number;
  routes: RouteSummary[];
}

export interface HealthResponse {
  status: string;
  service: string;
  routes_loaded: number;
  charts_registered: number;
}

export type AggOp = 'sum' | 'count' | 'avg' | 'median' | 'min' | 'max' | 'first' | 'last';
export type CompareOp = 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'neq';
export type LabelMatchOp = 'contains' | 'starts_with' | 'equals' | 'not_equals';
export type FillStrategy = 'zero' | 'avg' | 'prev';
export type SeriesMathOp = 'add' | 'sub' | 'mul' | 'div' | 'pct_of';

export type TransformStep =
  | { op: 'group_by'; agg: AggOp }
  | { op: 'filter_value'; cmp: CompareOp; value: number }
  | { op: 'filter_label'; mode: LabelMatchOp; pattern: string }
  | { op: 'drop_nulls' }
  | { op: 'fill_nulls'; strategy: FillStrategy }
  | { op: 'normalize_pct' }
  | { op: 'cumulative_sum' }
  | { op: 'moving_average'; window: number }
  | { op: 'pct_change' }
  | { op: 'diff' }
  | { op: 'scale'; factor: number }
  | { op: 'round'; decimals: number }
  | { op: 'derive_series'; name: string; left: string; right: string; math: SeriesMathOp }
  | { op: 'sort'; order: 'asc' | 'desc' }
  | { op: 'top_n'; limit: number };

export interface ParseRequestPayload {
  text: string;
  chart_type?: string;
  auto_compatible?: boolean;
  theme?: string;
  title?: string;
  unit?: string;
  max_points?: number;
  top_n?: number;
  sort_order?: 'asc' | 'desc';
  style?: StyleOverride;
  transforms?: TransformStep[];
}

export interface DashboardParseResponse {
  count: number;
  widgets: ChartSpec[];
}

export interface MintTokenRequest {
  sub?: string;
  route: string;
  locked_params: Record<string, string>;
  allowed_origins: string[];
  permissions?: {
    export_png: boolean;
    switch_chart: boolean;
    edit_text: boolean;
  };
  ttl_seconds?: number;
}

export interface MintTokenResponse {
  token: string;
  token_type: string;
  expires_in: number;
  exp: number;
}

export type MongoQueryMode = 'find' | 'aggregate';

export interface MongoStatusResponse {
  env_vars: string[];
  allow_direct_uri: boolean;
}

export interface MongoCollectionsRequest {
  uri_env?: string;
  uri?: string;
  database?: string;
}

export interface MongoCollectionsResponse {
  databases: string[];
  collections: string[];
}

export interface MongoInspectRequest {
  uri_env?: string;
  uri?: string;
  database: string;
  collection: string;
  mode: MongoQueryMode;
  filter?: Record<string, unknown>;
  pipeline?: Record<string, unknown>[];
  sort?: Record<string, unknown>;
  limit?: number;
}

export interface MongoField {
  path: string;
  kind: 'number' | 'text' | 'boolean' | 'array' | 'mixed';
  present: number;
  example: string;
  /** Distinct text values seen in the sample (older APIs omit it). */
  values?: string[];
}

export interface MongoValuesRequest {
  uri_env?: string;
  uri?: string;
  database: string;
  collection: string;
  fields: string[];
}

export interface MongoFieldValues {
  field: string;
  values: string[];
  /** index: every value, read from an index. sample: random documents across the collection. */
  source: 'index' | 'sample';
  complete: boolean;
}

export interface MongoValuesResponse {
  fields: MongoFieldValues[];
  sampled: number;
}

export interface MongoInspectResponse {
  fields: MongoField[];
  item_count: number;
  string_fields: string[];
  numeric_fields: string[];
  suggested_label_field: string;
  suggested_value_fields: string[];
  sample: Record<string, unknown>[];
}

export interface MongoQueryRequest {
  uri_env?: string;
  uri?: string;
  database: string;
  collection: string;
  mode: MongoQueryMode;
  filter?: Record<string, unknown>;
  pipeline?: Record<string, unknown>[];
  sort?: Record<string, unknown>;
  limit?: number;
  label_field: string;
  value_fields: string[];
  chart_type?: string;
  auto_compatible?: boolean;
  theme?: string;
  title?: string;
  unit?: string;
  style?: StyleOverride;
  transforms?: TransformStep[];
}

export interface SecretProviderInfo {
  id: string;
  configured: boolean;
  hint: string;
}

export interface SecretResolverStatusResponse {
  default_provider: string;
  cache_ttl_seconds: number;
  providers: SecretProviderInfo[];
  available_refs: string[];
}

export type HttpAuthScheme = 'Bearer' | 'Basic' | 'Raw';

export interface HttpProxyInspectRequest {
  url: string;
  method: string;
  body?: Record<string, unknown>;
  items_path?: string;
  auth_secret_ref?: string;
  auth_header_name?: string;
  auth_scheme?: HttpAuthScheme;
}

export interface HttpProxyInspectResponse {
  array_path: string;
  item_count: number;
  string_fields: string[];
  numeric_fields: string[];
  suggested_label_field: string;
  suggested_value_fields: string[];
}

export interface HttpProxyQueryRequest {
  url: string;
  method: string;
  body?: Record<string, unknown>;
  items_path?: string;
  label_field: string;
  value_fields: string[];
  auth_secret_ref?: string;
  auth_header_name?: string;
  auth_scheme?: HttpAuthScheme;
  chart_type?: string;
  auto_compatible?: boolean;
  theme?: string;
  title?: string;
  unit?: string;
  style?: StyleOverride;
  transforms?: TransformStep[];
}
