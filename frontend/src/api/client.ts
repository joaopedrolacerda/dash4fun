import type {
  ChartSpec,
  DashboardParseResponse,
  HealthResponse,
  MintTokenRequest,
  MintTokenResponse,
  ParseRequestPayload,
  RoutesListResponse,
  TypesCatalogResponse,
} from './types';

const envBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';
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

export async function parseTextToChart(payload: ParseRequestPayload): Promise<ChartSpec> {
  const res = await fetch(`${API_BASE}/api/parse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as ChartSpec;
}

export async function parseDashboardText(
  text: string,
  theme?: string,
  max_points?: number,
): Promise<DashboardParseResponse> {
  const res = await fetch(`${API_BASE}/api/parse-dashboard`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, theme, max_points }),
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
