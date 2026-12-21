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
  { kind: 'mongodb', label: 'MongoDB' },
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
    source.kind === 'http' ||
    source.kind === 'mongodb' ||
    source.kind === 'gcp' ||
    source.kind === 'mcp'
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
            <span>URL da API (executada via proxy seguro no backend)</span>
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
            <span>Ref. do segredo (SecretResolver)</span>
            <input
              value={source.authSecretRef ?? ''}
              onChange={(e) => onChange({ ...source, authSecretRef: e.target.value || undefined })}
              placeholder="env://API_TOKEN ou azure-kv://..."
            />
          </label>
          <label className="field">
            <span>Header HTTP</span>
            <input
              value={source.authHeaderName ?? 'Authorization'}
              onChange={(e) => onChange({ ...source, authHeaderName: e.target.value || 'Authorization' })}
              placeholder="Authorization ou X-API-Key"
            />
          </label>
          <label className="field">
            <span>Esquema</span>
            <select
              value={source.authScheme ?? 'Bearer'}
              onChange={(e) =>
                onChange({ ...source, authScheme: e.target.value as 'Bearer' | 'Basic' | 'Raw' })
              }
            >
              <option value="Bearer">Bearer</option>
              <option value="Basic">Basic</option>
              <option value="Raw">Raw</option>
            </select>
          </label>
          <div className="source-hint field-wide">
            As chaves reais <strong>nunca</strong> ficam no navegador nem no YAML — o backend resolve{' '}
            <code>env://</code>, <code>file://</code>, <code>azure-kv://</code>,{' '}
            <code>gcp-sm://</code> ou <code>vault://</code> com cache e proteção anti-SSRF.
          </div>
        </div>
      )}

      {source.kind === 'mongodb' && (
        <div className="source-form-grid">
          <label className="field">
            <span>Variável de ambiente (uri_env)</span>
            <input
              value={source.uriEnv}
              onChange={(e) => onChange({ ...source, uriEnv: e.target.value })}
              placeholder="MONGODB_URI"
            />
          </label>
          <label className="field">
            <span>Modo</span>
            <select
              value={source.mode}
              onChange={(e) =>
                onChange({ ...source, mode: e.target.value as 'find' | 'aggregate' })
              }
            >
              <option value="find">Find (filtro)</option>
              <option value="aggregate">Aggregate (pipeline)</option>
            </select>
          </label>
          <label className="field">
            <span>Database</span>
            <input
              value={source.database}
              onChange={(e) => onChange({ ...source, database: e.target.value })}
              placeholder="loja"
            />
          </label>
          <label className="field">
            <span>Collection</span>
            <input
              value={source.collection}
              onChange={(e) => onChange({ ...source, collection: e.target.value })}
              placeholder="vendas"
            />
          </label>
          <label className="field">
            <span>Campo de rótulo</span>
            <input
              value={source.labelField}
              onChange={(e) => onChange({ ...source, labelField: e.target.value })}
              placeholder="_id"
            />
          </label>
          <label className="field">
            <span>Campos de valor (vírgula)</span>
            <input
              value={source.valueFields}
              onChange={(e) => onChange({ ...source, valueFields: e.target.value })}
              placeholder="total"
            />
          </label>
          <label className="field field-wide">
            <span>{source.mode === 'aggregate' ? 'Pipeline JSON' : 'Filtro JSON'}</span>
            <textarea
              className="source-textarea"
              value={source.mode === 'aggregate' ? (source.pipelineJson ?? '[]') : (source.filterJson ?? '{}')}
              onChange={(e) =>
                onChange(
                  source.mode === 'aggregate'
                    ? { ...source, pipelineJson: e.target.value }
                    : { ...source, filterJson: e.target.value },
                )
              }
            />
          </label>
          <div className="source-hint field-wide">
            Conector nativo <strong>somente leitura</strong> ativo no backend Rust. Defina{' '}
            <code>{source.uriEnv || 'MONGODB_URI'}</code> em <code>backend/.env</code> (nunca
            coloque senhas no YAML).
          </div>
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
