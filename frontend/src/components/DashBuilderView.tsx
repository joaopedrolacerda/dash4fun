import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  ExternalLink,
  Lock,
  Maximize2,
  Minimize2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { fetchRouteSpec, parseDashboardText, parseTextToChart } from '../api/client';
import type { ChartSpec, StyleOverride, TransformStep } from '../api/types';
import type { SelectableRoute } from './CustomRoutesStore';
import { mapJsonPayloadToDsl, type WidgetSource } from './DataSourceHelpers';
import { EChartView } from './EChartView';
import { GuidedChatWizard } from './GuidedChatWizard';
import { JsonPreviewPanel } from './JsonPreviewPanel';
import { computeKpiStats } from './KpiSummaryBar';
import {
  QuickValueEditor,
  serializeFlow,
  serializeMetric,
  serializeSeries,
} from './QuickValueEditor';
import { hasCustomStyle, StyleEditorPanel } from './StyleEditorPanel';
import { TransformPanel } from './TransformPanel';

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
  /** Campo legado mantido apenas para retrocompatibilidade com localStorage antigo */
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

const COMPOSER_PRESETS = [
  { label: '+ Ranking', snippet: 'ranking de vendedores: Ana 45 mil, Bruno 62 mil, Carla 38 mil' },
  { label: '+ Evolução', snippet: 'evolução da receita: Jan 120, Fev 150, Mar 142, Abr 195' },
  { label: '+ Pizza %', snippet: 'distribuição em pizza de canais: Orgânico 48% Pago 32% Direto 20%' },
  { label: '+ KPI Meta', snippet: 'meta de SLA: atingimos 94,5% de 100%' },
  { label: '+ Funil Sankey', snippet: 'funil: Tráfego -> Site: 1000\nSite -> Carrinho: 320\nCarrinho -> Compra: 140' },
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

async function fetchCustomHttpAsDsl(
  src: Extract<WidgetSource, { kind: 'http' }>,
  title?: string,
): Promise<string> {
  if (!src.url.trim()) throw new Error('Rota HTTP sem URL configurada.');
  const headers: Record<string, string> = {};
  if (src.authHeader?.trim()) headers['Authorization'] = src.authHeader.trim();
  const res = await fetch(src.url.trim(), { headers });
  if (!res.ok) throw new Error(`API HTTP retornou status ${res.status}.`);
  const payload = (await res.json()) as unknown;
  return mapJsonPayloadToDsl(payload, src.itemsPath, src.labelField, src.valueFields, title);
}

interface DashBuilderViewProps {
  widgets: DashboardWidget[];
  routes: SelectableRoute[];
  theme: string;
  onChangeWidgets: (next: DashboardWidget[]) => void;
  onGoToRoutes: () => void;
}

type ComposerMode = 'route' | 'manual';
type ManualComposerMode = 'chat' | 'text';
type WidgetEditStep = 'source' | 'transform' | 'visual';
type ManualDataMode = 'table' | 'text';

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

export function DashBuilderView({
  widgets,
  routes,
  theme,
  onChangeWidgets,
  onGoToRoutes,
}: DashBuilderViewProps) {
  const [composerMode, setComposerMode] = useState<ComposerMode>('route');
  const [manualComposerMode, setManualComposerMode] = useState<ManualComposerMode>('chat');
  const [pickedRouteId, setPickedRouteId] = useState<string>(routes[0]?.id ?? 'vendas-trimestre');
  const [pickedToken, setPickedToken] = useState('');
  const [composerTitle, setComposerTitle] = useState('');
  const [composer, setComposer] = useState('');
  const [composerError, setComposerError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const [specsById, setSpecsById] = useState<Record<string, ChartSpec>>({});
  const [errorsById, setErrorsById] = useState<Record<string, string>>({});
  const [refreshTick, setRefreshTick] = useState(0);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editStep, setEditStep] = useState<WidgetEditStep>('source');
  const [manualDataMode, setManualDataMode] = useState<ManualDataMode>('table');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedRoute = routes.find((r) => r.id === pickedRouteId) ?? routes[0];

  const resolveWidgetRouteId = (w: DashboardWidget): string | undefined => {
    if (w.routeId) return w.routeId;
    if (w.source?.kind === 'route') return w.source.routeId;
    return undefined;
  };

  const resolveWidgetSpec = useCallback(
    async (w: DashboardWidget): Promise<ChartSpec> => {
      const rId = resolveWidgetRouteId(w);
      if (rId) {
        const routeDef = routes.find((r) => r.id === rId);
        if (routeDef?.origin === 'custom' && routeDef.customSource) {
          if (routeDef.customSource.kind === 'http') {
            const dsl = w.text.trim() || (await fetchCustomHttpAsDsl(routeDef.customSource, w.title));
            return await parseTextToChart({
              text: dsl,
              chart_type: w.chartOverride || (routeDef.defaultChart !== 'auto' ? routeDef.defaultChart : undefined),
              theme,
              title: w.title,
              style: hasCustomStyle(w.style) ? w.style : undefined,
              transforms: w.transforms && w.transforms.length > 0 ? w.transforms : undefined,
            });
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

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const nextSpecs: Record<string, ChartSpec> = {};
      const nextErrors: Record<string, string> = {};
      await Promise.all(
        widgets.map(async (w) => {
          try {
            nextSpecs[w.id] = await resolveWidgetSpec(w);
          } catch (err) {
            nextErrors[w.id] = err instanceof Error ? err.message : 'Erro ao carregar widget';
          }
        }),
      );
      if (!cancelled) {
        setSpecsById(nextSpecs);
        setErrorsById(nextErrors);
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [widgets, resolveWidgetSpec, refreshTick]);

  const handlePlugRoute = async () => {
    if (!selectedRoute) return;
    setAdding(true);
    setComposerError(null);
    try {
      const newWidget: DashboardWidget = {
        id: `w-${Date.now()}`,
        title: composerTitle.trim() || selectedRoute.label,
        text: '',
        routeId: selectedRoute.id,
        routeToken: pickedToken.trim() || undefined,
        span: 1,
      };
      const spec = await resolveWidgetSpec(newWidget);
      onChangeWidgets([newWidget, ...widgets]);
      setSpecsById((prev) => ({ ...prev, [newWidget.id]: spec }));
      setComposerTitle('');
      setPickedToken('');
    } catch (err) {
      setComposerError(err instanceof Error ? err.message : 'Erro ao plugar rota');
    } finally {
      setAdding(false);
    }
  };

  const handlePlugText = async () => {
    if (!composer.trim()) return;
    setAdding(true);
    setComposerError(null);
    try {
      await parseDashboardText(composer, theme);
      const rawBlocks = composer
        .split(/^\s*---\s*$/m)
        .map((b) => b.trim())
        .filter(Boolean);
      const newWidgets: DashboardWidget[] = rawBlocks.map((blockText, idx) => ({
        id: `w-${Date.now()}-${idx}`,
        text: blockText,
        span: 1,
      }));
      onChangeWidgets([...newWidgets, ...widgets]);
      setComposer('');
    } catch (err) {
      setComposerError(err instanceof Error ? err.message : 'Não foi possível plugar no dash');
    } finally {
      setAdding(false);
    }
  };

  const moveWidget = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= widgets.length) return;
    const next = [...widgets];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    onChangeWidgets(next);
  };

  const patchWidget = (id: string, patch: Partial<DashboardWidget>) => {
    onChangeWidgets(widgets.map((w) => (w.id === id ? { ...w, ...patch } : w)));
  };

  const removeWidget = (id: string) => {
    if (editingId === id) setEditingId(null);
    onChangeWidgets(widgets.filter((w) => w.id !== id));
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(widgets, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'text2chart-dashboard.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      if (!Array.isArray(parsed)) throw new Error('O arquivo JSON deve conter um array de widgets.');
      const valid = parsed.filter(
        (x): x is DashboardWidget =>
          Boolean(x) &&
          typeof x === 'object' &&
          typeof (x as DashboardWidget).id === 'string' &&
          typeof (x as DashboardWidget).text === 'string',
      );
      if (valid.length === 0) throw new Error('Nenhum widget válido encontrado.');
      onChangeWidgets(valid);
      setComposerError(null);
    } catch (err) {
      setComposerError(err instanceof Error ? err.message : 'JSON inválido');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="dash-view">
      <div className="panel dash-composer">
        <div className="panel-header">
          <div>
            <h2>Dashboard Plug &amp; Play</h2>
            <p className="muted">
              Conecte uma <strong>rota configurada</strong> (dados somente leitura da API) ou{' '}
              <strong>crie manualmente</strong> via assistente ou texto.
            </p>
          </div>
          <div className="export-group">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setRefreshTick((t) => t + 1)}
            >
              <RefreshCw size={13} /> Atualizar
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportJson}>
              <Download size={13} /> Exportar
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={13} /> Importar
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              hidden
              onChange={handleImportFile}
            />
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onChangeWidgets(STARTER_WIDGETS)}
            >
              <RotateCcw size={13} /> Demo
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onChangeWidgets([])}
              disabled={widgets.length === 0}
            >
              <Trash2 size={13} /> Limpar
            </button>
          </div>
        </div>

        <div className="composer-mode-bar">
          <div className="segmented">
            <button
              type="button"
              className={`seg-btn ${composerMode === 'route' ? 'seg-btn-active' : ''}`}
              onClick={() => setComposerMode('route')}
            >
              Conectar Rota
            </button>
            <button
              type="button"
              className={`seg-btn ${composerMode === 'manual' ? 'seg-btn-active' : ''}`}
              onClick={() => setComposerMode('manual')}
            >
              Criar Manual
            </button>
          </div>

          <button type="button" className="btn btn-ghost btn-sm" onClick={onGoToRoutes}>
            <ExternalLink size={12} /> Gerenciar fontes &amp; rotas →
          </button>
        </div>

        {composerMode === 'route' && (
          <div className="route-picker-bar">
            <select
              className="route-picker-select"
              value={selectedRoute?.id ?? ''}
              onChange={(e) => setPickedRouteId(e.target.value)}
            >
              {routes.map((r) => (
                <option key={`${r.origin}-${r.id}`} value={r.id}>
                  {r.label} — {r.sourceType} ({r.origin === 'custom' ? 'local' : r.authMode})
                </option>
              ))}
            </select>
            <input
              className="qve-title-input"
              value={composerTitle}
              onChange={(e) => setComposerTitle(e.target.value)}
              placeholder="Título do card (opcional)"
            />
            {selectedRoute && selectedRoute.authMode !== 'public' && (
              <input
                type="password"
                className="qve-title-input"
                value={pickedToken}
                onChange={(e) => setPickedToken(e.target.value)}
                placeholder="Token JWT Bearer"
              />
            )}
            <button
              type="button"
              className="btn btn-primary composer-btn"
              onClick={handlePlugRoute}
              disabled={adding || !selectedRoute}
            >
              <Plus size={15} />
              {adding ? 'Plugando...' : 'Plugar no Dash'}
            </button>
          </div>
        )}

        {composerMode === 'manual' && (
          <>
            <div className="submode-bar">
              <span className="muted">Formato:</span>
              <div className="segmented">
                <button
                  type="button"
                  className={`seg-btn ${manualComposerMode === 'chat' ? 'seg-btn-active' : ''}`}
                  onClick={() => setManualComposerMode('chat')}
                >
                  Assistente (Chat)
                </button>
                <button
                  type="button"
                  className={`seg-btn ${manualComposerMode === 'text' ? 'seg-btn-active' : ''}`}
                  onClick={() => setManualComposerMode('text')}
                >
                  Texto Rápido
                </button>
              </div>
            </div>

            {manualComposerMode === 'chat' ? (
              <GuidedChatWizard
                compact
                onComplete={(generatedText, chartType) => {
                  const newWidget: DashboardWidget = {
                    id: `w-${Date.now()}`,
                    text: generatedText,
                    chartOverride: chartType,
                    span: 1,
                  };
                  onChangeWidgets([newWidget, ...widgets]);
                }}
              />
            ) : (
              <>
                <div className="template-strip">
                  {COMPOSER_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      className="tpl-chip"
                      onClick={() =>
                        setComposer((prev) =>
                          prev.trim() ? `${prev.trim()}\n---\n${p.snippet}` : p.snippet,
                        )
                      }
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="composer-row">
                  <textarea
                    className="composer-input"
                    value={composer}
                    onChange={(e) => setComposer(e.target.value)}
                    placeholder="Ex: ranking de vendedores: Ana 45 mil, Bruno 62 mil, Carla 38 mil&#10;---&#10;meta de vendas: atingimos 82 mil de 100 mil"
                  />
                  <button
                    type="button"
                    className="btn btn-primary composer-btn"
                    onClick={handlePlugText}
                    disabled={adding || !composer.trim()}
                  >
                    <Plus size={15} />
                    {adding ? 'Plugando...' : 'Plugar no Dash'}
                  </button>
                </div>
              </>
            )}
          </>
        )}

        {composerError && (
          <div className="error-banner">
            <strong>Erro:</strong> {composerError}
          </div>
        )}
      </div>

      {widgets.length === 0 ? (
        <div className="panel empty-card">
          Seu dashboard está vazio. Escolha uma rota, digite um texto ou use o{' '}
          <strong>Chat Guiado</strong> acima.
        </div>
      ) : (
        <div className="dash-grid">
          {widgets.map((w, idx) => {
            const spec = specsById[w.id];
            const err = errorsById[w.id];
            const kpis = spec ? computeKpiStats(spec.data) : [];
            const isEditing = editingId === w.id;
            const activeRouteId = resolveWidgetRouteId(w);
            const activeRoute = activeRouteId
              ? routes.find((r) => r.id === activeRouteId)
              : undefined;

            return (
              <div
                key={w.id}
                className={`panel dash-card ${w.span === 2 ? 'dash-span-2' : ''}`}
              >
                <div className="dash-card-header">
                  <div className="dash-card-title">
                    <strong>{w.title || spec?.title || spec?.chart_name || 'Widget'}</strong>
                    <span
                      className={`badge source-badge ${activeRouteId ? 'source-badge-route' : 'source-badge-text'}`}
                    >
                      {activeRoute ? `Rota: ${activeRoute.label}` : activeRouteId ? `Rota: ${activeRouteId}` : 'Manual'}
                    </span>
                    {kpis[0] && (
                      <span className="badge badge-ok">
                        {kpis[0].label}: {kpis[0].value}
                      </span>
                    )}
                  </div>

                  <div className="dash-card-actions">
                    {spec && (
                      <select
                        className="dash-chart-select"
                        value={spec.chart_type}
                        onChange={(e) => patchWidget(w.id, { chartOverride: e.target.value })}
                      >
                        {spec.recommendations.map((r) => (
                          <option key={r.chart_id} value={r.chart_id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    )}
                    {activeRouteId && (
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => setRefreshTick((t) => t + 1)}
                        title="Atualizar dados da rota"
                      >
                        <RefreshCw size={14} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => {
                        if (isEditing) {
                          setEditingId(null);
                        } else {
                          setEditingId(w.id);
                          setEditStep('source');
                          setManualDataMode('table');
                        }
                      }}
                      title="Configurar card (Dados, Tratar, Visual)"
                    >
                      {isEditing ? <X size={14} /> : <Pencil size={14} />}
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => patchWidget(w.id, { span: w.span === 2 ? 1 : 2 })}
                    >
                      {w.span === 2 ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => moveWidget(idx, -1)}
                      disabled={idx === 0}
                    >
                      <ArrowLeft size={14} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => moveWidget(idx, 1)}
                      disabled={idx === widgets.length - 1}
                    >
                      <ArrowRight size={14} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => removeWidget(w.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {isEditing && (
                  <div className="dash-inline-editor">
                    {activeRouteId && (
                      <div className="readonly-banner">
                        <span>
                          <Lock size={13} /> Dados sincronizados da rota{' '}
                          <strong>&quot;{activeRoute?.label ?? activeRouteId}&quot;</strong> (somente leitura)
                        </span>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setRefreshTick((t) => t + 1)}
                        >
                          <RefreshCw size={12} /> Atualizar
                        </button>
                      </div>
                    )}

                    <div className="stepper-bar" role="tablist" aria-label="Etapas do card">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={editStep === 'source'}
                        className={`step-btn ${editStep === 'source' ? 'step-btn-active' : ''}`}
                        onClick={() => setEditStep('source')}
                      >
                        <span className="step-num">1</span>
                        {activeRouteId ? 'Rota' : 'Dados'}
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={editStep === 'transform'}
                        className={`step-btn ${editStep === 'transform' ? 'step-btn-active' : ''}`}
                        onClick={() => setEditStep('transform')}
                      >
                        <span className="step-num">2</span>
                        Tratar{w.transforms && w.transforms.length > 0 ? ` (${w.transforms.length})` : ''}
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={editStep === 'visual'}
                        className={`step-btn ${editStep === 'visual' ? 'step-btn-active' : ''}`}
                        onClick={() => setEditStep('visual')}
                      >
                        <span className="step-num">3</span>
                        Visual
                      </button>
                    </div>

                    {editStep === 'source' ? (
                      activeRouteId ? (
                        <>
                          <div className="route-picker-bar">
                            <select
                              className="route-picker-select"
                              value={activeRouteId}
                              onChange={(e) => {
                                const val = e.target.value;
                                patchWidget(w.id, {
                                  routeId: val,
                                  source: undefined,
                                });
                              }}
                            >
                              {routes.map((r) => (
                                <option key={`${r.origin}-${r.id}`} value={r.id}>
                                  {r.label} ({r.sourceType})
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={onGoToRoutes}
                            >
                              <ExternalLink size={12} /> Gerenciar rotas →
                            </button>
                          </div>

                          <details className="step-section-divider scale-details">
                            <summary>Ver JSON da API (somente leitura)</summary>
                            <JsonPreviewPanel
                              spec={spec ?? null}
                              sourceLabel={`API: ${activeRoute?.label ?? activeRouteId}`}
                            />
                          </details>
                        </>
                      ) : (
                        <>
                          <div className="submode-bar">
                            <span className="muted">Editar dados:</span>
                            <div className="segmented">
                              <button
                                type="button"
                                className={`seg-btn ${manualDataMode === 'table' ? 'seg-btn-active' : ''}`}
                                onClick={() => setManualDataMode('table')}
                              >
                                Tabela
                              </button>
                              <button
                                type="button"
                                className={`seg-btn ${manualDataMode === 'text' ? 'seg-btn-active' : ''}`}
                                onClick={() => setManualDataMode('text')}
                              >
                                Texto
                              </button>
                            </div>
                          </div>

                          {manualDataMode === 'table' ? (
                            <QuickValueEditor
                              spec={spec ?? null}
                              currentText={w.text}
                              jsonFieldMap={w.jsonFields}
                              onChangeJsonFieldMap={(jsonFields) => patchWidget(w.id, { jsonFields })}
                              onChangeText={(nextText) => patchWidget(w.id, { text: nextText })}
                              onSwitchToText={() => setManualDataMode('text')}
                            />
                          ) : (
                            <textarea
                              className="text-editor dash-inline-textarea"
                              value={w.text}
                              onChange={(e) => patchWidget(w.id, { text: e.target.value })}
                            />
                          )}

                          <details className="step-section-divider scale-details">
                            <summary>Ver JSON (somente leitura)</summary>
                            <JsonPreviewPanel
                              spec={spec ?? null}
                              sourceLabel="Manual"
                              jsonFieldMap={w.jsonFields}
                            />
                          </details>
                        </>
                      )
                    ) : editStep === 'transform' ? (
                      <TransformPanel
                        steps={w.transforms ?? []}
                        seriesNames={
                          spec?.data.shape === 'series' ? spec.data.series.map((s) => s.name) : []
                        }
                        onChange={(nextTransforms) =>
                          patchWidget(w.id, {
                            transforms: nextTransforms.length > 0 ? nextTransforms : undefined,
                          })
                        }
                      />
                    ) : (
                      <>
                        <label className="field">
                          <span>Título personalizado</span>
                          <input
                            value={w.title ?? ''}
                            onChange={(e) =>
                              patchWidget(w.id, {
                                title: e.target.value || undefined,
                              })
                            }
                            placeholder={spec?.title || 'Auto-detectado dos dados'}
                          />
                        </label>
                        <div className="step-section-divider">
                          <StyleEditorPanel
                            style={w.style ?? {}}
                            resolvedTheme={spec?.resolved_theme}
                            itemLabels={spec?.data.shape === 'series' ? spec.data.labels : []}
                            chartType={spec?.chart_type}
                            onChange={(nextStyle) =>
                              patchWidget(w.id, {
                                style: hasCustomStyle(nextStyle) ? nextStyle : undefined,
                              })
                            }
                            onReset={() => patchWidget(w.id, { style: undefined })}
                          />
                        </div>
                      </>
                    )}
                  </div>
                )}

                {err ? (
                  <div className="error-banner">{err}</div>
                ) : spec ? (
                  <div className="dash-chart-box">
                    <EChartView
                      option={spec.option}
                      numberFormat={spec.applied_style?.number_format}
                      height={260}
                    />
                  </div>
                ) : (
                  <div className="empty-card">Carregando widget...</div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
