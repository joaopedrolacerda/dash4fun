import { useEffect, useState } from 'react';
import {
  ExternalLink,
  Link2,
  Lock,
  RefreshCw,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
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
          ? `MongoDB: ${activeMongoSource.collection || activeMongoSource.database || 'db'}`
          : 'Manual';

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
                  <span>Largura</span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={`seg-btn ${widget.span === 1 ? 'seg-btn-active' : ''}`}
                      onClick={() => onPatchWidget({ span: 1 })}
                    >
                      1 col
                    </button>
                    <button
                      type="button"
                      className={`seg-btn ${widget.span === 2 ? 'seg-btn-active' : ''}`}
                      onClick={() => onPatchWidget({ span: 2 })}
                    >
                      2 cols
                    </button>
                  </div>
                </div>
              </div>

              {spec && spec.recommendations.length > 0 && (
                <div className="field">
                  <span>Tipo de gráfico</span>
                  <div className="drawer-chart-chips">
                    {spec.recommendations.slice(0, 8).map((rec) => (
                      <button
                        key={rec.chart_id}
                        type="button"
                        className={`tpl-chip ${spec.chart_type === rec.chart_id ? 'tpl-chip-active' : ''}`}
                        onClick={() => onPatchWidget({ chartOverride: rec.chart_id })}
                      >
                        {rec.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="step-section-divider" />

              {isApiConnected ? (
                <>
                  <div className="readonly-banner">
                    <span>
                      <Lock size={13} />{' '}
                      {activeHttpSource ? (
                        <>Dados sincronizados via <strong>HTTP API</strong> (somente leitura)</>
                      ) : activeMongoSource ? (
                        <>
                          Dados sincronizados do <strong>MongoDB</strong> (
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
