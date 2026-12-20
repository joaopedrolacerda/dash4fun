import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { RouteSummary } from '../api/types';
import {
  buildRouteYamlSnippet,
  createDefaultSource,
  type GcpService,
  type WidgetSource,
} from './DataSourceHelpers';

interface SourceConfigFormProps {
  source: WidgetSource;
  routes: RouteSummary[];
  onChange: (next: WidgetSource) => void;
  widgetId?: string;
}

const SOURCE_KINDS: { kind: WidgetSource['kind']; label: string }[] = [
  { kind: 'text', label: 'Texto' },
  { kind: 'route', label: 'Rota API' },
  { kind: 'http', label: 'HTTP / REST' },
  { kind: 'gcp', label: 'GCP' },
  { kind: 'mcp', label: 'MCP' },
];

export function SourceConfigForm({
  source,
  routes,
  onChange,
  widgetId = 'meu-widget',
}: SourceConfigFormProps) {
  const [showYaml, setShowYaml] = useState(false);
  const [copiedYaml, setCopiedYaml] = useState(false);

  const selectedRoute =
    source.kind === 'route' ? routes.find((r) => r.id === source.routeId) : undefined;
  const routeNeedsAuth = selectedRoute ? selectedRoute.auth_mode !== 'public' : false;

  const yamlSnippet =
    source.kind === 'http' || source.kind === 'gcp' || source.kind === 'mcp'
      ? buildRouteYamlSnippet(source, widgetId)
      : '';

  const handleCopyYaml = async () => {
    await navigator.clipboard.writeText(yamlSnippet);
    setCopiedYaml(true);
    window.setTimeout(() => setCopiedYaml(false), 1600);
  };

  return (
    <div className="source-config">
      <div className="source-kind-row">
        <span className="style-section-title">Base de dados</span>
        <div className="segmented">
          {SOURCE_KINDS.map((item) => (
            <button
              key={item.kind}
              type="button"
              className={`seg-btn ${source.kind === item.kind ? 'seg-btn-active' : ''}`}
              onClick={() => {
                if (source.kind !== item.kind) {
                  onChange(createDefaultSource(item.kind, routes[0]?.id));
                }
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {source.kind === 'route' && (
        <div className="source-form-grid">
          <label className="field field-wide">
            <span>Rota configurada (`routes.yaml`)</span>
            <select
              value={source.routeId}
              onChange={(e) => onChange({ ...source, routeId: e.target.value })}
            >
              {routes.length === 0 ? (
                <option value={source.routeId}>{source.routeId} (carregando...)</option>
              ) : (
                routes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.id} — {r.source_type} • {r.auth_mode} ({r.default_chart})
                  </option>
                ))
              )}
            </select>
          </label>
          {routeNeedsAuth && (
            <label className="field field-wide">
              <span>Token JWT (Bearer) — gere em &quot;Embed / Iframe&quot;</span>
              <input
                type="password"
                value={source.token ?? ''}
                onChange={(e) => onChange({ ...source, token: e.target.value })}
                placeholder="eyJhbGciOiJIUzI1NiJ9..."
              />
            </label>
          )}
        </div>
      )}

      {source.kind === 'http' && (
        <div className="source-form-grid">
          <label className="field field-wide">
            <span>URL da API (retornando JSON com CORS liberado)</span>
            <input
              value={source.url}
              onChange={(e) => onChange({ ...source, url: e.target.value })}
              placeholder="https://api.exemplo.com/v1/vendas"
            />
          </label>
          <label className="field">
            <span>Caminho do array (opcional)</span>
            <input
              value={source.itemsPath ?? ''}
              onChange={(e) => onChange({ ...source, itemsPath: e.target.value })}
              placeholder="ex: data.items"
            />
          </label>
          <label className="field">
            <span>Campo de rótulo</span>
            <input
              value={source.labelField}
              onChange={(e) => onChange({ ...source, labelField: e.target.value })}
              placeholder="name"
            />
          </label>
          <label className="field">
            <span>Campos de valor (vírgula p/ múltiplos)</span>
            <input
              value={source.valueFields}
              onChange={(e) => onChange({ ...source, valueFields: e.target.value })}
              placeholder="total, meta"
            />
          </label>
          <label className="field">
            <span>Header Authorization (opcional)</span>
            <input
              type="password"
              value={source.authHeader ?? ''}
              onChange={(e) => onChange({ ...source, authHeader: e.target.value })}
              placeholder="Bearer ..."
            />
          </label>
        </div>
      )}

      {source.kind === 'gcp' && (
        <div className="source-form-grid">
          <label className="field">
            <span>Serviço GCP</span>
            <select
              value={source.service}
              onChange={(e) => onChange({ ...source, service: e.target.value as GcpService })}
            >
              <option value="gcp-bigquery">BigQuery</option>
              <option value="gcp-firestore">Firestore</option>
              <option value="gcp-cloud-sql">Cloud SQL (Postgres/MySQL)</option>
              <option value="gcp-gcs">Cloud Storage (CSV/JSON)</option>
            </select>
          </label>
          <label className="field">
            <span>Conexão (ID do ambiente)</span>
            <input
              value={source.connection}
              onChange={(e) => onChange({ ...source, connection: e.target.value })}
              placeholder="bq-prod"
            />
          </label>
          <label className="field">
            <span>Campo de rótulo</span>
            <input
              value={source.labelField}
              onChange={(e) => onChange({ ...source, labelField: e.target.value })}
              placeholder="regiao"
            />
          </label>
          <label className="field">
            <span>Campos de valor</span>
            <input
              value={source.valueFields}
              onChange={(e) => onChange({ ...source, valueFields: e.target.value })}
              placeholder="total"
            />
          </label>
          <label className="field field-wide">
            <span>Query parametrizada / coleção / caminho no bucket</span>
            <textarea
              className="source-textarea"
              value={source.queryOrPath}
              onChange={(e) => onChange({ ...source, queryOrPath: e.target.value })}
            />
          </label>
          <div className="source-hint field-wide">
            Conector server-side especificado em <code>PRD-0002</code> (Fase 4). Enquanto isso, você
            pode informar dados de prévia abaixo e copiar o YAML pronto para{' '}
            <code>routes.yaml</code>.
          </div>
        </div>
      )}

      {source.kind === 'mcp' && (
        <div className="source-form-grid">
          <label className="field">
            <span>Servidor MCP</span>
            <input
              value={source.server}
              onChange={(e) => onChange({ ...source, server: e.target.value })}
              placeholder="analytics-mcp"
            />
          </label>
          <label className="field">
            <span>Tool / Resource</span>
            <input
              value={source.tool}
              onChange={(e) => onChange({ ...source, tool: e.target.value })}
              placeholder="get_monthly_summary"
            />
          </label>
          <label className="field">
            <span>Modo de leitura</span>
            <select
              value={source.mode}
              onChange={(e) =>
                onChange({
                  ...source,
                  mode: e.target.value as 'text-parser' | 'json-mapping',
                })
              }
            >
              <option value="text-parser">Texto (Parser determinístico)</option>
              <option value="json-mapping">JSON (Mapeamento de campos)</option>
            </select>
          </label>
          <label className="field">
            <span>Argumentos (JSON)</span>
            <input
              value={source.argsJson}
              onChange={(e) => onChange({ ...source, argsJson: e.target.value })}
              placeholder='{"team": "vendas"}'
            />
          </label>
          <div className="source-hint field-wide">
            Conector MCP especificado em <code>PRD-0002</code> (Fase 4). Copie o YAML abaixo para
            registrar em <code>routes.yaml</code>.
          </div>
        </div>
      )}

      {yamlSnippet && (
        <div className="yaml-preview-box">
          <div className="yaml-preview-head">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setShowYaml((v) => !v)}
            >
              {showYaml ? 'Ocultar YAML' : 'Ver YAML p/ routes.yaml'}
            </button>
            {showYaml && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopyYaml}>
                {copiedYaml ? <Check size={12} /> : <Copy size={12} />}
                {copiedYaml ? 'Copiado!' : 'Copiar YAML'}
              </button>
            )}
          </div>
          {showYaml && <pre className="json-panel-code">{yamlSnippet}</pre>}
        </div>
      )}
    </div>
  );
}
