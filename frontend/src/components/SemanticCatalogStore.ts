import type { SelectableRoute } from './CustomRoutesStore';
import type { DashboardRecord } from './DashboardsStore';
import type { WidgetSource } from './DataSourceHelpers';

export interface SemanticField {
  name: string;
  kind: 'dimension' | 'metric' | 'array';
  aliases?: string[];
}

export interface SemanticSourceEntry {
  id: string;
  label: string;
  source: WidgetSource;
  fields: SemanticField[];
  defaultLimit?: number;
  updatedAt: string;
}

const STORAGE_KEY = 't2c_semantic_catalog_v1';

export function buildSourceKey(source: WidgetSource, fallbackLabel?: string): string {
  switch (source.kind) {
    case 'mongodb':
      return `mongodb:${source.uriEnv.trim() || 'MONGODB_URI'}:${source.database.trim()}.${source.collection.trim()}`;
    case 'http':
      return `http:${source.url.trim().split('?')[0]}`;
    case 'route':
      return `route:${source.routeId}`;
    case 'gcp':
      return `gcp:${source.service}:${source.connection}`;
    case 'mcp':
      return `mcp:${source.server}:${source.tool}`;
    default:
      return `text:${fallbackLabel || 'manual'}`;
  }
}

export function loadSemanticCatalog(): SemanticSourceEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SemanticSourceEntry[];
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (e) => e && typeof e.id === 'string' && e.source && Array.isArray(e.fields),
      );
    }
  } catch {
    // ignore corrupt storage
  }
  return [];
}

export function saveSemanticCatalog(entries: SemanticSourceEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // ignore quota errors
  }
}

type Inspection = {
  label: string;
  source: WidgetSource;
  stringFields: string[];
  numericFields: string[];
  arrayFields?: string[];
  aliasesByField?: Record<string, string[]>;
  defaultLimit?: number;
};

export function buildInspectedEntry(params: Inspection, existing: SemanticSourceEntry[] = []): SemanticSourceEntry {
  const id = buildSourceKey(params.source, params.label);
  const prev = existing.find((e) => e.id === id);

  const prevAliases = new Map<string, string[]>();
  if (prev) {
    for (const f of prev.fields) {
      if (f.aliases && f.aliases.length > 0) {
        prevAliases.set(f.name, f.aliases);
      }
    }
  }

  const seen = new Set<string>();
  const fields: SemanticField[] = [];

  for (const name of params.stringFields) {
    const clean = name.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    fields.push({
      name: clean,
      kind: 'dimension',
      aliases: params.aliasesByField?.[clean] ?? prevAliases.get(clean),
    });
  }

  for (const name of params.numericFields) {
    const clean = name.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    fields.push({
      name: clean,
      kind: 'metric',
      aliases: params.aliasesByField?.[clean] ?? prevAliases.get(clean),
    });
  }

  for (const name of params.arrayFields ?? []) {
    if (!name || seen.has(name)) continue;
    seen.add(name);
    fields.push({ name, kind: 'array', aliases: params.aliasesByField?.[name] ?? prevAliases.get(name) });
  }

  // Strip transient secret headers from HTTP sources before saving to catalog
  let sanitizedSource: WidgetSource = params.source;
  if (params.source.kind === 'http' && params.source.authHeader) {
    const { authHeader: _ignored, ...rest } = params.source;
    void _ignored;
    sanitizedSource = rest;
  }

  const entry: SemanticSourceEntry = {
    id,
    label: params.label.trim() || prev?.label || id,
    source: sanitizedSource,
    fields,
    defaultLimit: params.defaultLimit ?? prev?.defaultLimit,
    updatedAt: new Date().toISOString(),
  };

  return entry;
}

export function upsertSemanticSourceFromInspect(params: Inspection): SemanticSourceEntry[] {
  const existing = loadSemanticCatalog();
  const entry = buildInspectedEntry(params, existing);
  const next = [entry, ...existing.filter((e) => e.id !== entry.id)];
  saveSemanticCatalog(next);
  return next;
}

export function deleteSemanticSource(id: string): SemanticSourceEntry[] {
  const next = loadSemanticCatalog().filter((e) => e.id !== id);
  saveSemanticCatalog(next);
  return next;
}

function extractFallbackFields(source: WidgetSource): SemanticField[] {
  if (source.kind !== 'mongodb' && source.kind !== 'http') return [];
  const fields: SemanticField[] = [];
  if (source.labelField?.trim()) {
    fields.push({ name: source.labelField.trim(), kind: 'dimension' });
  }
  const vals = (source.valueFields || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const v of vals) {
    fields.push({ name: v, kind: 'metric' });
  }
  return fields;
}

/**
 * Mescla entradas explícitas do catálogo com fontes já conectadas em rotas customizadas
 * e widgets dos dashboards existentes (sem sobrescrever schemas mais ricos já inspecionados).
 */
export function collectAllSemanticSources(
  catalog: SemanticSourceEntry[],
  routes: SelectableRoute[],
  dashboards: DashboardRecord[],
): SemanticSourceEntry[] {
  const byId = new Map<string, SemanticSourceEntry>();
  for (const entry of catalog) {
    byId.set(entry.id, entry);
  }

  const maybeAddSource = (source: WidgetSource | undefined, label: string) => {
    if (!source || (source.kind !== 'mongodb' && source.kind !== 'http')) return;
    const id = buildSourceKey(source, label);
    if (byId.has(id)) return;
    const fields = extractFallbackFields(source);
    if (fields.length === 0) return;

    let sanitized: WidgetSource = source;
    if (source.kind === 'http' && source.authHeader) {
      const { authHeader: _ignored, ...rest } = source;
      void _ignored;
      sanitized = rest;
    }

    byId.set(id, {
      id,
      label,
      source: sanitized,
      fields,
      updatedAt: new Date().toISOString(),
    });
  };

  for (const r of routes) {
    if (r.origin === 'custom' && r.customSource) {
      maybeAddSource(r.customSource, r.label);
    }
  }

  for (const d of dashboards) {
    for (const w of d.widgets) {
      if (w.source?.kind === 'mongodb') {
        maybeAddSource(
          w.source,
          `MongoDB: ${w.source.database}.${w.source.collection}`,
        );
      } else if (w.source?.kind === 'http') {
        let host = w.source.url;
        try {
          host = new URL(w.source.url).host;
        } catch {
          // keep raw
        }
        maybeAddSource(w.source, w.title || `API: ${host}`);
      }
    }
  }

  return Array.from(byId.values());
}
