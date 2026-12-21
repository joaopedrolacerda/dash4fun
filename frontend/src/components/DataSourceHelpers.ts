export type GcpService = 'gcp-bigquery' | 'gcp-firestore' | 'gcp-cloud-sql' | 'gcp-gcs';

export type HttpMethod = 'GET' | 'POST';

export const POLL_INTERVAL_OPTIONS = [
  { label: 'Manual', value: 0 },
  { label: '10s', value: 10 },
  { label: '30s', value: 30 },
  { label: '1 min', value: 60 },
  { label: '5 min', value: 300 },
  { label: '15 min', value: 900 },
] as const;

export function formatPollInterval(sec?: number): string {
  if (!sec || sec <= 0) return 'Manual';
  if (sec < 60) return `${sec}s`;
  if (sec % 60 === 0) return `${sec / 60}m`;
  return `${sec}s`;
}

export type WidgetSource =
  | { kind: 'text' }
  | { kind: 'route'; routeId: string; token?: string }
  | {
      kind: 'http';
      url: string;
      method?: HttpMethod;
      bodyJson?: string;
      itemsPath?: string;
      labelField: string;
      valueFields: string;
      executionMode?: 'proxy' | 'browser';
      authSecretRef?: string;
      authHeaderName?: string;
      authScheme?: 'Bearer' | 'Basic' | 'Raw';
      /** Campo legado apenas para retrocompatibilidade em navegador (não use chaves de prod aqui). */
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
    }
  | {
      kind: 'mongodb';
      uriEnv: string;
      database: string;
      collection: string;
      mode: 'find' | 'aggregate';
      filterJson?: string;
      pipelineJson?: string;
      sortJson?: string;
      limit?: number;
      labelField: string;
      valueFields: string;
    };

export type MongoWidgetSource = Extract<WidgetSource, { kind: 'mongodb' }>;

function parseMongoFilter(source: MongoWidgetSource): Record<string, unknown> {
  if (!source.filterJson?.trim()) return {};
  try {
    const parsed = JSON.parse(source.filterJson.trim()) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Filtro MongoDB precisa ser um objeto JSON ({ ... }).');
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Filtro MongoDB')) throw err;
    throw new Error('Filtro JSON inválido. Exemplo: { "status": "pago" } ou {}.');
  }
}

export function parseMongoJsonFields(source: MongoWidgetSource): {
  filter?: Record<string, unknown>;
  pipeline?: Record<string, unknown>[];
  sort?: Record<string, unknown>;
} {
  const filter = parseMongoFilter(source);
  if (source.mode === 'aggregate') {
    const rawPipe = source.pipelineJson?.trim() || '[]';
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawPipe);
    } catch {
      throw new Error('Pipeline JSON inválido. Use um array de estágios (ex: [{ "$group": ... }]).');
    }
    if (!Array.isArray(parsed)) {
      throw new Error('O pipeline de aggregation precisa ser um array JSON ([ ... ]).');
    }
    // The card filter runs before the pipeline, as in find mode.
    const stages = parsed as Record<string, unknown>[];
    return { pipeline: Object.keys(filter).length ? [{ $match: filter }, ...stages] : stages };
  }

  let sort: Record<string, unknown> | undefined;
  if (source.sortJson?.trim()) {
    try {
      const parsed = JSON.parse(source.sortJson.trim()) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Sort MongoDB precisa ser um objeto JSON (ex: { "total": -1 }).');
      }
      sort = parsed as Record<string, unknown>;
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('Sort MongoDB')) throw err;
      throw new Error('Sort JSON inválido. Exemplo: { "total": -1 }.');
    }
  }

  return { filter, sort };
}

function exportPipeline(source: MongoWidgetSource) {
  try {
    return JSON.stringify(parseMongoJsonFields(source).pipeline);
  } catch {
    return source.pipelineJson?.trim() || '[]';
  }
}

export const SAMPLE_PUBLIC_HTTP_SOURCE: Extract<WidgetSource, { kind: 'http' }> = {
  kind: 'http',
  url: 'https://dummyjson.com/products?limit=6',
  method: 'GET',
  itemsPath: 'products',
  labelField: 'title',
  valueFields: 'price',
};

export function createDefaultSource(kind: WidgetSource['kind'], firstRouteId?: string): WidgetSource {
  switch (kind) {
    case 'route':
      return { kind: 'route', routeId: firstRouteId || 'vendas-trimestre' };
    case 'http':
      return {
        kind: 'http',
        url: '',
        method: 'GET',
        itemsPath: '',
        labelField: 'name',
        valueFields: 'value',
        executionMode: 'proxy',
        authHeaderName: 'Authorization',
        authScheme: 'Bearer',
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
    case 'mongodb':
      return {
        kind: 'mongodb',
        uriEnv: 'MONGODB_URI',
        database: '',
        collection: '',
        mode: 'find',
        filterJson: '{}',
        pipelineJson:
          '[\n  { "$group": { "_id": "$categoria", "total": { "$sum": "$valor" } } },\n  { "$sort": { "total": -1 } }\n]',
        sortJson: '',
        limit: 50,
        labelField: '_id',
        valueFields: 'total',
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
    case 'mongodb':
      return `MongoDB: ${source.collection || source.database || 'db'}`;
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isObjectArray(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.length > 0 && isPlainObject(value[0]);
}

function findObjectArrayPath(payload: unknown): { path: string; items: Record<string, unknown>[] } | null {
  if (isObjectArray(payload)) {
    return { path: '', items: payload };
  }
  if (!isPlainObject(payload)) return null;

  for (const [key, val] of Object.entries(payload)) {
    if (isObjectArray(val)) {
      return { path: key, items: val };
    }
  }

  for (const [key, val] of Object.entries(payload)) {
    if (!isPlainObject(val)) continue;
    for (const [nestedKey, nestedVal] of Object.entries(val)) {
      if (isObjectArray(nestedVal)) {
        return { path: `${key}.${nestedKey}`, items: nestedVal };
      }
    }
  }

  return null;
}

export interface InspectedJsonFields {
  arrayPath: string;
  itemCount: number;
  stringFields: string[];
  numericFields: string[];
  suggestedLabelField: string;
  suggestedValueFields: string;
}

/**
 * Inspeciona um payload JSON e detecta automaticamente o caminho do array de itens
 * e os campos candidatos para rótulo (string) e valores (numéricos).
 */
export function inspectJsonPayloadFields(payload: unknown, itemsPath?: string): InspectedJsonFields {
  const trimmedPath = itemsPath?.trim() ?? '';
  let resolvedPath = trimmedPath;
  let items: Record<string, unknown>[] | null = null;

  if (trimmedPath) {
    const target = getByPath(payload, trimmedPath);
    if (isObjectArray(target)) {
      items = target;
    } else {
      throw new Error(`Caminho "${trimmedPath}" não retornou um array não vazio de objetos.`);
    }
  } else {
    const found = findObjectArrayPath(payload);
    if (!found) {
      throw new Error(
        'Não foi encontrado um array de objetos na resposta JSON. Informe o caminho em "Caminho do array (itemsPath)".',
      );
    }
    resolvedPath = found.path;
    items = found.items;
  }

  const sample = items[0];
  const stringFields: string[] = [];
  const numericFields: string[] = [];

  const classifyField = (key: string, value: unknown) => {
    if (typeof value === 'number' && Number.isFinite(value)) {
      numericFields.push(key);
    } else if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed !== '' && Number.isFinite(Number(trimmed))) {
        numericFields.push(key);
      } else if (trimmed !== '') {
        stringFields.push(key);
      }
    }
  };

  for (const [key, value] of Object.entries(sample)) {
    if (isPlainObject(value)) {
      for (const [nestedKey, nestedVal] of Object.entries(value)) {
        classifyField(`${key}.${nestedKey}`, nestedVal);
      }
    } else {
      classifyField(key, value);
    }
  }

  const fallbackKey = Object.keys(sample)[0] ?? 'name';
  return {
    arrayPath: resolvedPath,
    itemCount: items.length,
    stringFields,
    numericFields,
    suggestedLabelField: stringFields[0] ?? fallbackKey,
    suggestedValueFields: numericFields[0] ?? 'value',
  };
}

/**
 * Executa requisição HTTP direta (GET/POST) com cache desabilitado para polling.
 */
export async function fetchHttpSourceJson(
  src: Extract<WidgetSource, { kind: 'http' }>,
): Promise<unknown> {
  const url = src.url.trim();
  if (!url) throw new Error('Informe a URL da API HTTP.');

  const method: HttpMethod = src.method === 'POST' ? 'POST' : 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (src.authHeader?.trim()) {
    headers['Authorization'] = src.authHeader.trim();
  }

  const init: RequestInit = {
    method,
    headers,
    cache: 'no-store',
  };

  if (method === 'POST' && src.bodyJson?.trim()) {
    headers['Content-Type'] = 'application/json';
    init.body = src.bodyJson.trim();
  }

  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error(
        'Falha ao conectar na URL (verifique se a API permite CORS no navegador ou cadastre a rota no backend routes.yaml).',
      );
    }
    throw err;
  }

  if (!res.ok) {
    throw new Error(`API HTTP retornou status ${res.status}.`);
  }

  try {
    return (await res.json()) as unknown;
  } catch {
    throw new Error('A resposta da API não é um JSON válido.');
  }
}

/**
 * Busca dados HTTP diretamente e converte em DSL determinística para o motor Rust.
 */
export async function fetchHttpSourceAsDsl(
  src: Extract<WidgetSource, { kind: 'http' }>,
  title?: string,
): Promise<string> {
  const payload = await fetchHttpSourceJson(src);
  return mapJsonPayloadToDsl(payload, src.itemsPath, src.labelField, src.valueFields, title);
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
    const lblRaw = getByPath(obj, labelField) ?? `Item ${idx + 1}`;
    const lbl = String(lblRaw).replace(/[:\n\r]/g, ' ').trim();
    const vals = fields.map((f) => {
      const v = getByPath(obj, f);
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
    case 'http': {
      const valueList = source.valueFields
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => `"${s}"`)
        .join(', ');
      return `- id: "${id}"
  path: "/charts/${id}"
  method: "GET"
  source:
    type: "http"
    url: "${source.url || 'https://api.exemplo.com/dados'}"
    method: "${source.method || 'GET'}"
    auth_secret_ref: "${source.authSecretRef || 'env://API_TOKEN'}"
    auth_header_name: "${source.authHeaderName || 'Authorization'}"
    auth_scheme: "${source.authScheme || 'Bearer'}"${source.itemsPath ? `\n    items_path: "${source.itemsPath}"` : ''}
    label_field: "${source.labelField}"
    value_fields: [${valueList || '"value"'}]
  chart:
    default_type: "${chart}"
    cache_ttl_seconds: 60`;
    }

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

    case 'mongodb': {
      const valueList = source.valueFields
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => `"${s}"`)
        .join(', ');
      const queryBlock =
        source.mode === 'aggregate'
          ? `pipeline: ${source.filterJson?.trim() && source.filterJson.trim() !== '{}'
            ? exportPipeline(source)
            : source.pipelineJson?.trim() || '[]'}`
          : `filter: ${source.filterJson?.trim() || '{}'}${source.sortJson?.trim() ? `\n    sort: ${source.sortJson.trim()}` : ''}`;
      return `- id: "${id}"
  path: "/charts/${id}"
  method: "GET"
  source:
    type: "mongodb"
    uri_env: "${source.uriEnv || 'MONGODB_URI'}"
    database: "${source.database || 'meu_banco'}"
    collection: "${source.collection || 'minha_collection'}"
    mode: "${source.mode}"
    ${queryBlock}
    limit: ${source.limit ?? 50}
    label_field: "${source.labelField || '_id'}"
    value_fields: [${valueList || '"total"'}]
  chart:
    default_type: "${chart}"
    cache_ttl_seconds: 60`;
    }

    case 'route':
      return `# Já configurado em routes.yaml com id: "${source.routeId}"`;
    default:
      return `- id: "${id}"\n  path: "/charts/${id}"\n  method: "POST"\n  source:\n    type: "text"`;
  }
}

/** Build a read-only preview. The caller commits the pipeline only on field selection. */
export function expandMongoLists(source: MongoWidgetSource, paths: string[]): MongoWidgetSource {
  if (!paths.length) return source;
  const { filter, sort, pipeline } = parseMongoJsonFields(source);
  const stages = [...(pipeline ?? [])];
  if (filter && Object.keys(filter).length) stages.push({ $match: filter });
  if (sort && Object.keys(sort).length) stages.push({ $sort: sort });
  const limit = Math.min(500, Math.max(1, Math.trunc(source.limit || (pipeline ? 200 : 50))));
  if (!stages.some((stage) => stage?.$limit != null)) stages.push({ $limit: limit });
  for (const path of paths) {
    if (path.split('.').some((part) => !part || part.startsWith('$'))) {
      throw new Error('Caminho de lista inválido.');
    }
    stages.push({ $unwind: '$' + path });
  }
  // An existing $limit before $unwind does not bound the number of output rows.
  stages.push({ $limit: limit });
  return { ...source, mode: 'aggregate', filterJson: undefined, pipelineJson: JSON.stringify(stages, null, 2) };
}
