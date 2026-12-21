import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Check,
  Code2,
  Download,
  FileJson,
  LayoutDashboard,
  LayoutGrid,
  Plus,
  Route,
  Sparkles,
} from 'lucide-react';
import {
  downloadRenderedChart,
  fetchHealth,
  fetchRoutes,
  fetchRouteSpec,
  fetchTypesCatalog,
  parseTextToChart,
} from '../api/client';
import type {
  ChartMetadata,
  ChartSpec,
  RouteSummary,
  StyleOverride,
  ThemeSummary,
  TransformStep,
} from '../api/types';
import { CompatibleChartStrip, FullCatalogView } from '../components/ChartGallery';
import {
  loadCustomRoutes,
  mergeRoutes,
  saveCustomRoutes,
  type CustomRouteRecord,
} from '../components/CustomRoutesStore';
import {
  DashBuilderView,
  type DashboardWidget,
} from '../components/DashBuilderView';
import { DashboardsListView } from '../components/DashboardsListView';
import {
  createDashboardFromTemplate,
  duplicateDashboard,
  loadActiveDashboardId,
  loadDashboards,
  saveActiveDashboardId,
  saveDashboards,
  type DashboardRecord,
} from '../components/DashboardsStore';
import { DiagnosticsPanel } from '../components/DiagnosticsPanel';
import { EChartView } from '../components/EChartView';
import { EmbedModal } from '../components/EmbedModal';
import {
  GlobalAssistantChatbot,
  type ChatbotMode,
} from '../components/GlobalAssistantChatbot';
import { JsonPreviewPanel } from '../components/JsonPreviewPanel';
import { KpiSummaryBar } from '../components/KpiSummaryBar';
import { QuickValueEditor } from '../components/QuickValueEditor';
import { RoutesPanel } from '../components/RoutesPanel';
import { SAMPLE_TEMPLATES } from '../components/SampleTemplates';
import { hasCustomStyle, StyleEditorPanel } from '../components/StyleEditorPanel';
import { TransformPanel } from '../components/TransformPanel';

type StudioTab = 'dash' | 'studio' | 'routes' | 'catalog';
type StudioStep = 'data' | 'transform' | 'visual';
type DataSubMode = 'text' | 'table';
type InspectorTab = 'diagnostics' | 'json';

const QUICK_COMMANDS = [
  { label: '+ Ranking', insert: 'ranking de vendedores: Ana 45 mil, Bruno 62 mil, Carla 38 mil', replace: true },
  { label: '+ Evolução', insert: 'evolução da receita: Jan 120, Fev 150, Mar 142, Abr 195', replace: true },
  { label: '+ Pizza %', insert: 'distribuição em pizza de estados: SP 45% RJ 30% MG 25%', replace: true },
  { label: '+ Meta', insert: 'meta de vendas: atingimos 82 mil de 100 mil', replace: true },
  { label: '+ Fluxo', insert: 'funil: Tráfego -> Site: 1000\nSite -> Carrinho: 320\nCarrinho -> Compra: 140', replace: true },
  { label: '+ Ordenar', insert: '\nordenado', replace: false },
  { label: '+ Top 5', insert: '\ntop 5', replace: false },
];

const DEFAULT_THEMES: ThemeSummary[] = [
  { id: 'default', name: 'Padrão' },
  { id: 'corporate', name: 'Corporativo' },
  { id: 'dark', name: 'Dark Studio' },
  { id: 'minimal-print', name: 'Minimal Print' },
];

export function StudioPage() {
  // Home tab is now Dashboards (listing view first)
  const [tab, setTab] = useState<StudioTab>('dash');
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [charts, setCharts] = useState<ChartMetadata[]>([]);
  const [themes, setThemes] = useState<ThemeSummary[]>(DEFAULT_THEMES);
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  const [customRoutes, setCustomRoutes] = useState<CustomRouteRecord[]>(() => loadCustomRoutes());

  // Multi-dashboard state
  const [dashboards, setDashboards] = useState<DashboardRecord[]>(() => loadDashboards());
  const [activeDashboardId, setActiveDashboardId] = useState<string | null>(null);
  const [lastDashboardId, setLastDashboardId] = useState<string | null>(() => loadActiveDashboardId());

  // Global deterministic chatbot state
  const [chatbotOpen, setChatbotOpen] = useState(false);
  const [chatbotRequestedMode, setChatbotRequestedMode] = useState<ChatbotMode | null>(null);

  // Toast when plugging from Studio -> Dashboard
  const [toast, setToast] = useState<{ message: string; dashboardId: string } | null>(null);

  // Studio ("Criar Gráfico") state
  const [text, setText] = useState(SAMPLE_TEMPLATES[0].text);
  const [step, setStep] = useState<StudioStep>('data');
  const [dataMode, setDataMode] = useState<DataSubMode>('text');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('diagnostics');
  const [previewSourceLabel, setPreviewSourceLabel] = useState<string>('Preview local');
  const [studioJsonFields, setStudioJsonFields] = useState<Record<string, string>>({});
  const [transforms, setTransforms] = useState<TransformStep[]>([]);
  const [theme, setTheme] = useState('dark');
  const [styleOverride, setStyleOverride] = useState<StyleOverride>({});
  const [overrideChart, setOverrideChart] = useState<string | null>(null);
  const [titleOverride, setTitleOverride] = useState('');
  const [maxPoints, setMaxPoints] = useState<number>(2000);
  const [topN, setTopN] = useState<string>('');

  const [spec, setSpec] = useState<ChartSpec | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);

  const [embedOpen, setEmbedOpen] = useState(false);
  const [embedRouteId, setEmbedRouteId] = useState<string | undefined>(undefined);

  const allSelectableRoutes = mergeRoutes(routes, customRoutes);
  const activeDashboard = activeDashboardId
    ? dashboards.find((d) => d.id === activeDashboardId) ?? null
    : null;

  const persistDashboards = (next: DashboardRecord[]) => {
    setDashboards(next);
    saveDashboards(next);
  };

  const openDashboard = (id: string) => {
    setActiveDashboardId(id);
    setLastDashboardId(id);
    saveActiveDashboardId(id);
    setTab('dash');
  };

  const handleOpenChatbot = (mode?: ChatbotMode) => {
    if (mode) setChatbotRequestedMode(mode);
    setChatbotOpen(true);
  };

  const handleCreateFromTemplate = (templateId: string, name?: string) => {
    const created = createDashboardFromTemplate(templateId, name);
    persistDashboards([created, ...dashboards]);
    openDashboard(created.id);
  };

  const handleCreateCustomDashboard = (dash: DashboardRecord) => {
    setDashboards((prev) => {
      const next = [dash, ...prev];
      saveDashboards(next);
      return next;
    });
    openDashboard(dash.id);
  };

  const handleUpdateDashboard = (updated: DashboardRecord) => {
    persistDashboards(dashboards.map((d) => (d.id === updated.id ? updated : d)));
  };

  const handleDuplicateDashboard = (id: string) => {
    const src = dashboards.find((d) => d.id === id);
    if (!src) return;
    const copy = duplicateDashboard(src);
    const idx = dashboards.findIndex((d) => d.id === id);
    const next = [...dashboards];
    next.splice(idx + 1, 0, copy);
    persistDashboards(next);
    if (activeDashboardId === id) {
      openDashboard(copy.id);
    }
  };

  const handleRenameDashboard = (id: string, name: string) => {
    const now = new Date().toISOString();
    persistDashboards(
      dashboards.map((d) => (d.id === id ? { ...d, name, updatedAt: now } : d)),
    );
  };

  const handleDeleteDashboard = (id: string) => {
    const next = dashboards.filter((d) => d.id !== id);
    persistDashboards(next);
    if (activeDashboardId === id) {
      setActiveDashboardId(null);
    }
    if (lastDashboardId === id) {
      const fallback = next[0]?.id ?? null;
      setLastDashboardId(fallback);
      saveActiveDashboardId(fallback);
    }
  };

  const handleSaveCustomRoute = (record: CustomRouteRecord) => {
    const next = [record, ...customRoutes.filter((r) => r.id !== record.id)];
    setCustomRoutes(next);
    saveCustomRoutes(next);
  };

  const handleDeleteCustomRoute = (id: string) => {
    const next = customRoutes.filter((r) => r.id !== id);
    setCustomRoutes(next);
    saveCustomRoutes(next);
  };

  const insertWidgetsIntoTargetDashboard = (
    added: DashboardWidget[],
    options?: { navigate?: boolean },
  ) => {
    if (added.length === 0) return;

    let resolvedTargetId = '';
    let resolvedToastMsg = '';

    setDashboards((prev) => {
      const targetId =
        activeDashboardId ??
        (lastDashboardId && prev.some((d) => d.id === lastDashboardId)
          ? lastDashboardId
          : prev[0]?.id ?? null);

      if (!targetId) {
        const created = createDashboardFromTemplate('blank', 'Meu Dashboard');
        created.widgets = [...added];
        const next = [created];
        saveDashboards(next);
        resolvedTargetId = created.id;
        resolvedToastMsg = `Adicionado ${added.length} card(s) em "${created.name}"`;
        return next;
      }

      const now = new Date().toISOString();
      const targetDash = prev.find((d) => d.id === targetId);
      const next = prev.map((d) =>
        d.id === targetId
          ? { ...d, updatedAt: now, widgets: [...added, ...d.widgets] }
          : d,
      );
      saveDashboards(next);
      resolvedTargetId = targetId;
      resolvedToastMsg = `Plugado em "${targetDash?.name ?? 'Dashboard'}"`;
      return next;
    });

    if (resolvedTargetId) {
      if (options?.navigate) {
        openDashboard(resolvedTargetId);
      } else {
        setLastDashboardId(resolvedTargetId);
        saveActiveDashboardId(resolvedTargetId);
        setToast({
          message: resolvedToastMsg,
          dashboardId: resolvedTargetId,
        });
      }
    }
  };

  const insertWidgetIntoTargetDashboard = (
    widget: DashboardWidget,
    options?: { navigate?: boolean },
  ) => {
    insertWidgetsIntoTargetDashboard([widget], options);
  };

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const handlePlugCurrentToDash = (customText?: string, customChart?: string) => {
    const targetText = customText ?? text;
    if (!targetText.trim()) return;
    const newWidget: DashboardWidget = {
      id: `w-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      text: targetText,
      chartOverride: customChart ?? overrideChart ?? undefined,
      style: hasCustomStyle(styleOverride) ? styleOverride : undefined,
      jsonFields: Object.keys(studioJsonFields).length > 0 ? { ...studioJsonFields } : undefined,
      transforms: transforms.length > 0 ? transforms : undefined,
      span: 1,
    };
    insertWidgetIntoTargetDashboard(newWidget, { navigate: false });
  };

  useEffect(() => {
    let active = true;
    Promise.allSettled([fetchHealth(), fetchTypesCatalog(), fetchRoutes()]).then(
      ([healthRes, typesRes, routesRes]) => {
        if (!active) return;
        setApiOnline(healthRes.status === 'fulfilled');
        if (typesRes.status === 'fulfilled') {
          setCharts(typesRes.value.charts);
          if (typesRes.value.themes.length > 0) {
            setThemes(typesRes.value.themes);
          }
        }
        if (routesRes.status === 'fulfilled') {
          setRoutes(routesRes.value.routes);
        }
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const runParse = useCallback(async () => {
    if (!text.trim()) {
      setSpec(null);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const parsedTopN = topN.trim() ? Number(topN) : undefined;
      const result = await parseTextToChart({
        text,
        chart_type: overrideChart ?? undefined,
        theme,
        title: titleOverride.trim() || undefined,
        max_points: maxPoints > 0 ? maxPoints : undefined,
        top_n: parsedTopN && parsedTopN > 0 ? parsedTopN : undefined,
        style: hasCustomStyle(styleOverride) ? styleOverride : undefined,
        transforms: transforms.length > 0 ? transforms : undefined,
      });
      setSpec(result);
      setPreviewSourceLabel('Preview local');
      setApiOnline(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao interpretar texto');
    } finally {
      setLoading(false);
    }
  }, [text, overrideChart, theme, titleOverride, maxPoints, topN, styleOverride, transforms]);

  useEffect(() => {
    if (tab !== 'studio') return;
    const timer = window.setTimeout(runParse, 280);
    return () => window.clearTimeout(timer);
  }, [runParse, tab]);

  const handleExport = async (format: 'svg' | 'png' | 'json') => {
    if (!spec) return;
    setExporting(format);
    try {
      let blob: Blob;
      if (format === 'json') {
        blob = new Blob([JSON.stringify(spec, null, 2)], { type: 'application/json' });
      } else {
        const parsedTopN = topN.trim() ? Number(topN) : undefined;
        blob = await downloadRenderedChart(
          {
            text,
            chart_type: spec.chart_type,
            theme,
            title: titleOverride.trim() || undefined,
            max_points: maxPoints > 0 ? maxPoints : undefined,
            top_n: parsedTopN && parsedTopN > 0 ? parsedTopN : undefined,
            style: hasCustomStyle(styleOverride) ? styleOverride : undefined,
            transforms: transforms.length > 0 ? transforms : undefined,
          },
          format,
          960,
          540,
        );
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dash4fun-${spec.chart_type}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Erro ao exportar ${format.toUpperCase()}`);
    } finally {
      setExporting(null);
    }
  };

  const handleTestRoute = async (route: RouteSummary) => {
    setError(null);
    setLoading(true);
    setTab('studio');
    try {
      const routeSpec = await fetchRouteSpec(route.id);
      setSpec(routeSpec);
      setPreviewSourceLabel(`API: ${route.id}`);
      setInspectorTab('json');
      setOverrideChart(routeSpec.chart_type);
      setTheme(routeSpec.theme);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao testar rota');
    } finally {
      setLoading(false);
    }
  };

  const handlePickFromCatalog = (chartId: string) => {
    setOverrideChart(chartId);
    setTab('studio');
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <BarChart3 size={18} />
          </div>
          <div>
            <strong>Dash4Fun</strong>
            <span className="brand-sub">Determinístico • Sem IA • Rust + ECharts</span>
          </div>
        </div>

        <nav className="nav-tabs">
          <button
            type="button"
            className={`nav-tab ${tab === 'dash' ? 'nav-tab-active' : ''}`}
            onClick={() => setTab('dash')}
          >
            <LayoutDashboard size={15} /> Dashboards ({dashboards.length})
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === 'studio' ? 'nav-tab-active' : ''}`}
            onClick={() => setTab('studio')}
          >
            <BarChart3 size={15} /> Criar Gráfico
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === 'routes' ? 'nav-tab-active' : ''}`}
            onClick={() => setTab('routes')}
          >
            <Route size={15} /> Fontes &amp; Rotas ({allSelectableRoutes.length})
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === 'catalog' ? 'nav-tab-active' : ''}`}
            onClick={() => setTab('catalog')}
          >
            <LayoutGrid size={15} /> Galeria ({charts.length || 34})
          </button>
        </nav>

        <div className="topbar-right">
          <span
            className={`status-dot ${apiOnline === true ? 'status-online' : apiOnline === false ? 'status-offline' : ''}`}
            title={
              apiOnline === true
                ? 'Backend Rust conectado'
                : 'Backend Rust offline — execute: cargo +stable-x86_64-pc-windows-msvc run -p chart-api'
            }
          >
            {apiOnline === true ? 'API Rust online' : apiOnline === false ? 'API offline' : 'Conectando...'}
          </span>

          <select
            className="theme-select"
            value={theme}
            onChange={(e) => setTheme(e.target.value)}
            aria-label="Tema visual"
          >
            {themes.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              setEmbedRouteId(undefined);
              setEmbedOpen(true);
            }}
          >
            <Code2 size={14} /> Embed / Iframe
          </button>
        </div>
      </header>

      {toast && (
        <div className="app-toast" role="status">
          <span>
            <Check size={14} /> {toast.message}
          </span>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              openDashboard(toast.dashboardId);
              setToast(null);
            }}
          >
            Ver no Dashboard →
          </button>
        </div>
      )}

      <main className="main-content">
        {tab === 'dash' &&
          (activeDashboard ? (
            <DashBuilderView
              dashboard={activeDashboard}
              routes={allSelectableRoutes}
              theme={theme}
              onChangeDashboard={handleUpdateDashboard}
              onBackToList={() => setActiveDashboardId(null)}
              onDuplicateDashboard={() => handleDuplicateDashboard(activeDashboard.id)}
              onGoToRoutes={() => setTab('routes')}
              onOpenChatbot={handleOpenChatbot}
            />
          ) : (
            <DashboardsListView
              dashboards={dashboards}
              onOpenDashboard={openDashboard}
              onCreateFromTemplate={handleCreateFromTemplate}
              onDuplicateDashboard={handleDuplicateDashboard}
              onRenameDashboard={handleRenameDashboard}
              onDeleteDashboard={handleDeleteDashboard}
              onOpenChatbotCreateDash={() => handleOpenChatbot('nl')}
            />
          ))}

        {tab === 'studio' && (
          <div className="studio-grid">
            <section className="panel editor-panel">
              <div className="stepper-bar" role="tablist" aria-label="Etapas de criação do gráfico">
                <button
                  type="button"
                  role="tab"
                  aria-selected={step === 'data'}
                  className={`step-btn ${step === 'data' ? 'step-btn-active' : ''}`}
                  onClick={() => setStep('data')}
                >
                  <span className="step-num">1</span>
                  Dados
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={step === 'transform'}
                  className={`step-btn ${step === 'transform' ? 'step-btn-active' : ''}`}
                  onClick={() => setStep('transform')}
                >
                  <span className="step-num">2</span>
                  Tratar{transforms.length > 0 ? ` (${transforms.length})` : ''}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={step === 'visual'}
                  className={`step-btn ${step === 'visual' ? 'step-btn-active' : ''}`}
                  onClick={() => setStep('visual')}
                >
                  <span className="step-num">3</span>
                  Visual
                </button>
              </div>

              {step === 'data' && (
                <>
                  <div className="submode-bar">
                    <div className="segmented">
                      <button
                        type="button"
                        className={`seg-btn ${dataMode === 'text' ? 'seg-btn-active' : ''}`}
                        onClick={() => setDataMode('text')}
                      >
                        Texto
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${dataMode === 'table' ? 'seg-btn-active' : ''}`}
                        onClick={() => setDataMode('table')}
                      >
                        Tabela
                      </button>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleOpenChatbot('create-chart')}
                    >
                      <Sparkles size={13} /> Abrir Assistente
                    </button>
                  </div>

                  {dataMode === 'text' ? (
                    <>
                      <div className="quick-cmd-bar">
                        {QUICK_COMMANDS.map((cmd) => (
                          <button
                            key={cmd.label}
                            type="button"
                            className="cmd-chip"
                            onClick={() => {
                              if (cmd.replace) {
                                setText(cmd.insert);
                                setOverrideChart(null);
                                setTitleOverride('');
                              } else {
                                setText((prev) => `${prev.trim()}${cmd.insert}`);
                              }
                            }}
                          >
                            {cmd.label}
                          </button>
                        ))}
                      </div>

                      <div className="template-strip">
                        {SAMPLE_TEMPLATES.map((tpl) => (
                          <button
                            key={tpl.id}
                            type="button"
                            className={`tpl-chip ${text === tpl.text ? 'tpl-chip-active' : ''}`}
                            onClick={() => {
                              setText(tpl.text);
                              setOverrideChart(null);
                              setTitleOverride('');
                            }}
                            title={`Shape: ${tpl.shape}`}
                          >
                            {tpl.label}
                          </button>
                        ))}
                      </div>

                      <textarea
                        className="text-editor"
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        placeholder='Ex: "ranking de vendedores: Ana 45 mil, Bruno 62 mil", "SP 45% RJ 30% MG 25%", "meta de vendas: atingimos 82 mil de 100 mil" ou tabela Markdown...'
                        spellCheck={false}
                      />

                      <div className="editor-hint">
                        <strong>Dicas rápidas:</strong> use <code>barras &quot;Título&quot;</code>,{' '}
                        <code>@theme dark</code>, <code>A -&gt; B: 100</code> (Sankey),{' '}
                        <code>A &gt; B: 10</code> (Treemap), <code>(x, y, tam)</code> (Bolhas) ou{' '}
                        <code>KPI: 92% (meta 95%)</code>.
                      </div>
                    </>
                  ) : (
                    <QuickValueEditor
                      spec={spec}
                      currentText={text}
                      defaultShowJsonFields={false}
                      jsonFieldMap={studioJsonFields}
                      onChangeJsonFieldMap={setStudioJsonFields}
                      onChangeText={setText}
                      onSwitchToText={() => setDataMode('text')}
                    />
                  )}

                  {spec && (
                    <div className="detected-strip">
                      <span className="badge badge-subtle">parser: {spec.diagnostics.parser_id}</span>
                      <span className="badge badge-subtle">shape: {spec.diagnostics.detected_shape}</span>
                      {spec.data.shape === 'series' && spec.data.unit && (
                        <span className="badge badge-subtle">unid: {spec.data.unit}</span>
                      )}
                      <span className="badge badge-ok">{spec.chart_name}</span>
                    </div>
                  )}
                </>
              )}

              {step === 'transform' && (
                <>
                  <TransformPanel
                    steps={transforms}
                    seriesNames={spec?.data.shape === 'series' ? spec.data.series.map((s) => s.name) : []}
                    onChange={setTransforms}
                  />

                  <details className="step-section-divider scale-details">
                    <summary>Escala &amp; Performance (LTTB / Top-N)</summary>
                    <div className="advanced-box">
                      <label className="field">
                        <span>Limite LTTB (max_points)</span>
                        <input
                          type="number"
                          min={10}
                          max={100000}
                          value={maxPoints}
                          onChange={(e) => setMaxPoints(Number(e.target.value) || 2000)}
                        />
                      </label>
                      <label className="field">
                        <span>Top-N + Outros</span>
                        <input
                          type="number"
                          min={2}
                          max={100}
                          value={topN}
                          onChange={(e) => setTopN(e.target.value)}
                          placeholder="Desativado"
                        />
                      </label>
                    </div>
                  </details>
                </>
              )}

              {step === 'visual' && (
                <>
                  <label className="field">
                    <span>Título personalizado</span>
                    <input
                      value={titleOverride}
                      onChange={(e) => setTitleOverride(e.target.value)}
                      placeholder="Auto-detectado do texto"
                    />
                  </label>
                  <div className="step-section-divider">
                    <StyleEditorPanel
                      style={styleOverride}
                      resolvedTheme={spec?.resolved_theme}
                      itemLabels={spec?.data.shape === 'series' ? spec.data.labels : []}
                      chartType={spec?.chart_type}
                      onChange={setStyleOverride}
                      onReset={() => setStyleOverride({})}
                    />
                  </div>
                </>
              )}
            </section>

            <section className="preview-column">
              <div className="panel chart-panel">
                <div className="panel-header">
                  <div className="chart-title-meta">
                    <h3>{spec ? spec.chart_name : 'Pré-visualização'}</h3>
                    {spec && (
                      <code className="code-chip">{spec.chart_type}</code>
                    )}
                    {loading && <span className="badge badge-subtle">Processando...</span>}
                  </div>
                  <div className="export-group">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => handlePlugCurrentToDash()}
                      disabled={!spec}
                    >
                      <Plus size={13} /> Plugar no Dash
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleExport('svg')}
                      disabled={!spec || exporting !== null}
                    >
                      <Download size={13} /> SVG
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleExport('png')}
                      disabled={!spec || exporting !== null}
                    >
                      <Download size={13} /> PNG
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleExport('json')}
                      disabled={!spec || exporting !== null}
                    >
                      <FileJson size={13} /> JSON
                    </button>
                  </div>
                </div>

                {spec && (
                  <CompatibleChartStrip
                    recommendations={spec.recommendations}
                    activeChartId={spec.chart_type}
                    overrideChartId={overrideChart}
                    onSelect={(id) => setOverrideChart(id)}
                  />
                )}

                {spec && <KpiSummaryBar data={spec.data} />}

                {error && (
                  <div className="error-banner">
                    <strong>Aviso:</strong> {error}
                  </div>
                )}

                <div className="chart-stage">
                  {spec ? (
                    <EChartView
                      option={spec.option}
                      numberFormat={spec.applied_style?.number_format}
                      height={380}
                    />
                  ) : (
                    <div className="empty-card">
                      Digite ou selecione um template à esquerda para gerar o gráfico instantaneamente.
                    </div>
                  )}
                </div>
              </div>

              {spec && (
                <div className="panel">
                  <div className="panel-header">
                    <div className="segmented">
                      <button
                        type="button"
                        className={`seg-btn ${inspectorTab === 'diagnostics' ? 'seg-btn-active' : ''}`}
                        onClick={() => setInspectorTab('diagnostics')}
                      >
                        Dados Extraídos
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${inspectorTab === 'json' ? 'seg-btn-active' : ''}`}
                        onClick={() => setInspectorTab('json')}
                      >
                        JSON (Somente leitura)
                      </button>
                    </div>
                    <span className="badge badge-subtle">
                      {spec.compatible_charts.length} gráficos compatíveis
                    </span>
                  </div>
                  {inspectorTab === 'diagnostics' ? (
                    <DiagnosticsPanel spec={spec} />
                  ) : (
                    <JsonPreviewPanel
                      spec={spec}
                      sourceLabel={previewSourceLabel}
                      jsonFieldMap={previewSourceLabel === 'Preview local' ? studioJsonFields : undefined}
                    />
                  )}
                </div>
              )}
            </section>
          </div>
        )}

        {tab === 'routes' && (
          <RoutesPanel
            routes={routes}
            customRoutes={customRoutes}
            onSaveCustomRoute={handleSaveCustomRoute}
            onDeleteCustomRoute={handleDeleteCustomRoute}
            onTestRoute={handleTestRoute}
            onOpenEmbed={(route) => {
              setEmbedRouteId(route.id);
              setEmbedOpen(true);
            }}
          />
        )}

        {tab === 'catalog' && (
          <FullCatalogView
            charts={charts}
            activeShape={spec?.diagnostics.detected_shape ?? null}
            compatibleIds={spec?.compatible_charts ?? []}
            onPickChart={handlePickFromCatalog}
          />
        )}
      </main>

      {embedOpen && (
        <EmbedModal
          routes={routes}
          initialRouteId={embedRouteId}
          onClose={() => setEmbedOpen(false)}
        />
      )}

      <GlobalAssistantChatbot
        open={chatbotOpen}
        requestedMode={chatbotRequestedMode}
        onOpenChange={setChatbotOpen}
        onConsumeMode={() => setChatbotRequestedMode(null)}
        dashboards={dashboards}
        activeDashboardId={activeDashboardId}
        routes={allSelectableRoutes}
        currentTab={tab}
        onCreateDashboard={handleCreateCustomDashboard}
        onAddWidgetToDashboard={(widget) =>
          insertWidgetIntoTargetDashboard(widget, { navigate: true })
        }
        onAddWidgetsToDashboard={(widgets) =>
          insertWidgetsIntoTargetDashboard(widgets, { navigate: true })
        }
        onOpenInStudio={(generatedText, chartType) => {
          setText(generatedText);
          setOverrideChart(chartType);
          setTitleOverride('');
          setTab('studio');
          setChatbotOpen(false);
        }}
        onNavigate={(nextTab) => setTab(nextTab)}
        onOpenEmbed={() => {
          setEmbedRouteId(undefined);
          setEmbedOpen(true);
        }}
      />
    </div>
  );
}
