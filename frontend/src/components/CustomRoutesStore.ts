import type { RouteSummary } from '../api/types';
import type { WidgetSource } from './DataSourceHelpers';

export interface CustomRouteRecord {
  id: string;
  label: string;
  description?: string;
  source: WidgetSource;
  defaultChart: string;
  theme: string;
  authMode: 'public' | 'embed-jwt' | 'api-key';
}

export interface SelectableRoute {
  id: string;
  label: string;
  path: string;
  method: string;
  description?: string;
  sourceType: string;
  defaultChart: string;
  theme: string;
  format: string;
  authMode: string;
  origin: 'backend' | 'custom';
  customSource?: WidgetSource;
  allowedTypes?: string[];
}

const STORAGE_KEY = 't2c_custom_routes_v1';

export function loadCustomRoutes(): CustomRouteRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CustomRouteRecord[];
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (r) => r && typeof r.id === 'string' && typeof r.label === 'string' && r.source,
      );
    }
  } catch {
    // ignore corrupt storage
  }
  return [];
}

export function saveCustomRoutes(routes: CustomRouteRecord[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(routes));
  } catch {
    // ignore quota errors
  }
}

export function mergeRoutes(
  backendRoutes: RouteSummary[],
  customRoutes: CustomRouteRecord[],
): SelectableRoute[] {
  const fromBackend: SelectableRoute[] = backendRoutes.map((r) => ({
    id: r.id,
    label: r.id,
    path: r.path,
    method: r.method,
    description: r.description,
    sourceType: r.source_type,
    defaultChart: r.default_chart,
    allowedTypes: r.allowed_types,
    theme: r.theme,
    format: r.format,
    authMode: r.auth_mode,
    origin: 'backend',
  }));

  const fromCustom: SelectableRoute[] = customRoutes.map((r) => ({
    id: r.id,
    label: r.label,
    path: `/charts/${r.id}`,
    method: r.source.kind === 'text' ? 'POST' : 'GET',
    description: r.description,
    sourceType:
      r.source.kind === 'gcp'
        ? r.source.service
        : r.source.kind === 'route'
          ? 'route'
          : r.source.kind,
    defaultChart: r.defaultChart,
    theme: r.theme,
    format: 'json',
    authMode: r.authMode,
    origin: 'custom',
    customSource: r.source,
  }));

  return [...fromBackend, ...fromCustom];
}
