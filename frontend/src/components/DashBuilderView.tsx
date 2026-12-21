import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Move,
  Check,
  Copy,
  Download,
  Eye,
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
  previewSeries,
  queryHttpProxyToChart,
  queryMongoToChart,
} from '../api/client';
import type { ChartSpec } from '../api/types';
import { CardDragHandle } from './CardDragHandle';
import { CardLayoutControls, HeightHandle, WidthHandle } from './CardLayoutControls';
import { chartColumns, chartHeight, layoutRows, moveCard, MIN_HEIGHT, reorderCards, widthPatch } from './DashboardLayout';
import { AddBlockModal } from './AddBlockModal';
import type { SelectableRoute } from './CustomRoutesStore';
import {
  DASHBOARD_TEMPLATES,
  parseImportedDashboardJson,
  isChatExample,
  type DashboardRecord,
  type DashboardWidget,
} from './DashboardsStore';
import {
  fetchHttpSourceAsDsl,
  formatPollInterval,
  parseMongoJsonFields,
  type WidgetSource,
} from './DataSourceHelpers';
import { EChartView } from './EChartView';
import { computeKpiStats } from './KpiSummaryBar';
import {
  serializeFlow,
  serializeMetric,
  serializeSeries,
} from './QuickValueEditor';
import { hasCustomStyle } from './StyleEditorPanel';
import { WidgetEditorDrawer } from './WidgetEditorDrawer';

export type { DashboardWidget };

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
      auto_compatible: true,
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
    auto_compatible: true,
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
  signal?: AbortSignal,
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
    auto_compatible: true,
    chart_type: w.chartOverride || defaultChartOverride,
    theme,
    title: w.title,
    style: hasCustomStyle(w.style) ? w.style : undefined,
    transforms: w.transforms && w.transforms.length > 0 ? w.transforms : undefined,
  }, signal);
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
  const [layoutId, setLayoutId] = useState<string | null>(null);
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 980px)').matches);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 980px)');
    const sync = () => setCompact(media.matches);
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  const rows = layoutRows(widgets, compact);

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
  const inFlightRef = useRef(new Map<string, AbortController>());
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
    async (w: DashboardWidget, signal?: AbortSignal): Promise<ChartSpec> => {
      const rId = resolveWidgetRouteId(w);
      if (rId) {
        const routeDef = routes.find((r) => r.id === rId);
        if (routeDef?.origin === 'custom' && routeDef.customSource) {
          if (routeDef.customSource.kind === 'http') {
            if (w.text.trim()) {
              return await parseTextToChart({
                text: w.text,
                auto_compatible: true,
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
              signal,
              routeDef.defaultChart !== 'auto' ? routeDef.defaultChart : undefined,
            );
          }
          if (w.text.trim()) {
            return await parseTextToChart({
              text: w.text,
              auto_compatible: true,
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
              auto_compatible: true,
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
        return await resolveMongoSourceToChart(w.source, w, theme, signal);
      }

      return await parseTextToChart({
        text: w.text,
        auto_compatible: true,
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
      const running = inFlightRef.current;
      if (running.has(w.id)) return;
      const controller = new AbortController();
      running.set(w.id, controller);
      setLoadingById((prev) => ({ ...prev, [w.id]: true }));
      setErrorsById((prev) => ({ ...prev, [w.id]: '' }));
      const finish = () => {
        running.delete(w.id);
        lastUpdatedRef.current[w.id] = Date.now();
        setLoadingById((prev) => ({ ...prev, [w.id]: false }));
      };
      const fail = (message: string) => {
        setErrorsById((prev) => ({ ...prev, [w.id]: message }));
        finish();
      };
      try {
        const spec = await resolveWidgetSpec(w, controller.signal);
        if (controller.signal.aborted) return;
        setSpecsById((prev) => ({ ...prev, [w.id]: spec }));
        const now = Date.now();
        setLastUpdatedById((prev) => ({ ...prev, [w.id]: now }));
        finish();
      } catch (err) {
        if (!controller.signal.aborted) fail(err instanceof Error ? err.message : 'Erro ao atualizar gráfico');
      }
    },
    [resolveWidgetSpec],
  );

  // Only reload the card whose query changed. Layout and sibling edits keep running requests.
  const loadedKeys = useRef(new Map<string, string>());
  useEffect(() => {
    const running = inFlightRef.current;
    const keys = loadedKeys.current;
    return () => {
      for (const controller of running.values()) controller.abort();
      running.clear();
      keys.clear();
    };
  }, []);

  useEffect(() => {
    const keys = loadedKeys.current;
    const running = inFlightRef.current;
    const pending = new Map<string, string>();
    for (const widget of widgets) {
      const { span: _span, height: _height, columns: _columns, ...content } = widget;
      const routeId = resolveWidgetRouteId(widget);
      const route = routeId && routes.find((r) => r.id === routeId);
      pending.set(content.id, JSON.stringify([dashboard.id, theme, content, route, refreshTick]));
    }
    for (const [id, key] of keys) {
      if (key === pending.get(id)) continue;
      running.get(id)?.abort();
      running.delete(id);
      keys.delete(id);
      delete lastUpdatedRef.current[id];
      setSpecsById((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setErrorsById((prev) => ({ ...prev, [id]: '' }));
    }
    const timer = window.setTimeout(() => {
      for (const w of widgets) {
        if (keys.has(w.id)) continue;
        keys.set(w.id, pending.get(w.id)!);
        void refreshSingleWidget(w);
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [widgets, routes, dashboard.id, theme, refreshTick, refreshSingleWidget]);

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
        if (!isApiWidget(w) || sec <= 0 || !loadedKeys.current.has(w.id)) continue;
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

    commitWidgets(reorderCards(widgets, fromIdx, toIdx));
    setDraggedId(null);
    setDropTargetId(null);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(dashboard, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = dashboard.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'dashboard';
    a.download = `dash4fun-${slug}.json`;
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
                setLayoutId(null);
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
          {widgets.map((w, index) => {
            const spec = specsById[w.id];
            const err = errorsById[w.id];
            const example = isChatExample(w);
            const kpis = !example && spec && spec.chart_type !== 'big-number' ? computeKpiStats(spec.data) : [];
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
                    ? `MongoDB: ${w.source.database}.${w.source.collection}`
                    : example ? 'Exemplo do chat' : 'Manual';

            const sourceBadgeTitle =
              isDirectHttp && w.source?.kind === 'http'
                ? w.source.url
                : isDirectMongo && w.source?.kind === 'mongodb'
                  ? `${w.source.database}.${w.source.collection} • ${w.source.uriEnv}`
                  : undefined;

            return (
              <div
                key={w.id}
                data-card-index={index}
                style={{ gridColumn: compact ? '1 / -1' : `span var(--drag-columns, ${chartColumns(w)})` }}
                draggable={!presentMode}
                onDragStart={(event) => {
                  if (presentMode) return;
                  event.dataTransfer.setData('text/plain', w.id);
                  setDraggedId(w.id);
                }}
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
                      <CardDragHandle
                        index={index}
                        title={w.title || spec?.title || spec?.chart_name || 'Gráfico'}
                        onTarget={(target) => setDropTargetId(target === null ? null : widgets[target]?.id)}
                        onDrop={(target) => {
                          if (widgets[target]) commitWidgets(reorderCards(widgets, index, target));
                        }}
                        onMove={(direction) => commitWidgets(moveCard(widgets, index, direction, compact))}
                      />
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
                      <button type="button" className="icon-btn" title="Tamanho e posição"
                        aria-label="Tamanho e posição" aria-expanded={layoutId === w.id}
                        onClick={() => setLayoutId(layoutId === w.id ? null : w.id)}>
                        <Move size={15} />
                      </button>
                      {cardIsApi && (
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => void refreshSingleWidget(w)}
                          disabled={isLoading}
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
                        onClick={() => patchWidget(w.id, widthPatch(w.span === 2 ? 6 : 12))}
                        title={w.span === 2 ? 'Reduzir para 50%' : 'Expandir para 100%'}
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

                {!presentMode && layoutId === w.id && (
                  <CardLayoutControls
                    widget={w}
                    first={index === 0}
                    last={index === widgets.length - 1}
                    firstRow={rows[0].includes(index)}
                    lastRow={rows[rows.length - 1].includes(index)}
                    onPatch={(layout) => patchWidget(w.id, layout)}
                    onMove={(direction) => {
                      commitWidgets(moveCard(widgets, index, direction, compact));
                      requestAnimationFrame(() => {
                        document.querySelector('.card-layout')?.scrollIntoView({ block: 'nearest' });
                      });
                    }}
                    onClose={() => setLayoutId(null)}
                  />
                )}

                {example && (
                  <div className="error-banner">Dados fictícios do assistente. Este gráfico não consulta uma base.</div>
                )}
                {err ? (
                  <div className="error-banner" role="alert">
                    {err}{' '}
                    <button type="button" className="btn btn-secondary btn-sm" disabled={isLoading}
                      onClick={() => void refreshSingleWidget(w)}>Tentar novamente</button>
                  </div>
                ) : spec ? (
                  <div className="dash-chart-box">
                    {w.title && spec.diagnostics.parser_id === 'mongo_categories' && (
                      <small className="muted">{spec.diagnostics.warnings[spec.diagnostics.warnings.length - 1]}</small>
                    )}
                    <EChartView
                      option={spec.option}
                      numberFormat={spec.applied_style?.number_format}
                      height={`var(--drag-height, ${chartHeight(w.height, presentMode)}px)`}
                      minHeight={MIN_HEIGHT}
                    />
                  </div>
                ) : (
                  <div className="empty-card" role="status">
                    {isDirectMongo ? 'Consultando o MongoDB…' : 'Carregando gráfico...'}
                    {isLoading && (isDirectMongo || activeRoute?.customSource?.kind === 'mongodb') && (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => {
                        inFlightRef.current.get(w.id)?.abort();
                        inFlightRef.current.delete(w.id);
                        lastUpdatedRef.current[w.id] = Infinity;
                        setLoadingById((prev) => ({ ...prev, [w.id]: false }));
                        setErrorsById((prev) => ({ ...prev, [w.id]: 'Consulta cancelada.' }));
                      }}>Cancelar consulta</button>
                    )}
                  </div>
                )}
                {!presentMode && !compact && (
                  <WidthHandle columns={chartColumns(w)} onSave={(value) => patchWidget(w.id, widthPatch(value))} />
                )}
                {!presentMode && spec && !err && (
                  <HeightHandle height={chartHeight(w.height)} onSave={(height) => patchWidget(w.id, { height })} />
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
          key={editingWidget.id}
          widget={editingWidget}
          error={errorsById[editingWidget.id]}
          onPreviewChart={(chartOverride) => {
            const current = specsById[editingWidget.id];
            return current?.data.shape === 'series' && !(current.diagnostics.downsampled && chartOverride === 'big-number')
              ? previewSeries(current, chartOverride)
              : resolveWidgetSpec({ ...editingWidget, chartOverride });
          }}
          spec={errorsById[editingWidget.id] ? null : specsById[editingWidget.id] ?? null}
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
