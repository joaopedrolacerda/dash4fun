import { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  ExternalLink,
  GitBranch,
  Layers,
  Link2,
  PieChart,
  Plus,
  Route,
  Search,
  Target,
  Type,
  X,
} from 'lucide-react';
import { parseDashboardText, parseTextToChart } from '../api/client';
import type { ChartSpec } from '../api/types';
import type { SelectableRoute } from './CustomRoutesStore';
import {
  QUICK_BLOCK_PRESETS,
  type ChartFamily,
  type DashboardWidget,
  type QuickBlockPreset,
} from './DashboardsStore';
import { createDefaultSource, type WidgetSource } from './DataSourceHelpers';
import { EChartView } from './EChartView';
import { HttpApiConfigForm, PollIntervalPicker } from './HttpApiConfigForm';
import { MongoConfigForm, type MongoWidgetSource } from './MongoConfigForm';

type ModalTab = 'blocks' | 'routes' | 'text';
type ApiSourceTab = 'http' | 'mongodb' | 'saved';

const FAMILY_FILTERS: ('Todos' | ChartFamily)[] = [
  'Todos',
  'Séries',
  'Proporção',
  'Distribuição',
  'Fluxo',
  'Hierarquia',
  'Indicador',
];

function getFamilyIcon(family: ChartFamily) {
  switch (family) {
    case 'Proporção':
      return <PieChart size={16} />;
    case 'Distribuição':
      return <Activity size={16} />;
    case 'Fluxo':
      return <GitBranch size={16} />;
    case 'Hierarquia':
      return <Layers size={16} />;
    case 'Indicador':
      return <Target size={16} />;
    default:
      return <BarChart3 size={16} />;
  }
}

interface AddBlockModalProps {
  routes: SelectableRoute[];
  theme: string;
  initialTab?: ModalTab;
  onAddWidgets: (widgets: DashboardWidget[], options?: { openDrawerForId?: string }) => void;
  onGoToRoutes: () => void;
  onClose: () => void;
}

export function AddBlockModal({
  routes,
  theme,
  initialTab = 'blocks',
  onAddWidgets,
  onGoToRoutes,
  onClose,
}: AddBlockModalProps) {
  const [tab, setTab] = useState<ModalTab>(initialTab);
  const [familyFilter, setFamilyFilter] = useState<'Todos' | ChartFamily>('Todos');
  const [blockSearch, setBlockSearch] = useState('');

  const [apiSourceTab, setApiSourceTab] = useState<ApiSourceTab>(
    routes.length === 0 ? 'http' : 'http',
  );
  const [selectedRouteId, setSelectedRouteId] = useState<string>(routes[0]?.id ?? '');
  const [routeTitle, setRouteTitle] = useState('');
  const [routeToken, setRouteToken] = useState('');
  const [routeInterval, setRouteInterval] = useState<number>(30);

  const [httpDraft, setHttpDraft] = useState<Extract<WidgetSource, { kind: 'http' }>>(
    () => createDefaultSource('http') as Extract<WidgetSource, { kind: 'http' }>,
  );
  const [httpTitle, setHttpTitle] = useState('');
  const [httpInterval, setHttpInterval] = useState<number>(30);

  const [mongoDraft, setMongoDraft] = useState<MongoWidgetSource>(
    () => createDefaultSource('mongodb') as MongoWidgetSource,
  );
  const [mongoTitle, setMongoTitle] = useState('');
  const [mongoInterval, setMongoInterval] = useState<number>(30);

  const [rawText, setRawText] = useState('');
  const [previewSpec, setPreviewSpec] = useState<ChartSpec | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const selectedRoute = routes.find((r) => r.id === selectedRouteId) ?? routes[0];

  const filteredBlocks = QUICK_BLOCK_PRESETS.filter((p) => {
    const matchFamily = familyFilter === 'Todos' || p.family === familyFilter;
    const q = blockSearch.trim().toLowerCase();
    const matchQuery =
      !q ||
      p.label.toLowerCase().includes(q) ||
      p.desc.toLowerCase().includes(q) ||
      p.chartOverride.toLowerCase().includes(q) ||
      p.chartOverride.replaceAll('-', '').includes(q.replace(/[ -]/g, ''));
    return matchFamily && matchQuery;
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (tab !== 'text') return;
    const firstBlock = rawText.split(/^\s*---\s*$/m)[0]?.trim() ?? '';
    if (!firstBlock) {
      setPreviewSpec(null);
      setPreviewError(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const spec = await parseTextToChart({ text: firstBlock, theme, auto_compatible: true });
        if (!cancelled) {
          setPreviewSpec(spec);
          setPreviewError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setPreviewSpec(null);
          setPreviewError(err instanceof Error ? err.message : 'Texto inválido');
        }
      }
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [rawText, tab, theme]);

  const handlePickPreset = (preset: QuickBlockPreset) => {
    const widget: DashboardWidget = {
      id: `w-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      text: preset.text,
      chartOverride: preset.chartOverride,
      span: preset.span,
    };
    onAddWidgets([widget], { openDrawerForId: widget.id });
    onClose();
  };

  const handlePlugRoute = (route: SelectableRoute) => {
    const widget: DashboardWidget = {
      id: `w-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: route.id === selectedRoute?.id && routeTitle.trim() ? routeTitle.trim() : route.label,
      text: '',
      routeId: route.id,
      routeToken: route.id === selectedRoute?.id && routeToken.trim() ? routeToken.trim() : undefined,
      refreshIntervalSec: routeInterval > 0 ? routeInterval : undefined,
      span: 1,
    };
    onAddWidgets([widget], { openDrawerForId: widget.id });
    onClose();
  };

  const handlePlugHttpApi = () => {
    if (!httpDraft.url.trim()) return;
    const widget: DashboardWidget = {
      id: `w-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: httpTitle.trim() || undefined,
      text: '',
      source: { ...httpDraft },
      refreshIntervalSec: httpInterval > 0 ? httpInterval : undefined,
      span: 1,
    };
    onAddWidgets([widget], { openDrawerForId: widget.id });
    onClose();
  };

  const handlePlugMongo = () => {
    if (!mongoDraft.database.trim() || !mongoDraft.collection.trim()) return;
    const widget: DashboardWidget = {
      id: `w-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: mongoTitle.trim() || undefined,
      text: '',
      source: { ...mongoDraft },
      refreshIntervalSec: mongoInterval > 0 ? mongoInterval : undefined,
      span: 1,
    };
    onAddWidgets([widget], { openDrawerForId: widget.id });
    onClose();
  };

  const handleAddText = async () => {
    if (!rawText.trim()) return;
    setAdding(true);
    setPreviewError(null);
    try {
      await parseDashboardText(rawText, theme);
      const blocks = rawText
        .split(/^\s*---\s*$/m)
        .map((b) => b.trim())
        .filter(Boolean);
      const newWidgets: DashboardWidget[] = blocks.map((blockText, idx) => ({
        id: `w-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        text: blockText,
        span: 1,
      }));
      onAddWidgets(newWidgets, {
        openDrawerForId: newWidgets.length === 1 ? newWidgets[0].id : undefined,
      });
      onClose();
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'Erro ao interpretar texto');
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel add-block-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>Adicionar Gráfico</h3>
            <p className="muted">
              Escolha um dos {QUICK_BLOCK_PRESETS.length} tipos de gráfico, conecte uma fonte real ou cole seus dados.
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            <X size={16} />
          </button>
        </div>

        <div className="add-modal-tabs">
          <button
            type="button"
            className={`seg-btn ${tab === 'blocks' ? 'seg-btn-active' : ''}`}
            onClick={() => setTab('blocks')}
          >
            <BarChart3 size={14} /> Escolher Gráfico ({QUICK_BLOCK_PRESETS.length})
          </button>
          <button
            type="button"
            className={`seg-btn ${tab === 'routes' ? 'seg-btn-active' : ''}`}
            onClick={() => setTab('routes')}
          >
            <Route size={14} /> Conectar Fonte (API / MongoDB)
          </button>
          <button
            type="button"
            className={`seg-btn ${tab === 'text' ? 'seg-btn-active' : ''}`}
            onClick={() => setTab('text')}
          >
            <Type size={14} /> Colar Dados (CSV / Texto)
          </button>
        </div>

        {tab === 'blocks' && (
          <>
            <div className="add-modal-toolbar">
              <div className="tpl-filter-bar">
                {FAMILY_FILTERS.map((fam) => (
                  <button
                    key={fam}
                    type="button"
                    className={`tpl-chip ${familyFilter === fam ? 'tpl-chip-active' : ''}`}
                    onClick={() => setFamilyFilter(fam)}
                  >
                    {fam}
                  </button>
                ))}
              </div>
              <label className="search-input-wrap">
                <Search size={13} />
                <input
                  value={blockSearch}
                  onChange={(e) => setBlockSearch(e.target.value)}
                  placeholder="Filtrar gráfico..."
                />
              </label>
            </div>

            <div className="quick-blocks-grid">
              {filteredBlocks.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="quick-block-card"
                  onClick={() => handlePickPreset(preset)}
                >
                  <div className="quick-block-icon">{getFamilyIcon(preset.family)}</div>
                  <div className="quick-block-copy">
                    <strong>{preset.label}</strong>
                    <span>{preset.desc}</span>
                  </div>
                  <span className="quick-block-cta">
                    <Plus size={14} />
                  </span>
                </button>
              ))}
            </div>
          </>
        )}

        {tab === 'routes' && (
          <div className="modal-routes-wrap">
            <div className="segmented" style={{ width: 'fit-content' }}>
              <button
                type="button"
                className={`seg-btn ${apiSourceTab === 'http' ? 'seg-btn-active' : ''}`}
                onClick={() => setApiSourceTab('http')}
              >
                URL HTTP direta
              </button>
              <button
                type="button"
                className={`seg-btn ${apiSourceTab === 'mongodb' ? 'seg-btn-active' : ''}`}
                onClick={() => setApiSourceTab('mongodb')}
              >
                MongoDB
              </button>
              <button
                type="button"
                className={`seg-btn ${apiSourceTab === 'saved' ? 'seg-btn-active' : ''}`}
                onClick={() => setApiSourceTab('saved')}
              >
                Rotas salvas ({routes.length})
              </button>
            </div>

            {apiSourceTab === 'http' ? (
              <div className="modal-http-wrap">
                <label className="field">
                  <span>Título do card (opcional)</span>
                  <input
                    className="qve-title-input"
                    value={httpTitle}
                    onChange={(e) => setHttpTitle(e.target.value)}
                    placeholder="Ex: Métricas da API"
                  />
                </label>

                <HttpApiConfigForm
                  source={httpDraft}
                  refreshIntervalSec={httpInterval}
                  onChangeSource={setHttpDraft}
                  onChangeInterval={setHttpInterval}
                />

                <div className="modal-text-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!httpDraft.url.trim()}
                    onClick={handlePlugHttpApi}
                  >
                    <Link2 size={15} /> Conectar API no Dash
                  </button>
                </div>
              </div>
            ) : apiSourceTab === 'mongodb' ? (
              <div className="modal-http-wrap">
                <label className="field">
                  <span>Título do card (opcional)</span>
                  <input
                    className="qve-title-input"
                    value={mongoTitle}
                    onChange={(e) => setMongoTitle(e.target.value)}
                    placeholder="Ex: Vendas por categoria"
                  />
                </label>

                <MongoConfigForm
                  source={mongoDraft}
                  refreshIntervalSec={mongoInterval}
                  onChangeSource={setMongoDraft}
                  onChangeInterval={setMongoInterval}
                />

                <div className="modal-text-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!mongoDraft.database.trim() || !mongoDraft.collection.trim()}
                    onClick={handlePlugMongo}
                  >
                    <Link2 size={15} /> Conectar MongoDB no Dash
                  </button>
                </div>
              </div>
            ) : routes.length === 0 ? (
              <div className="empty-card">
                Nenhuma rota configurada ainda.
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  style={{ marginTop: 10 }}
                  onClick={() => {
                    onClose();
                    onGoToRoutes();
                  }}
                >
                  <ExternalLink size={13} /> Configurar Fontes &amp; Rotas
                </button>
              </div>
            ) : (
              <>
                <div className="modal-routes-grid">
                  {routes.map((r) => {
                    const active = r.id === selectedRoute?.id;
                    return (
                      <div
                        key={`${r.origin}-${r.id}`}
                        className={`modal-route-card ${active ? 'modal-route-card-active' : ''}`}
                        onClick={() => setSelectedRouteId(r.id)}
                      >
                        <div className="modal-route-card-head">
                          <strong>{r.label}</strong>
                          <span className="badge source-badge source-badge-route">
                            {r.sourceType}
                          </span>
                        </div>
                        <span className="muted">
                          {r.description || `id: ${r.id} • ${r.origin === 'custom' ? 'local' : r.authMode}`}
                        </span>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePlugRoute(r);
                          }}
                        >
                          <Plus size={13} /> Plugar no Dash
                        </button>
                      </div>
                    );
                  })}
                </div>

                {selectedRoute && (
                  <div className="modal-route-options-wrap">
                    <div className="modal-route-options">
                      <input
                        className="qve-title-input"
                        value={routeTitle}
                        onChange={(e) => setRouteTitle(e.target.value)}
                        placeholder={`Título opcional (padrão: ${selectedRoute.label})`}
                      />
                      {selectedRoute.authMode !== 'public' && (
                        <input
                          type="password"
                          className="qve-title-input"
                          value={routeToken}
                          onChange={(e) => setRouteToken(e.target.value)}
                          placeholder="Token JWT Bearer"
                        />
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          onClose();
                          onGoToRoutes();
                        }}
                      >
                        <ExternalLink size={12} /> Gerenciar rotas →
                      </button>
                    </div>
                    <PollIntervalPicker value={routeInterval} onChange={setRouteInterval} />
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {tab === 'text' && (
          <div className="modal-text-split">
            <div className="modal-text-left">
              <details className="examples-disclosure">
                <summary>Ver formato aceito</summary>
                <div className="examples-disclosure-body muted" style={{ fontSize: 11.5 }}>
                  <div><code>Item A: 40</code> / <code>Item B: 65</code> (simples)</div>
                  <div><code>series: S1, S2</code> + <code>Jan: 10 | 20</code> (multi-série)</div>
                  <div><code>Origem -&gt; Destino: 100</code> (Sankey)</div>
                  <div><code>A &gt; B: 10</code> (Treemap/Sunburst)</div>
                  <div>Separe vários gráficos com <code>---</code></div>
                </div>
              </details>
              <textarea
                className="text-editor modal-text-area"
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={'Cole seus dados em CSV, tabela Markdown ou formato simples.\nExemplo:\nJan: 120\nFev: 150\nMar: 190'}
                spellCheck={false}
                autoFocus
              />
              {previewError && <div className="error-banner">{previewError}</div>}
              <div className="modal-text-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleAddText}
                  disabled={adding || !rawText.trim()}
                >
                  <Plus size={15} /> {adding ? 'Adicionando...' : 'Adicionar ao Dash'}
                </button>
              </div>
            </div>

            <div className="modal-text-preview">
              <span className="muted">Prévia ao vivo</span>
              {previewSpec ? (
                <EChartView
                  option={previewSpec.option}
                  numberFormat={previewSpec.applied_style?.number_format}
                  height={230}
                />
              ) : (
                <div className="empty-card modal-preview-empty">
                  Cole seus dados ao lado para visualizar o gráfico aqui.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
