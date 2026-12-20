export type GcpService = 'gcp-bigquery' | 'gcp-firestore' | 'gcp-cloud-sql' | 'gcp-gcs';

export type WidgetSource =
  | { kind: 'text' }
  | { kind: 'route'; routeId: string; token?: string }
  | {
      kind: 'http';
      url: string;
      itemsPath?: string;
      labelField: string;
      valueFields: string;
      authHeader?: string;
    }
  | {
      kind: 'gcp';
      service: GcpService;
      connection: string;
      queryOrPath: string;
      labelField: string;
      valueFields: string;
    }
  | {
      kind: 'mcp';
      server: string;
      tool: string;
      argsJson: string;
      mode: 'text-parser' | 'json-mapping';
    };

export function createDefaultSource(kind: WidgetSource['kind'], firstRouteId?: string): WidgetSource {
  switch (kind) {
    case 'route':
      return { kind: 'route', routeId: firstRouteId || 'vendas-trimestre' };
    case 'http':
      return {
        kind: 'http',
        url: '',
        itemsPath: '',
        labelField: 'name',
        valueFields: 'value',
      };
    case 'gcp':
      return {
        kind: 'gcp',
        service: 'gcp-bigquery',
        connection: 'bq-prod',
        queryOrPath: 'SELECT regiao, SUM(valor) AS total FROM `projeto.dataset.vendas` WHERE tenant_id = @tenant_id GROUP BY 1',
        labelField: 'regiao',
        valueFields: 'total',
      };
    case 'mcp':
      return {
        kind: 'mcp',
        server: 'analytics-mcp',
        tool: 'get_monthly_summary',
        argsJson: '{"team": "vendas"}',
        mode: 'text-parser',
      };
    default:
      return { kind: 'text' };
  }
}

export function getSourceBadgeLabel(source?: WidgetSource): string {
  if (!source || source.kind === 'text') return 'Texto';
  switch (source.kind) {
    case 'route':
      return `Rota: ${source.routeId}`;
    case 'http':
      return 'HTTP API';
    case 'gcp':
      switch (source.service) {
        case 'gcp-bigquery':
          return 'GCP BigQuery';
        case 'gcp-firestore':
          return 'GCP Firestore';
        case 'gcp-cloud-sql':
          return 'GCP Cloud SQL';
        case 'gcp-gcs':
          return 'GCP Storage';
      }
    case 'mcp':
      return `MCP: ${source.server || 'server'}`;
  }
}

function getByPath(root: unknown, path?: string): unknown {
  if (!path || !path.trim()) return root;
  const parts = path.split('.').map((p) => p.trim()).filter(Boolean);
  let cur: unknown = root;
  for (const part of parts) {
    if (cur && typeof cur === 'object' && part in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

/**
 * Converte um payload JSON retornado de API REST em DSL multi-série determinística
 * pronta para o motor Rust `POST /api/parse`.
 */
export function mapJsonPayloadToDsl(
  payload: unknown,
  itemsPath: string | undefined,
  labelField: string,
  valueFields: string,
  title?: string,
): string {
  const target = getByPath(payload, itemsPath);
  if (!Array.isArray(target) || target.length === 0) {
    throw new Error(
      itemsPath
        ? `Caminho "${itemsPath}" não retornou um array não vazio.`
        : 'A resposta JSON precisa ser um array não vazio (ou informe o caminho em itemsPath).',
    );
  }

  const fields = valueFields
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (fields.length === 0) {
    throw new Error('Informe pelo menos um campo de valor (ex: total).');
  }

  const lines: string[] = [];
  if (title && title.trim()) {
    lines.push(`@title ${title.trim()}`);
  }
  if (fields.length > 1) {
    lines.push(`series: ${fields.join(', ')}`);
  }

  const sep = fields.length > 1 ? ' | ' : ', ';
  target.forEach((rawItem, idx) => {
    const obj = (rawItem && typeof rawItem === 'object' ? rawItem : {}) as Record<string, unknown>;
    const lblRaw = obj[labelField] ?? `Item ${idx + 1}`;
    const lbl = String(lblRaw).replace(/[:\n\r]/g, ' ').trim();
    const vals = fields.map((f) => {
      const v = obj[f];
      const num = typeof v === 'number' ? v : Number(v);
      return Number.isFinite(num) ? String(num) : '0';
    });
    lines.push(`${lbl}: ${vals.join(sep)}`);
  });

  return lines.join('\n');
}

/**
 * Gera um snippet declarativo seguro para `backend/config/routes.yaml`
 * (sem segredos hardcoded — usa placeholders `{{env....}}`).
 */
export function buildRouteYamlSnippet(
  source: WidgetSource,
  widgetId: string,
  chartType?: string,
): string {
  const id = widgetId.replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase();
  const chart = chartType || 'auto';

  switch (source.kind) {
    case 'http':
      return `- id: "${id}"
  path: "/charts/${id}"
  method: "GET"
  source:
    type: "http"
    url: "${source.url || 'https://api.exemplo.com/dados'}"
    headers:
      Authorization: "Bearer {{env.API_TOKEN}}"
    mapping:
      shape: "series"${source.itemsPath ? `\n      items_path: "${source.itemsPath}"` : ''}
      label: "${source.labelField}"
      value: "${source.valueFields}"
  chart:
    default_type: "${chart}"
    cache_ttl_seconds: 60`;

    case 'gcp':
      return `- id: "${id}"
  path: "/charts/${id}"
  method: "GET"
  source:
    type: "${source.service}"
    connection: "${source.connection || 'gcp-prod'}"
    query: |
      ${source.queryOrPath.split('\n').join('\n      ')}
    # Use sempre bind parameters (@param) — nunca concatenação de strings.
    mapping:
      shape: "series"
      label: "${source.labelField}"
      value: "${source.valueFields}"
  chart:
    default_type: "${chart}"
    cache_ttl_seconds: 300
  auth:
    mode: "embed-jwt"
    required_locked_params: ["tenant_id"]`;

    case 'mcp':
      return `- id: "${id}"
  path: "/charts/${id}"
  method: "GET"
  source:
    type: "mcp"
    server: "${source.server || 'analytics-mcp'}"
    tool: "${source.tool || 'get_metrics'}"
    mode: "${source.mode}"
    args: ${source.argsJson || '{}'}
  chart:
    default_type: "${chart}"
    cache_ttl_seconds: 60`;

    case 'route':
      return `# Já configurado em routes.yaml com id: "${source.routeId}"`;
    default:
      return `- id: "${id}"\n  path: "/charts/${id}"\n  method: "POST"\n  source:\n    type: "text"`;
  }
}
