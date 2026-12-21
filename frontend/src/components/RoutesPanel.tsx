import { useState } from 'react';
import { Code2, Lock, Play, Plus, Trash2, Unlock, X } from 'lucide-react';
import type { RouteSummary } from '../api/types';
import type { CustomRouteRecord } from './CustomRoutesStore';
import { createDefaultSource, type WidgetSource } from './DataSourceHelpers';
import { SourceConfigForm } from './SourceConfigForm';

interface RoutesPanelProps {
  routes: RouteSummary[];
  customRoutes: CustomRouteRecord[];
  onSaveCustomRoute: (record: CustomRouteRecord) => void;
  onDeleteCustomRoute: (id: string) => void;
  onTestRoute: (route: RouteSummary) => void;
  onOpenEmbed: (route: RouteSummary) => void;
}

export function RoutesPanel({
  routes,
  customRoutes,
  onSaveCustomRoute,
  onDeleteCustomRoute,
  onTestRoute,
  onOpenEmbed,
}: RoutesPanelProps) {
  const [builderOpen, setBuilderOpen] = useState(false);
  const [routeId, setRouteId] = useState('');
  const [routeLabel, setRouteLabel] = useState('');
  const [routeDesc, setRouteDesc] = useState('');
  const [defaultChart, setDefaultChart] = useState('auto');
  const [routeTheme, setRouteTheme] = useState('dark');
  const [source, setSource] = useState<WidgetSource>(() => createDefaultSource('http'));
  const [formError, setFormError] = useState<string | null>(null);

  const handleSave = () => {
    const cleanId = routeId
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-');
    if (!cleanId) {
      setFormError('Informe um ID para a rota (ex: vendas-api).');
      return;
    }
    if (routes.some((r) => r.id === cleanId)) {
      setFormError(`Já existe uma rota no routes.yaml com id "${cleanId}".`);
      return;
    }
    setFormError(null);
    onSaveCustomRoute({
      id: cleanId,
      label: routeLabel.trim() || cleanId,
      description: routeDesc.trim() || undefined,
      source,
      defaultChart,
      theme: routeTheme,
      authMode: 'public',
    });
    setRouteId('');
    setRouteLabel('');
    setRouteDesc('');
    setSource(createDefaultSource('http'));
    setBuilderOpen(false);
  };

  return (
    <div className="routes-view">
      <div className="routes-top-bar">
        <div className="catalog-header" style={{ marginBottom: 0 }}>
          <h2>Rotas &amp; Bases Configuradas ({routes.length + customRoutes.length})</h2>
          <p className="muted">
            Configure aqui as conexões técnicas (<code>HTTP / REST</code>, <code>GCP</code>,{' '}
            <code>MCP</code> ou <code>routes.yaml</code>). Depois, no{' '}
            <strong>Dash Plug &amp; Play</strong>, basta selecionar a rota desejada!
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => setBuilderOpen((v) => !v)}
        >
          {builderOpen ? <X size={14} /> : <Plus size={14} />}
          {builderOpen ? 'Fechar Builder' : 'Nova Rota / Base'}
        </button>
      </div>

      {builderOpen && (
        <div className="panel route-builder-panel">
          <div className="panel-header">
            <h3>Configurar Nova Rota / Base</h3>
            <span className="badge badge-subtle">Disponível no Dash Plug &amp; Play</span>
          </div>

          <div className="source-form-grid">
            <label className="field">
              <span>ID da Rota (slug)</span>
              <input
                value={routeId}
                onChange={(e) => setRouteId(e.target.value)}
                placeholder="ex: vendas-bq"
              />
            </label>
            <label className="field">
              <span>Nome amigável (exibido no Dash)</span>
              <input
                value={routeLabel}
                onChange={(e) => setRouteLabel(e.target.value)}
                placeholder="ex: Vendas BigQuery"
              />
            </label>
            <label className="field">
              <span>Gráfico padrão</span>
              <select value={defaultChart} onChange={(e) => setDefaultChart(e.target.value)}>
                <option value="auto">Automático (Inferência)</option>
                <option value="bar">Barras Verticais</option>
                <option value="bar-horizontal">Barras Horizontais</option>
                <option value="line">Linha</option>
                <option value="area">Área</option>
                <option value="donut">Rosca (Donut)</option>
                <option value="pie">Pizza</option>
                <option value="sankey">Sankey (Fluxo)</option>
                <option value="treemap">Treemap</option>
                <option value="bullet">Bullet / Meta</option>
              </select>
            </label>
            <label className="field">
              <span>Tema</span>
              <select value={routeTheme} onChange={(e) => setRouteTheme(e.target.value)}>
                <option value="dark">Dark Studio</option>
                <option value="corporate">Corporativo</option>
                <option value="default">Padrão</option>
                <option value="minimal-print">Minimal Print</option>
              </select>
            </label>
            <label className="field field-wide">
              <span>Descrição (opcional)</span>
              <input
                value={routeDesc}
                onChange={(e) => setRouteDesc(e.target.value)}
                placeholder="Descreva que dados esta base fornece..."
              />
            </label>
          </div>

          <SourceConfigForm
            source={source}
            routes={routes}
            onChange={setSource}
            widgetId={routeId || 'nova-rota'}
          />

          {formError && <div className="error-banner">{formError}</div>}

          <div className="route-builder-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={handleSave}>
              <Plus size={14} /> Salvar Rota
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setBuilderOpen(false)}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {customRoutes.length > 0 && (
        <section className="catalog-section">
          <h3>
            Rotas Customizadas Locais <span className="badge badge-ok">{customRoutes.length}</span>
          </h3>
          <div className="routes-grid">
            {customRoutes.map((cr) => (
              <div key={cr.id} className="route-card">
                <div className="route-card-top">
                  <div className="route-title-row">
                    <span className="badge method-badge method-get">CUSTOM</span>
                    <code className="route-path">{cr.label}</code>
                  </div>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => onDeleteCustomRoute(cr.id)}
                    title="Remover rota customizada"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                {cr.description && <p className="route-desc">{cr.description}</p>}
                <div className="route-meta">
                  <span className="badge badge-subtle">id: {cr.id}</span>
                  <span className="badge badge-subtle">
                    source: {cr.source.kind === 'gcp' ? cr.source.service : cr.source.kind}
                  </span>
                  <span className="badge badge-subtle">chart: {cr.defaultChart}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="catalog-section">
        <h3>
          Rotas do Servidor (<code>backend/config/routes.yaml</code>){' '}
          <span className="badge badge-subtle">{routes.length}</span>
        </h3>
        {routes.length === 0 ? (
          <div className="empty-card">
            Nenhuma rota carregada. Certifique-se de que o backend Rust está ativo em{' '}
            <code>http://127.0.0.1:8080</code>.
          </div>
        ) : (
          <div className="routes-grid">
            {routes.map((route) => {
              const isProtected = route.auth_mode !== 'public';
              const isGet = route.method.toUpperCase() === 'GET';
              const isFutureConnector =
                route.source_type !== 'text' &&
                route.source_type !== 'mongodb' &&
                route.source_type !== 'http';
              return (
                <div key={route.id} className="route-card">
                  <div className="route-card-top">
                    <div className="route-title-row">
                      <span className={`badge method-badge method-${route.method.toLowerCase()}`}>
                        {route.method}
                      </span>
                      <code className="route-path">{route.path}</code>
                    </div>
                    <span className={`badge ${isProtected ? 'badge-warn' : 'badge-ok'}`}>
                      {isProtected ? <Lock size={11} /> : <Unlock size={11} />}
                      {route.auth_mode}
                    </span>
                  </div>

                  {route.description && <p className="route-desc">{route.description}</p>}

                  <div className="route-meta">
                    <span className="badge badge-subtle">source: {route.source_type}</span>
                    <span className="badge badge-subtle">chart: {route.default_chart}</span>
                    <span className="badge badge-subtle">theme: {route.theme}</span>
                    <span className="badge badge-subtle">format: {route.format}</span>
                  </div>

                  <div className="route-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => onTestRoute(route)}
                      disabled={!isGet || isProtected || isFutureConnector}
                    >
                      <Play size={13} /> Testar Rota
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => onOpenEmbed(route)}
                    >
                      <Code2 size={13} /> Embed / Token
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
