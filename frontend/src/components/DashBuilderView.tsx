import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  Eye,
  GripVertical,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  fetchRouteSpec,
  parseTextToChart,
  queryHttpProxyToChart,
  queryMongoToChart,
} from '../api/client';
import type { ChartSpec, StyleOverride, TransformStep } from '../api/types';
import { AddBlockModal } from './AddBlockModal';
import type { SelectableRoute } from './CustomRoutesStore';
import {
  DASHBOARD_TEMPLATES,
  parseImportedDashboardJson,
  type DashboardRecord,
} from './DashboardsStore';
import {
  fetchHttpSourceAsDsl,
  formatPollInterval,
  type WidgetSource,
} from './DataSourceHelpers';
import { EChartView } from './EChartView';
import { computeKpiStats } from './KpiSummaryBar';
import { parseMongoJsonFields } from './MongoConfigForm';
import {
  serializeFlow,
  serializeMetric,
  serializeSeries,
} from './QuickValueEditor';
import { hasCustomStyle } from './StyleEditorPanel';
import { WidgetEditorDrawer } from './WidgetEditorDrawer';

export interface DashboardWidget {
  id: string;
  text: string;
  title?: string;
  chartOverride?: string;
  style?: StyleOverride;
  transforms?: TransformStep[];
  jsonFields?: Record<string, string>;
  routeId?: string;
  routeToken?: string;
  /** Intervalo de atualização automática (polling) em segundos para cards de API/Rota. 0/undefined = manual. */
  refreshIntervalSec?: number;
  /** Fonte direta HTTP API ou campo legado (`route`) mantido para retrocompatibilidade. */
  source?: WidgetSource;
  span: 1 | 2;
}

const STORAGE_KEY = 't2c_dashboard_v1';

export const STARTER_WIDGETS: DashboardWidget[] = [
  {
    id: 'w-ranking',
    text: 'ranking de vendedores: Ana 45 mil, Bruno 62 mil, Carla 38 mil, Diego 54 mil',
    span: 1,
  },
  {
    id: 'w-share',
    text: 'participação por região: SP 45% RJ 30% MG 25%',
    span: 1,
  },
  {
    id: 'w-meta',
    text: 'meta de vendas: atingimos 82 mil de 100 mil',
    span: 2,
  },
];

export function loadDashboardWidgets(): DashboardWidget[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return STARTER_WIDGETS;
    const parsed = JSON.parse(raw) as DashboardWidget[];
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    // ignore corrupt storage
  }
  return STARTER_WIDGETS;
}

export function saveDashboardWidgets(widgets: DashboardWidget[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(widgets));
  } catch {
    // ignore storage quota errors
  }
}

function resolveWidgetRouteId(w: DashboardWidget): string | undefined {
  if (w.routeId) return w.routeId;
  if (w.source?.kind === 'route') return w.source.routeId;
  return undefined;
}

function isApiWidget(w: DashboardWidget): boolean {
  return Boolean(
    resolveWidgetRouteId(w) ||
      w.source?.kind === 'http' ||
      w.source?.kind === 'mongodb',
  );
}

async function resolveHttpSourceToChart(
  src: Extract<WidgetSource, { kind: 'http' }>,
  w: DashboardWidget,
  theme: string,
  defaultChartOverride?: string,
): Promise<ChartSpec> {
  const useProxy = src.executionMode === 'proxy' || Boolean(src.authSecretRef?.trim());
  if (useProxy) {
    let parsedBody: Record<string, unknown> | undefined;
    if (src.method === 'POST' && src.bodyJson?.trim()) {
      parsedBody = JSON.parse(src.bodyJson.trim()) as Record<string, unknown>;
    }
    const valueFields = src.valueFields
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return await queryHttpProxyToChart({
      url: src.url.trim(),
      method: src.method ?? 'GET',
      body: parsedBody,
      items_path: src.itemsPath?.trim() || undefined,
      label_field: src.labelField.trim() || 'name',
      value_fields: valueFields.length > 0 ? valueFields : ['value'],
      auth_secret_ref: src.authSecretRef?.trim() || undefined,
      auth_header_name: src.authHeaderName?.trim() || 'Authorization',
      auth_scheme: src.authScheme ?? 'Bearer',
      chart_type: w.chartOverride || defaultChartOverride,
      theme,
      title: w.title,
      style: hasCustomStyle(w.style) ? w.style : undefined,
      transforms: w.transforms && w.transforms.length > 0 ? w.transforms : undefined,
    });
  }

  const dsl = await fetchHttpSourceAsDsl(src, w.title);
  return await parseTextToChart({
    text: dsl,
    chart_type: w.chartOverride || defaultChartOverride,
    theme,
    title: w.title,
    style: hasCustomStyle(w.style) ? w.style : undefined,
    transforms: w.transforms && w.transforms.length > 0 ? w.transforms : undefined,
  });
}

async function resolveMongoSourceToChart(
  src: Extract<WidgetSource, { kind: 'mongodb' }>,
  w: DashboardWidget,
  theme: string,
  defaultChartOverride?: string,
): Promise<ChartSpec> {
  const parsed = parseMongoJsonFields(src);
  const valueFields = src.valueFields
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return await queryMongoToChart({
    uri_env: src.uriEnv.trim() || 'MONGODB_URI',
    database: src.database.trim(),
    collection: src.collection.trim(),
    mode: src.mode,
    filter: parsed.filter,
    pipeline: parsed.pipeline,
    sort: parsed.sort,
    limit: src.limit,
    label_field: src.labelField.trim() || '_id',
    value_fields: valueFields.length > 0 ? valueFields : ['value'],
    chart_type: w.chartOverride || defaultChartOverride,
    theme,
    title: w.title,
    style: hasCustomStyle(w.style) ? w.style : undefined,
    transforms: w.transforms && w.transforms.length > 0 ? w.transforms : undefined,
  });
}

function formatTimeHHMMSS(epochMs?: number): string {
  if (!epochMs) return 'nunca';
  return new Date(epochMs).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function serializeSpecForReprocess(spec: ChartSpec): string | null {
  switch (spec.data.shape) {
    case 'series':
      return serializeSeries(spec, spec.data);
    case 'flow':
      return serializeFlow(spec, spec.data);
    case 'metric':
      return serializeMetric(spec, spec.data);
    default:
      return null;
  }
}

interface DashBuilderViewProps {
  dashboard: DashboardRecord;
  routes: SelectableRoute[];
  theme: string;
  onChangeDashboard: (next: DashboardRecord) => void;
  onBackToList: () => void;
  onDuplicateDashboard: () => void;
  onGoToRoutes: () => void;
  onOpenChatbot: (mode?: 'faq' | 'nl' | 'create-dash' | 'create-chart') => void;
}

export function DashBuilderView({
  dashboard,
  routes,
  theme,
  onChangeDashboard,
  onBackToList,
  onDuplicateDashboard,
  onGoToRoutes,
  onOpenChatbot,
}: DashBuilderViewProps) {
  const widgets = dashboard.widgets;

  const [presentMode, setPresentMode] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(dashboard.name);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);

  const [specsById, setSpecsById] = useState<Record<string, ChartSpec>>({});
  const [errorsById, setErrorsById] = useState<Record<string, string>>({});
  const [lastUpdatedById, setLastUpdatedById] = useState<Record<string, number>>({});
  const [loadingById, setLoadingById] = useState<Record<string, boolean>>({});
  const [pollingPaused, setPollingPaused] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const inFlightRef = useRef<Set<string>>(new Set());
  const widgetsRef = useRef<DashboardWidget[]>(widgets);
  const lastUpdatedRef = useRef<Record<string, number>>({});

  useEffect(() => {
    widgetsRef.current = widgets;
  }, [widgets]);

  useEffect(() => {
    setTitleDraft(dashboard.name);
    setEditingTitle(false);
    setEditingId(null);
  }, [dashboard.id, dashboard.name]);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onOutsideClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutsideClick);
    return () => window.removeEventListener('mousedown', onOutsideClick);
  }, [moreMenuOpen]);

  const commitWidgets = (nextWidgets: DashboardWidget[]) => {
    onChangeDashboard({
      ...dashboard,
      updatedAt: new Date().toISOString(),
      widgets: nextWidgets,
    });
  };

  const commitTitle = () => {
    const clean = titleDraft.trim();
    if (clean && clean !== dashboard.name) {
      onChangeDashboard({
        ...dashboard,
        name: clean,
        updatedAt: new Date().toISOString(),
      });
    } else {
      setTitleDraft(dashboard.name);
    }
    setEditingTitle(false);
  };

  const resolveWidgetSpec = useCallback(
    async (w: DashboardWidget): Promise<ChartSpec> => {
      const rId = resolveWidgetRouteId(w);
      if (rId) {
        const routeDef = routes.find((r) => r.id === rId);
        if (routeDef?.origin === 'custom' && routeDef.customSource) {
          if (routeDef.customSource.kind === 'http') {
            if (w.text.trim()) {
              return await parseTextToChart({
                text: w.text,
                chart_type: w.chartOverride || (routeDef.defaultChart !== 'auto' ? routeDef.defaultChart : undefined),
                theme,
                title: w.title,
                style: hasCustomStyle(w.style) ? w.style : undefined,
                transforms: w.transforms && w.transforms.length > 0 ? w.transforms : undefined,
              });
            }
            return await resolveHttpSourceToChart(
              routeDef.customSource,
              w,
              theme,
              routeDef.defaultChart !== 'auto' ? routeDef.defaultChart : undefined,
            );
          }
          if (routeDef.customSource.kind === 'mongodb') {
            return await resolveMongoSourceToChart(
              routeDef.customSource,
              w,
              theme,
              routeDef.defaultChart !== 'auto' ? routeDef.defaultChart : undefined,
            );
          }
          if (w.text.trim()) {
            return await parseTextToChart({
              text: w.text,
              chart_type: w.chartOverride,
              theme,
              title: w.title,
              style: hasCustomStyle(w.style) ? w.style : undefined,
              transforms: w.transforms && w.transforms.length > 0 ? w.transforms : undefined,
            });
          }
          throw new Error(
            `A rota "${routeDef.label}" (${routeDef.sourceType}) aguarda conector server-side (PRD-0002) ou dados de prévia em Texto.`,
          );
        }

        const params: Record<string, string> = { theme };
        if (w.chartOverride) params.chart = w.chartOverride;
        const token = w.routeToken ?? (w.source?.kind === 'route' ? w.source.token : undefined);
        const routeSpec = await fetchRouteSpec(rId, params, token);
        const needsPostProcess =
          (w.transforms && w.transforms.length > 0) ||
          hasCustomStyle(w.style) ||
          Boolean(w.title && w.title !== routeSpec.title);
        if (needsPostProcess) {
          const ephemeralText = serializeSpecForReprocess(routeSpec);
          if (ephemeralText) {
            return await parseTextToChart({
              text: ephemeralText,
              chart_type: w.chartOverride ?? routeSpec.chart_type,
              theme,
              title: w.title ?? routeSpec.title,
              style: hasCustomStyle(w.style) ? w.style : undefined,
              transforms: w.transforms && w.transforms.length > 0 ? w.transforms : undefined,
            });
          }
        }
        return routeSpec;
      }

      if (w.source?.kind === 'http') {
        return await resolveHttpSourceToChart(w.source, w, theme);
      }

      if (w.source?.kind === 'mongodb') {
        return await resolveMongoSourceToChart(w.source, w, theme);
      }

      return await parseTextToChart({
        text: w.text,
        chart_type: w.chartOverride,
        theme,
        title: w.title,
        style: hasCustomStyle(w.style) ? w.style : undefined,
        transforms: w.transforms && w.transforms.length > 0 ? w.transforms : undefined,
      });
    },
    [routes, theme],
  );

  const refreshSingleWidget = useCallback(
    async (w: DashboardWidget) => {
      if (inFlightRef.current.has(w.id)) return;
      inFlightRef.current.add(w.id);
      setLoadingById((prev) => ({ ...prev, [w.id]: true }));
      try {
        const spec = await resolveWidgetSpec(w);
        setSpecsById((prev) => ({ ...prev, [w.id]: spec }));
        setErrorsById((prev) => {
          if (!(w.id in prev)) return prev;
          const next = { ...prev };
          delete next[w.id];
          return next;
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao atualizar widget';
        setErrorsById((prev) => ({ ...prev, [w.id]: msg }));
      } finally {
        const now = Date.now();
        lastUpdatedRef.current[w.id] = now;
        setLastUpdatedById((prev) => ({ ...prev, [w.id]: now }));
        inFlightRef.current.delete(w.id);
        setLoadingById((prev) => ({ ...prev, [w.id]: false }));
      }
    },
    [resolveWidgetSpec],
  );

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const nextSpecs: Record<string, ChartSpec> = {};
      const nextErrors: Record<string, string> = {};
      const nowStamps: Record<string, number> = {};
      await Promise.all(
        widgets.map(async (w) => {
          try {
            nextSpecs[w.id] = await resolveWidgetSpec(w);
          } catch (err) {
            nextErrors[w.id] = err instanceof Error ? err.message : 'Erro ao carregar widget';
          } finally {
            nowStamps[w.id] = Date.now();
          }
        }),
      );
      if (!cancelled) {
        setSpecsById(nextSpecs);
        setErrorsById(nextErrors);
        lastUpdatedRef.current = { ...lastUpdatedRef.current, ...nowStamps };
        setLastUpdatedById((prev) => ({ ...prev, ...nowStamps }));
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [widgets, resolveWidgetSpec, refreshTick]);

  const activePollingCount = widgets.filter(
    (w) => isApiWidget(w) && (w.refreshIntervalSec ?? 0) > 0,
  ).length;

  useEffect(() => {
    if (pollingPaused || activePollingCount === 0) return;
    const interval = window.setInterval(() => {
      if (document.hidden) return;
      const now = Date.now();
      for (const w of widgetsRef.current) {
        const sec = w.refreshIntervalSec ?? 0;
        if (!isApiWidget(w) || sec <= 0) continue;
        const last = lastUpdatedRef.current[w.id] ?? 0;
        if (last === 0) {
          lastUpdatedRef.current[w.id] = now;
          continue;
        }
        if (now - last >= sec * 1000) {
          void refreshSingleWidget(w);
        }
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [pollingPaused, activePollingCount, refreshSingleWidget]);

  const patchWidget = (id: string, patch: Partial<DashboardWidget>) => {
    commitWidgets(widgets.map((w) => (w.id === id ? { ...w, ...patch } : w)));
  };

  const duplicateWidget = (w: DashboardWidget) => {
    const copy: DashboardWidget = {
      ...w,
      id: `w-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: w.title ? `${w.title} (cópia)` : undefined,
    };
    const idx = widgets.findIndex((item) => item.id === w.id);
    const next = [...widgets];
    next.splice(idx + 1, 0, copy);
    commitWidgets(next);
  };

  const removeWidget = (id: string) => {
    if (editingId === id) setEditingId(null);
    commitWidgets(widgets.filter((w) => w.id !== id));
  };

  const handleAddWidgets = (
    added: DashboardWidget[],
    options?: { openDrawerForId?: string },
  ) => {
    commitWidgets([...added, ...widgets]);
    if (options?.openDrawerForId) {
      setPresentMode(false);
      setEditingId(options.openDrawerForId);
    }
  };

  const handleDropOnCard = (targetId: string) => {
    if (!draggedId || draggedId === targetId) {
      setDraggedId(null);
      setDropTargetId(null);
      return;
    }
    const fromIdx = widgets.findIndex((w) => w.id === draggedId);
    const toIdx = widgets.findIndex((w) => w.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return;

    const next = [...widgets];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    commitWidgets(next);
    setDraggedId(null);
    setDropTargetId(null);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(dashboard, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = dashboard.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'dashboard';
    a.download = `text2chart-${slug}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMoreMenuOpen(false);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const importedWidgets = parseImportedDashboardJson(text, file.name);
      commitWidgets(importedWidgets);
      setImportError(null);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'JSON inválido');
    } finally {
      e.target.value = '';
      setMoreMenuOpen(false);
    }
  };

  const handleLoadTemplate = (templateId: string) => {
    const tpl = DASHBOARD_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    commitWidgets(
      tpl.widgets.map((w, idx) => ({
        ...w,
        id: `w-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
      })),
    );
    setMoreMenuOpen(false);
  };

  const editingWidget = editingId ? widgets.find((w) => w.id === editingId) ?? null : null;

  return (
    <div className="dash-view">
      {/* Slim Canvas-First Topbar */}
      <div className="panel canvas-topbar">
        <div className="canvas-topbar-left">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onBackToList}
            title="Voltar para a lista de dashboards"
          >
            <ArrowLeft size={14} /> Dashboards
          </button>

          <span className="canvas-divider" />

          {editingTitle && !presentMode ? (
            <div className="dash-rename-inline">
              <input
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitTitle();
                  if (e.key === 'Escape') {
                    setTitleDraft(dashboard.name);
                    setEditingTitle(false);
                  }
                }}
                onBlur={commitTitle}
                autoFocus
              />
              <button type="button" className="icon-btn" onClick={commitTitle} title="Salvar título">
                <Check size={14} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="canvas-title-btn"
              onClick={() => !presentMode && setEditingTitle(true)}
              title={presentMode ? dashboard.name : 'Clique para renomear'}
            >
              <h2>{dashboard.name}</h2>
              {!presentMode && <Pencil size={12} className="canvas-title-pencil" />}
            </button>
          )}

          <span className="badge badge-subtle">
            {widgets.length} {widgets.length === 1 ? 'bloco' : 'blocos'}
          </span>
        </div>

        <div className="canvas-topbar-right">
          {activePollingCount > 0 && (
            <button
              type="button"
              className={`live-poll-badge ${pollingPaused ? 'live-poll-badge-paused' : ''}`}
              onClick={() => setPollingPaused((p) => !p)}
              title={
                pollingPaused
                  ? 'Clique para retomar a atualização automática dos cards'
                  : 'Clique para pausar a atualização automática dos cards'
              }
            >
              {pollingPaused ? <Play size={11} /> : <Pause size={11} />}
              {!pollingPaused && <span className="live-dot" />}
              <span>
                {pollingPaused ? 'Pausado' : 'Live'} ({activePollingCount})
              </span>
            </button>
          )}

          <div className="segmented" role="group" aria-label="Modo do dashboard">
            <button
              type="button"
              className={`seg-btn ${!presentMode ? 'seg-btn-active' : ''}`}
              onClick={() => setPresentMode(false)}
            >
              <Pencil size={12} /> Editar
            </button>
            <button
              type="button"
              className={`seg-btn ${presentMode ? 'seg-btn-active' : ''}`}
              onClick={() => {
                setPresentMode(true);
                setEditingId(null);
                setMoreMenuOpen(false);
              }}
            >
              <Eye size={12} /> Apresentar
            </button>
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setRefreshTick((t) => t + 1)}
            title="Atualizar gráficos e APIs"
          >
            <RefreshCw size={13} />
          </button>

          {!presentMode && (
            <>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setAddModalOpen(true)}
              >
                <Plus size={14} /> Adicionar gráfico
              </button>

              <div className="more-menu-wrap" ref={menuRef}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setMoreMenuOpen((v) => !v)}
                  title="Mais ações"
                >
                  <MoreHorizontal size={15} />
                </button>
                {moreMenuOpen && (
                  <div className="more-menu-popover">
                    <button
                      type="button"
                      className="more-menu-item"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        onOpenChatbot('create-chart');
                      }}
                    >
                      <Sparkles size={13} /> Criar gráfico pelo Chat
                    </button>
                    <button
                      type="button"
                      className="more-menu-item"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        onDuplicateDashboard();
                      }}
                    >
                      <Copy size={13} /> Duplicar dashboard
                    </button>
                    <button type="button" className="more-menu-item" onClick={handleExportJson}>
                      <Download size={13} /> Exportar JSON
                    </button>
                    <button
                      type="button"
                      className="more-menu-item"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload size={13} /> Importar JSON
                    </button>
                    <div className="more-menu-sep" />
                    <span className="more-menu-label">Substituir por template</span>
                    {DASHBOARD_TEMPLATES.filter((t) => t.id !== 'blank').map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        className="more-menu-item"
                        onClick={() => handleLoadTemplate(tpl.id)}
                      >
                        <RotateCcw size={13} /> {tpl.name}
                      </button>
                    ))}
                    <div className="more-menu-sep" />
                    <button
                      type="button"
                      className="more-menu-item more-menu-danger"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        commitWidgets([]);
                      }}
                      disabled={widgets.length === 0}
                    >
                      <Trash2 size={13} /> Limpar blocos
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            hidden
            onChange={handleImportFile}
          />
        </div>
      </div>

      {importError && (
        <div className="error-banner">
          <strong>Importação:</strong> {importError}
        </div>
      )}

      {widgets.length === 0 ? (
        <div className="panel canvas-empty-state">
          <h3>Este dashboard está em branco</h3>
          <p className="muted">
            Comece com um template pronto, adicione um bloco em 1 clique ou peça ajuda ao Assistente.
          </p>
          <div className="canvas-empty-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setAddModalOpen(true)}
            >
              <Plus size={15} /> Adicionar gráfico
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onOpenChatbot('create-chart')}
            >
              <Sparkles size={14} /> Criar pelo Chat
            </button>
          </div>
          <div className="dash-tpl-pill-row" style={{ justifyContent: 'center', marginTop: 6 }}>
            {DASHBOARD_TEMPLATES.filter((t) => t.id !== 'blank').map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                className="tpl-chip"
                onClick={() => handleLoadTemplate(tpl.id)}
              >
                Carregar {tpl.name}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className={`dash-grid ${presentMode ? 'dash-grid-present' : ''}`}>
          {widgets.map((w) => {
            const spec = specsById[w.id];
            const err = errorsById[w.id];
            const kpis = spec ? computeKpiStats(spec.data) : [];
            const activeRouteId = resolveWidgetRouteId(w);
            const activeRoute = activeRouteId
              ? routes.find((r) => r.id === activeRouteId)
              : undefined;
            const isDirectHttp = !activeRouteId && w.source?.kind === 'http';
            const isDirectMongo = !activeRouteId && w.source?.kind === 'mongodb';
            const cardIsApi = Boolean(activeRouteId || isDirectHttp || isDirectMongo);
            const pollSec = w.refreshIntervalSec ?? 0;
            const isLoading = Boolean(loadingById[w.id]);
            const lastUpdated = lastUpdatedById[w.id];
            const isSelected = editingId === w.id;
            const isDropTarget = dropTargetId === w.id && draggedId !== w.id;

            const sourceBadgeLabel = activeRoute
              ? `API: ${activeRoute.label}`
              : activeRouteId
                ? `API: ${activeRouteId}`
                : isDirectHttp
                  ? 'HTTP API'
                  : isDirectMongo && w.source?.kind === 'mongodb'
                    ? `MongoDB: ${w.source.collection || w.source.database || 'db'}`
                    : 'Manual';

            const sourceBadgeTitle =
              isDirectHttp && w.source?.kind === 'http'
                ? w.source.url
                : isDirectMongo && w.source?.kind === 'mongodb'
                  ? `${w.source.database}.${w.source.collection} • ${w.source.uriEnv}`
                  : undefined;

            return (
              <div
                key={w.id}
                draggable={!presentMode}
                onDragStart={() => !presentMode && setDraggedId(w.id)}
                onDragEnd={() => {
                  setDraggedId(null);
                  setDropTargetId(null);
                }}
                onDragOver={(e) => {
                  if (presentMode || !draggedId || draggedId === w.id) return;
                  e.preventDefault();
                  setDropTargetId(w.id);
                }}
                onDragLeave={() => {
                  if (dropTargetId === w.id) setDropTargetId(null);
                }}
                onDrop={(e) => {
                  if (presentMode) return;
                  e.preventDefault();
                  handleDropOnCard(w.id);
                }}
                className={[
                  'panel',
                  'dash-card',
                  w.span === 2 ? 'dash-span-2' : '',
                  isSelected ? 'dash-card-selected' : '',
                  isDropTarget ? 'dash-card-drop-target' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <div
                  className="dash-card-header"
                  onDoubleClick={() => {
                    if (!presentMode) setEditingId(w.id);
                  }}
                >
                  <div className="dash-card-title">
                    {!presentMode && (
                      <span className="drag-handle" title="Arraste para reordenar">
                        <GripVertical size={14} />
                      </span>
                    )}
                    <strong>{w.title || spec?.title || spec?.chart_name || 'Gráfico'}</strong>
                    <span
                      className={`badge source-badge ${cardIsApi ? 'source-badge-route' : 'source-badge-text'}`}
                      title={sourceBadgeTitle}
                    >
                      {sourceBadgeLabel}
                    </span>
                    {cardIsApi && pollSec > 0 && (
                      <span
                        className={`live-poll-badge live-poll-badge-card ${pollingPaused ? 'live-poll-badge-paused' : ''}`}
                        title={
                          pollingPaused
                            ? `Auto-atualização pausada • Última leitura: ${formatTimeHHMMSS(lastUpdated)}`
                            : `Atualiza a cada ${formatPollInterval(pollSec)} • Última leitura: ${formatTimeHHMMSS(lastUpdated)}`
                        }
                      >
                        {!pollingPaused && <span className="live-dot" />}
                        {formatPollInterval(pollSec)}
                      </span>
                    )}
                    {kpis[0] && (
                      <span className="badge badge-ok">
                        {kpis[0].label}: {kpis[0].value}
                      </span>
                    )}
                  </div>

                  {!presentMode && (
                    <div className="dash-card-actions dash-card-actions-hover">
                      {cardIsApi && (
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => void refreshSingleWidget(w)}
                          title={`Atualizar agora (última: ${formatTimeHHMMSS(lastUpdated)})`}
                        >
                          <RefreshCw size={13} className={isLoading ? 'spin' : ''} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => setEditingId(w.id)}
                        title="Editar gráfico"
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => duplicateWidget(w)}
                        title="Duplicar card"
                      >
                        <Copy size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => patchWidget(w.id, { span: w.span === 2 ? 1 : 2 })}
                        title={w.span === 2 ? 'Reduzir para 1 coluna' : 'Expandir para 2 colunas'}
                      >
                        {w.span === 2 ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => removeWidget(w.id)}
                        title="Excluir card"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  )}
                </div>

                {err ? (
                  <div className="error-banner">{err}</div>
                ) : spec ? (
                  <div className="dash-chart-box">
                    <EChartView
                      option={spec.option}
                      numberFormat={spec.applied_style?.number_format}
                      height={presentMode ? 300 : 265}
                    />
                  </div>
                ) : (
                  <div className="empty-card">Carregando gráfico...</div>
                )}
              </div>
            );
          })}

          {!presentMode && (
            <button
              type="button"
              className="dash-add-tile"
              onClick={() => setAddModalOpen(true)}
            >
              <Plus size={22} />
              <strong>Adicionar gráfico</strong>
              <span>Bloco pronto, rota API ou texto</span>
            </button>
          )}
        </div>
      )}

      {addModalOpen && (
        <AddBlockModal
          routes={routes}
          theme={theme}
          onAddWidgets={handleAddWidgets}
          onGoToRoutes={onGoToRoutes}
          onClose={() => setAddModalOpen(false)}
        />
      )}

      {editingWidget && !presentMode && (
        <WidgetEditorDrawer
          widget={editingWidget}
          spec={specsById[editingWidget.id] ?? null}
          routes={routes}
          lastUpdatedAt={lastUpdatedById[editingWidget.id]}
          isRefreshing={Boolean(loadingById[editingWidget.id])}
          onPatchWidget={(patch) => patchWidget(editingWidget.id, patch)}
          onRefreshRoute={() => void refreshSingleWidget(editingWidget)}
          onDeleteWidget={() => removeWidget(editingWidget.id)}
          onGoToRoutes={() => {
            setEditingId(null);
            onGoToRoutes();
          }}
          onClose={() => setEditingId(null)}
        />
      )}
    </div>
  );
}
