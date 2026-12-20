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
  loadDashboardWidgets,
  saveDashboardWidgets,
  type DashboardWidget,
} from '../components/DashBuilderView';
import { DiagnosticsPanel } from '../components/DiagnosticsPanel';
import { EChartView } from '../components/EChartView';
import { EmbedModal } from '../components/EmbedModal';
import { GuidedChatWizard } from '../components/GuidedChatWizard';
import { JsonPreviewPanel } from '../components/JsonPreviewPanel';
import { KpiSummaryBar } from '../components/KpiSummaryBar';
import { QuickValueEditor } from '../components/QuickValueEditor';
import { RoutesPanel } from '../components/RoutesPanel';
import { SAMPLE_TEMPLATES } from '../components/SampleTemplates';
import { hasCustomStyle, StyleEditorPanel } from '../components/StyleEditorPanel';
import { TransformPanel } from '../components/TransformPanel';

type StudioTab = 'studio' | 'dash' | 'routes' | 'catalog';
type StudioStep = 'data' | 'transform' | 'visual';
type DataSubMode = 'chat' | 'text' | 'table';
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
  const [tab, setTab] = useState<StudioTab>('studio');
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [charts, setCharts] = useState<ChartMetadata[]>([]);
  const [themes, setThemes] = useState<ThemeSummary[]>(DEFAULT_THEMES);
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  const [customRoutes, setCustomRoutes] = useState<CustomRouteRecord[]>(() => loadCustomRoutes());

  const [text, setText] = useState(SAMPLE_TEMPLATES[0].text);
  const [step, setStep] = useState<StudioStep>('data');
  const [dataMode, setDataMode] = useState<DataSubMode>('chat');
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

  const [widgets, setWidgets] = useState<DashboardWidget[]>(() => loadDashboardWidgets());
  const [pluggedNotice, setPluggedNotice] = useState(false);

  const [spec, setSpec] = useState<ChartSpec | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);

  const [embedOpen, setEmbedOpen] = useState(false);
  const [embedRouteId, setEmbedRouteId] = useState<string | undefined>(undefined);

  const allSelectableRoutes = mergeRoutes(routes, customRoutes);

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

  const updateWidgets = (next: DashboardWidget[]) => {
    setWidgets(next);
    saveDashboardWidgets(next);
  };

  const handlePlugCurrentToDash = (customText?: string, customChart?: string) => {
    const targetText = customText ?? text;
    if (!targetText.trim()) return;
    const newWidget: DashboardWidget = {
      id: `w-${Date.now()}`,
      text: targetText,
      chartOverride: customChart ?? overrideChart ?? undefined,
      style: hasCustomStyle(styleOverride) ? styleOverride : undefined,
      jsonFields: Object.keys(studioJsonFields).length > 0 ? { ...studioJsonFields } : undefined,
      transforms: transforms.length > 0 ? transforms : undefined,
      span: 1,
    };
    updateWidgets([newWidget, ...widgets]);
    setPluggedNotice(true);
    window.setTimeout(() => setPluggedNotice(false), 1800);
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
      a.download = `text2chart-${spec.chart_type}.${format}`;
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
            <strong>Text2Chart</strong>
            <span className="brand-sub">Determinístico • Sem IA • Rust + ECharts</span>
          </div>
        </div>

        <nav className="nav-tabs">
          <button
            type="button"
            className={`nav-tab ${tab === 'studio' ? 'nav-tab-active' : ''}`}
            onClick={() => setTab('studio')}
          >
            <BarChart3 size={15} /> Criar Gráfico
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === 'dash' ? 'nav-tab-active' : ''}`}
            onClick={() => setTab('dash')}
          >
            <LayoutDashboard size={15} /> Dashboard ({widgets.length})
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

      <main className="main-content">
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
                    <span className="muted">Modo de entrada:</span>
                    <div className="segmented">
                      <button
                        type="button"
                        className={`seg-btn ${dataMode === 'chat' ? 'seg-btn-active' : ''}`}
                        onClick={() => setDataMode('chat')}
                      >
                        Assistente
                      </button>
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
                  </div>

                  {dataMode === 'chat' ? (
                    <GuidedChatWizard
                      onComplete={(generatedText, chosenChart) => {
                        setText(generatedText);
                        setOverrideChart(chosenChart);
                        setTitleOverride('');
                      }}
                      onPlugToDash={(generatedText, chosenChart) => {
                        handlePlugCurrentToDash(generatedText, chosenChart);
                      }}
                      onOpenColors={() => setStep('visual')}
                      onOpenValues={() => setDataMode('table')}
                    />
                  ) : dataMode === 'text' ? (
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
                      {pluggedNotice ? <Check size={13} /> : <Plus size={13} />}
                      {pluggedNotice ? 'Plugado!' : 'Plugar no Dash'}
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

        {tab === 'dash' && (
          <DashBuilderView
            widgets={widgets}
            routes={allSelectableRoutes}
            theme={theme}
            onChangeWidgets={updateWidgets}
            onGoToRoutes={() => setTab('routes')}
          />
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
    </div>
  );
}
