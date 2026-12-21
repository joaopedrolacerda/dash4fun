import type {
  ChartSpec,
  DashboardParseResponse,
  HealthResponse,
  HttpProxyInspectRequest,
  HttpProxyInspectResponse,
  HttpProxyQueryRequest,
  MintTokenRequest,
  MintTokenResponse,
  MongoCollectionsRequest,
  MongoCollectionsResponse,
  MongoInspectRequest,
  MongoInspectResponse,
  MongoQueryRequest,
  MongoStatusResponse,
  ParseRequestPayload,
  RoutesListResponse,
  SecretResolverStatusResponse,
  TypesCatalogResponse,
  MongoValuesRequest,
  MongoValuesResponse,
} from './types';

const envBase = (import.meta.env?.VITE_API_BASE_URL as string | undefined) ?? '';
export const API_BASE = envBase.replace(/\/$/, '');

async function parseErrorMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    if (data.error) return data.error;
  } catch {
    // ignore JSON parse failure
  }
  return `Erro HTTP ${res.status}`;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(`${API_BASE}/health`);
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as HealthResponse;
}

export async function fetchTypesCatalog(): Promise<TypesCatalogResponse> {
  const res = await fetch(`${API_BASE}/api/types`);
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as TypesCatalogResponse;
}

export async function fetchRoutes(): Promise<RoutesListResponse> {
  const res = await fetch(`${API_BASE}/api/routes`);
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as RoutesListResponse;
}

export async function parseTextToChart(payload: ParseRequestPayload, signal?: AbortSignal): Promise<ChartSpec> {
  const res = await fetch(`${API_BASE}/api/parse`, {
    signal,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as ChartSpec;
}

export async function previewSeries(spec: ChartSpec, chartType: string): Promise<ChartSpec> {
  const res = await fetch(`${API_BASE}/api/preview-series`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      data: spec.data,
      chart_type: chartType,
      title: spec.title,
      theme: spec.theme,
      style: spec.applied_style,
    }),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return res.json();
}

export async function parseDashboardText(
  text: string,
  theme?: string,
  max_points?: number,
): Promise<DashboardParseResponse> {
  const res = await fetch(`${API_BASE}/api/parse-dashboard`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, theme, max_points, auto_compatible: true }),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as DashboardParseResponse;
}

export async function downloadRenderedChart(
  payload: ParseRequestPayload,
  format: 'svg' | 'png',
  width = 960,
  height = 540,
): Promise<Blob> {
  const params = new URLSearchParams({
    format,
    width: String(width),
    height: String(height),
  });
  const res = await fetch(`${API_BASE}/api/render?${params.toString()}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return await res.blob();
}

export async function fetchRouteSpec(
  routeId: string,
  params: Record<string, string> = {},
  token?: string | null,
): Promise<ChartSpec> {
  const qs = new URLSearchParams({ format: 'json', ...params });
  const headers: Record<string, string> = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}/api/routes/${encodeURIComponent(routeId)}?${qs.toString()}`, {
    method: 'GET',
    headers,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (!res.ok) {
    const msg = await parseErrorMessage(res);
    const err = new Error(msg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return (await res.json()) as ChartSpec;
}

export async function mintEmbedToken(
  adminApiKey: string,
  req: MintTokenRequest,
): Promise<MintTokenResponse> {
  const res = await fetch(`${API_BASE}/api/embed/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': adminApiKey,
    },
    body: JSON.stringify(req),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as MintTokenResponse;
}

export async function fetchMongoStatus(): Promise<MongoStatusResponse> {
  const res = await fetch(`${API_BASE}/api/sources/mongodb/status`, {
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as MongoStatusResponse;
}

export async function fetchMongoCollections(
  req: MongoCollectionsRequest,
  signal?: AbortSignal,
): Promise<MongoCollectionsResponse> {
  const res = await fetch(`${API_BASE}/api/sources/mongodb/collections`, {
    signal,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as MongoCollectionsResponse;
}

/** Filter values: all of them for indexed fields, a random sample of the collection otherwise. */
export async function fetchMongoValues(req: MongoValuesRequest, signal?: AbortSignal): Promise<MongoValuesResponse> {
  const res = await fetch(`${API_BASE}/api/sources/mongodb/values`, {
    signal,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as MongoValuesResponse;
}

export async function inspectMongoSource(
  req: MongoInspectRequest,
  signal?: AbortSignal,
): Promise<MongoInspectResponse> {
  const res = await fetch(`${API_BASE}/api/sources/mongodb/inspect`, {
    signal,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as MongoInspectResponse;
}

export async function queryMongoToChart(req: MongoQueryRequest, signal?: AbortSignal): Promise<ChartSpec> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  signal?.addEventListener('abort', cancel, { once: true });
  const timer = globalThis.setTimeout(cancel, 45_000);
  try {
    const res = await fetch(`${API_BASE}/api/sources/mongodb/query`, {
      signal: controller.signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(await parseErrorMessage(res));
    return (await res.json()) as ChartSpec;
  } catch (err) {
    if (controller.signal.aborted && !signal?.aborted) {
      throw new Error('O MongoDB não respondeu em 45 s. Verifique a conexão ou aplique um filtro.');
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

export async function fetchSecretsStatus(): Promise<SecretResolverStatusResponse> {
  const res = await fetch(`${API_BASE}/api/secrets/status`, {
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as SecretResolverStatusResponse;
}

export async function inspectHttpSourceProxy(
  req: HttpProxyInspectRequest,
): Promise<HttpProxyInspectResponse> {
  const res = await fetch(`${API_BASE}/api/sources/http/inspect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as HttpProxyInspectResponse;
}

export async function queryHttpProxyToChart(
  req: HttpProxyQueryRequest,
): Promise<ChartSpec> {
  const res = await fetch(`${API_BASE}/api/sources/http/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as ChartSpec;
}
