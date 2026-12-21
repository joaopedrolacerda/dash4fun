import { useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  Link2,
  Lock,
  RefreshCw,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import { isChatExample } from './DashboardsStore';
import { WidthPicker } from './CardLayoutControls';
import { EChartView } from './EChartView';
import type { ChartSpec } from '../api/types';
import type { SelectableRoute } from './CustomRoutesStore';
import type { DashboardWidget } from './DashBuilderView';
import { createDefaultSource, type WidgetSource } from './DataSourceHelpers';
import { HttpApiConfigForm, PollIntervalPicker } from './HttpApiConfigForm';
import { JsonPreviewPanel } from './JsonPreviewPanel';
import { MongoConfigForm, type MongoWidgetSource } from './MongoConfigForm';
import { QuickValueEditor } from './QuickValueEditor';
import { hasCustomStyle, StyleEditorPanel } from './StyleEditorPanel';
import { TransformPanel } from './TransformPanel';

type DrawerStep = 'source' | 'transform' | 'visual';
type ManualDataMode = 'table' | 'text' | 'api';
type ApiKind = 'http' | 'mongodb' | 'route';

interface WidgetEditorDrawerProps {
  widget: DashboardWidget;
  spec: ChartSpec | null;
  error?: string;
  onPreviewChart: (id: string) => Promise<ChartSpec>;
  routes: SelectableRoute[];
  lastUpdatedAt?: number;
  isRefreshing?: boolean;
  onPatchWidget: (patch: Partial<DashboardWidget>) => void;
  onRefreshRoute: () => void;
  onDeleteWidget: () => void;
  onGoToRoutes: () => void;
  onClose: () => void;
}

function formatSyncTime(epochMs?: number): string | null {
  if (!epochMs) return null;
  return new Date(epochMs).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function WidgetEditorDrawer({
  widget,
  spec,
  error,
  onPreviewChart,
  routes,
  lastUpdatedAt,
  isRefreshing = false,
  onPatchWidget,
  onRefreshRoute,
  onDeleteWidget,
  onGoToRoutes,
  onClose,
}: WidgetEditorDrawerProps) {
  const [step, setStep] = useState<DrawerStep>('source');
  const [manualMode, setManualMode] = useState<ManualDataMode>('table');
  const [apiKind, setApiKind] = useState<ApiKind>('http');
  const [draftHttp, setDraftHttp] = useState<Extract<WidgetSource, { kind: 'http' }>>(
    () => createDefaultSource('http') as Extract<WidgetSource, { kind: 'http' }>,
  );
  const [draftMongo, setDraftMongo] = useState<MongoWidgetSource>(
    () => createDefaultSource('mongodb') as MongoWidgetSource,
  );
  const [draftRouteId, setDraftRouteId] = useState<string>(routes[0]?.id ?? '');
  const [draftInterval, setDraftInterval] = useState<number>(30);

  const activeRouteId = widget.routeId ?? (widget.source?.kind === 'route' ? widget.source.routeId : undefined);
  const activeRoute = activeRouteId ? routes.find((r) => r.id === activeRouteId) : undefined;
  const activeHttpSource = !activeRouteId && widget.source?.kind === 'http' ? widget.source : undefined;
  const activeMongoSource = !activeRouteId && widget.source?.kind === 'mongodb' ? widget.source : undefined;
  const isApiConnected = Boolean(activeRouteId || activeHttpSource || activeMongoSource);
  const syncTimeLabel = formatSyncTime(lastUpdatedAt);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    setStep('source');
    setManualMode('table');
  }, [widget.id]);

  const badgeLabel = activeRoute
    ? `Rota: ${activeRoute.label}`
    : activeRouteId
      ? `Rota: ${activeRouteId}`
      : activeHttpSource
        ? 'HTTP API'
        : activeMongoSource
          ? `MongoDB: ${activeMongoSource.database}.${activeMongoSource.collection}`
          : isChatExample(widget) ? 'Exemplo do chat' : 'Manual';

  const handleDisconnectApi = () => {
    onPatchWidget({
      routeId: undefined,
      routeToken: undefined,
      source: undefined,
      refreshIntervalSec: undefined,
    });
    setManualMode('table');
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer-panel" onClick={(e) => e.stopPropagation()} aria-label="Editor do gráfico">
        <div className="drawer-header">
          <div className="drawer-title-wrap">
            <h3>{widget.title || spec?.title || spec?.chart_name || 'Editar Gráfico'}</h3>
            <span className={`badge source-badge ${isApiConnected ? 'source-badge-route' : 'source-badge-text'}`}>
              {badgeLabel}
            </span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="Fechar (Esc)">
            <X size={16} />
          </button>
        </div>

        <div className="stepper-bar" role="tablist" aria-label="Etapas do card">
          <button
            type="button"
            role="tab"
            aria-selected={step === 'source'}
            className={`step-btn ${step === 'source' ? 'step-btn-active' : ''}`}
            onClick={() => setStep('source')}
          >
            <span className="step-num">1</span>
            {isApiConnected ? 'API / Fonte' : 'Dados'}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={step === 'transform'}
            className={`step-btn ${step === 'transform' ? 'step-btn-active' : ''}`}
            onClick={() => setStep('transform')}
          >
            <span className="step-num">2</span>
            Tratar{widget.transforms && widget.transforms.length > 0 ? ` (${widget.transforms.length})` : ''}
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

        <div className="drawer-body">
          {error ? (
            <div className="error-banner" role="alert">{error}</div>
          ) : spec ? (
            <ChartChoices
              widget={widget}
              spec={spec}
              allowed={activeRoute?.allowedTypes}
              onPreview={onPreviewChart}
              onApply={(chartOverride) => onPatchWidget({ chartOverride })}
            />
          ) : <span className="muted">Verificando formatos compatíveis…</span>}
          {step === 'source' && (
            <>
              <div className="drawer-meta-grid">
                <label className="field">
                  <span>Título do card</span>
                  <input
                    value={widget.title ?? ''}
                    onChange={(e) => onPatchWidget({ title: e.target.value || undefined })}
                    placeholder={spec?.title || 'Auto-detectado'}
                  />
                </label>

                <div className="field">
                  <span>Largura no computador</span>
                  <WidthPicker widget={widget} onChange={onPatchWidget} />
                </div>
              </div>

              <div className="step-section-divider" />

              {isApiConnected ? (
                <>
                  <div className="readonly-banner">
                    <span>
                      <Lock size={13} />{' '}
                      {activeHttpSource ? (
                        <>{error ? 'Fonte' : 'Dados sincronizados via'} <strong>HTTP API</strong> (somente leitura)</>
                      ) : activeMongoSource ? (
                        <>
                          {error ? 'Fonte' : 'Dados sincronizados do'} <strong>MongoDB</strong> (
                          {activeMongoSource.database}.{activeMongoSource.collection}) (somente leitura)
                        </>
                      ) : (
                        <>
                          Dados sincronizados da rota{' '}
                          <strong>&quot;{activeRoute?.label ?? activeRouteId}&quot;</strong> (somente leitura)
                        </>
                      )}
                      {syncTimeLabel && <em className="sync-time-note"> • Última: {syncTimeLabel}</em>}
                    </span>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={onRefreshRoute}>
                      <RefreshCw size={12} className={isRefreshing ? 'spin' : ''} /> Atualizar
                    </button>
                  </div>

                  {activeHttpSource ? (
                    <HttpApiConfigForm
                      source={activeHttpSource}
                      refreshIntervalSec={widget.refreshIntervalSec ?? 0}
                      onChangeSource={(next) => onPatchWidget({ source: next, routeId: undefined })}
                      onChangeInterval={(sec) =>
                        onPatchWidget({ refreshIntervalSec: sec > 0 ? sec : undefined })
                      }
                      compact
                    />
                  ) : activeMongoSource ? (
                    <MongoConfigForm
                      source={activeMongoSource}
                      refreshIntervalSec={widget.refreshIntervalSec ?? 0}
                      onChangeSource={(next) => onPatchWidget({ source: next, routeId: undefined })}
                      onChangeInterval={(sec) =>
                        onPatchWidget({ refreshIntervalSec: sec > 0 ? sec : undefined })
                      }
                      compact
                    />
                  ) : (
                    <div className="drawer-route-controls">
                      <select
                        className="route-picker-select"
                        value={activeRouteId}
                        onChange={(e) => onPatchWidget({ routeId: e.target.value, source: undefined })}
                      >
                        {routes.map((r) => (
                          <option key={`${r.origin}-${r.id}`} value={r.id}>
                            {r.label} ({r.sourceType})
                          </option>
                        ))}
                      </select>

                      <PollIntervalPicker
                        value={widget.refreshIntervalSec ?? 0}
                        onChange={(sec) =>
                          onPatchWidget({ refreshIntervalSec: sec > 0 ? sec : undefined })
                        }
                      />

                      <button type="button" className="btn btn-ghost btn-sm" onClick={onGoToRoutes}>
                        <ExternalLink size={12} /> Gerenciar rotas →
                      </button>
                    </div>
                  )}

                  <div className="drawer-disconnect-row">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={handleDisconnectApi}
                    >
                      <Unlink size={12} /> Desconectar API (editar manualmente)
                    </button>
                  </div>

                  <details className="step-section-divider scale-details">
                    <summary>Ver JSON da API (somente leitura)</summary>
                    <JsonPreviewPanel
                      spec={spec}
                      sourceLabel={
                        activeHttpSource
                          ? 'HTTP API'
                          : activeMongoSource
                            ? `MongoDB: ${activeMongoSource.database}.${activeMongoSource.collection}`
                            : `API: ${activeRoute?.label ?? activeRouteId}`
                      }
                    />
                  </details>
                </>
              ) : (
                <>
                  <div className="submode-bar">
                    <span className="muted">Fonte de dados:</span>
                    <div className="segmented">
                      <button
                        type="button"
                        className={`seg-btn ${manualMode === 'table' ? 'seg-btn-active' : ''}`}
                        onClick={() => setManualMode('table')}
                      >
                        Tabela
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${manualMode === 'text' ? 'seg-btn-active' : ''}`}
                        onClick={() => setManualMode('text')}
                      >
                        Texto
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${manualMode === 'api' ? 'seg-btn-active' : ''}`}
                        onClick={() => setManualMode('api')}
                      >
                        API / Rota
                      </button>
                    </div>
                  </div>

                  {manualMode === 'table' && (
                    <QuickValueEditor
                      spec={spec}
                      currentText={widget.text}
                      defaultShowJsonFields={false}
                      jsonFieldMap={widget.jsonFields}
                      onChangeJsonFieldMap={(jsonFields) => onPatchWidget({ jsonFields })}
                      onChangeText={(nextText) => onPatchWidget({ text: nextText })}
                      onSwitchToText={() => setManualMode('text')}
                    />
                  )}

                  {manualMode === 'text' && (
                    <textarea
                      className="text-editor dash-inline-textarea"
                      value={widget.text}
                      onChange={(e) => onPatchWidget({ text: e.target.value })}
                    />
                  )}

                  {manualMode === 'api' && (
                    <div className="drawer-connect-api-box">
                      <div className="segmented">
                        <button
                          type="button"
                          className={`seg-btn ${apiKind === 'http' ? 'seg-btn-active' : ''}`}
                          onClick={() => setApiKind('http')}
                        >
                          URL HTTP direta
                        </button>
                        <button
                          type="button"
                          className={`seg-btn ${apiKind === 'mongodb' ? 'seg-btn-active' : ''}`}
                          onClick={() => setApiKind('mongodb')}
                        >
                          MongoDB
                        </button>
                        <button
                          type="button"
                          className={`seg-btn ${apiKind === 'route' ? 'seg-btn-active' : ''}`}
                          onClick={() => setApiKind('route')}
                        >
                          Rota salva ({routes.length})
                        </button>
                      </div>

                      {apiKind === 'http' ? (
                        <>
                          <HttpApiConfigForm
                            source={draftHttp}
                            refreshIntervalSec={draftInterval}
                            onChangeSource={setDraftHttp}
                            onChangeInterval={setDraftInterval}
                            compact
                          />
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={!draftHttp.url.trim()}
                            onClick={() =>
                              onPatchWidget({
                                source: { ...draftHttp },
                                routeId: undefined,
                                routeToken: undefined,
                                refreshIntervalSec: draftInterval > 0 ? draftInterval : undefined,
                              })
                            }
                          >
                            <Link2 size={13} /> Conectar API neste card
                          </button>
                        </>
                      ) : apiKind === 'mongodb' ? (
                        <>
                          <MongoConfigForm
                            source={draftMongo}
                            refreshIntervalSec={draftInterval}
                            onChangeSource={setDraftMongo}
                            onChangeInterval={setDraftInterval}
                            compact
                          />
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={!draftMongo.database.trim() || !draftMongo.collection.trim()}
                            onClick={() =>
                              onPatchWidget({
                                source: { ...draftMongo },
                                routeId: undefined,
                                routeToken: undefined,
                                refreshIntervalSec: draftInterval > 0 ? draftInterval : undefined,
                              })
                            }
                          >
                            <Link2 size={13} /> Conectar MongoDB neste card
                          </button>
                        </>
                      ) : routes.length === 0 ? (
                        <div className="empty-card">
                          Nenhuma rota salva ainda.
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={onGoToRoutes}
                          >
                            <ExternalLink size={12} /> Configurar Fontes &amp; Rotas →
                          </button>
                        </div>
                      ) : (
                        <div className="drawer-route-controls">
                          <select
                            className="route-picker-select"
                            value={draftRouteId || routes[0]?.id}
                            onChange={(e) => setDraftRouteId(e.target.value)}
                          >
                            {routes.map((r) => (
                              <option key={`${r.origin}-${r.id}`} value={r.id}>
                                {r.label} ({r.sourceType})
                              </option>
                            ))}
                          </select>
                          <PollIntervalPicker
                            value={draftInterval}
                            onChange={setDraftInterval}
                          />
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() =>
                              onPatchWidget({
                                routeId: draftRouteId || routes[0]?.id,
                                source: undefined,
                                refreshIntervalSec: draftInterval > 0 ? draftInterval : undefined,
                              })
                            }
                          >
                            <Link2 size={13} /> Conectar rota neste card
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {manualMode !== 'api' && (
                    <details className="step-section-divider scale-details">
                      <summary>Ver JSON (somente leitura)</summary>
                      <JsonPreviewPanel
                        spec={spec}
                        sourceLabel="Manual"
                        jsonFieldMap={widget.jsonFields}
                      />
                    </details>
                  )}
                </>
              )}
            </>
          )}

          {step === 'transform' && (
            <TransformPanel
              steps={widget.transforms ?? []}
              seriesNames={spec?.data.shape === 'series' ? spec.data.series.map((s) => s.name) : []}
              onChange={(nextTransforms) =>
                onPatchWidget({
                  transforms: nextTransforms.length > 0 ? nextTransforms : undefined,
                })
              }
            />
          )}

          {step === 'visual' && (
            <StyleEditorPanel
              style={widget.style ?? {}}
              resolvedTheme={spec?.resolved_theme}
              itemLabels={spec?.data.shape === 'series' ? spec.data.labels : []}
              chartType={spec?.chart_type}
              onChange={(nextStyle) =>
                onPatchWidget({
                  style: hasCustomStyle(nextStyle) ? nextStyle : undefined,
                })
              }
              onReset={() => onPatchWidget({ style: undefined })}
            />
          )}
        </div>

        <div className="drawer-footer">
          <button type="button" className="btn btn-danger btn-sm" onClick={onDeleteWidget}>
            <Trash2 size={13} /> Excluir card
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
            Concluir
          </button>
        </div>
      </aside>
    </div>
  );
}

function ChartChoices({ widget, spec, allowed, onPreview, onApply }: {
  widget: DashboardWidget;
  spec: ChartSpec;
  allowed?: string[];
  onPreview: (id: string) => Promise<ChartSpec>;
  onApply: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [trial, setTrial] = useState<ChartSpec | null>(null);
  const [pending, setPending] = useState('');
  const [failure, setFailure] = useState('');
  const request = useRef(0);
  const choices = spec.recommendations.filter((choice) =>
    !allowed?.length || allowed.includes(choice.chart_id),
  );
  // Keep the total visible alongside the top visual recommendations.
  const numberIndex = choices.findIndex((choice) => choice.chart_id === 'big-number');
  if (numberIndex > 3) choices.splice(3, 0, ...choices.splice(numberIndex, 1));
  const fallback = widget.chartOverride && widget.chartOverride !== spec.chart_type;

  const reset = () => {
    request.current++;
    setPending('');
    setTrial(null);
    setFailure('');
  };

  useEffect(() => {
    reset();
  }, [widget]);

  const preview = async (id: string) => {
    reset();
    if (id === spec.chart_type) return;
    const version = request.current;
    setPending(id);
    try {
      const result = await onPreview(id);
      if (version !== request.current) return;
      if (result.chart_type === id) setTrial(result);
      else setFailure('Os dados mudaram. Atualize o card para ver as novas opções.');
    } catch (err) {
      if (version === request.current) {
        setFailure(err instanceof Error ? err.message : 'Não foi possível gerar a prévia.');
      }
    } finally {
      if (version === request.current) setPending('');
    }
  };

  return (
    <section className="chart-choices">
      <strong>{spec.chart_name}</strong>
      {spec.diagnostics.parser_id === 'mongo_categories' && (
        <span className="muted">{spec.diagnostics.warnings[spec.diagnostics.warnings.length - 1]}</span>
      )}
      {fallback && (
        <span className="muted" role="status">
          {widget.chartOverride === 'scatter' ? 'Dispersão' : widget.chartOverride} não aceita estes dados.
          Usamos uma opção compatível.
        </span>
      )}
      <div className="drawer-chart-chips">
        {(expanded ? choices : choices.slice(0, 4)).map((choice) => {
          const selected = choice.chart_id === (pending || trial?.chart_type || spec.chart_type);
          return (
            <button key={choice.chart_id} type="button" aria-pressed={selected}
              className={`tpl-chip ${selected ? 'tpl-chip-active' : ''}`}
              title={choice.reason} onClick={() => void preview(choice.chart_id)}>
              {choice.name}
            </button>
          );
        })}
        {choices.length > 4 && (
          <button type="button" className="tpl-chip" aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Ver menos' : `+ ${choices.length - 4} opções`}
          </button>
        )}
      </div>
      {(trial ?? spec).chart_type === 'big-number' && spec.data.shape === 'series' && (
        <small className="muted">Soma da série após os filtros.</small>
      )}
      {expanded && spec.data.shape === 'series' && spec.data.series.length > 1 && (
        <small className="muted">Para usar Big Number, selecione um único campo de valor na fonte.</small>
      )}
      {pending && <span role="status">Testando com seus dados…</span>}
      {failure && <span role="alert">{failure}</span>}
      {trial ? (
        <>
          <EChartView option={trial.option} height={210} numberFormat={trial.applied_style?.number_format} />
          <div className="drawer-chart-chips">
            <button className="btn btn-primary btn-sm" onClick={() => onApply(trial.chart_type)}>
              Aplicar {trial.chart_name}
            </button>
            <button className="btn btn-secondary btn-sm" onClick={reset}>Cancelar</button>
          </div>
        </>
      ) : fallback && !pending ? (
        <button className="btn btn-secondary btn-sm" onClick={() => onApply(spec.chart_type)}>
          Manter {spec.chart_name}
        </button>
      ) : null}
    </section>
  );
}
