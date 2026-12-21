import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FlaskConical,
  KeyRound,
  Loader2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { fetchSecretsStatus, inspectHttpSourceProxy } from '../api/client';
import type { HttpAuthScheme, SecretResolverStatusResponse } from '../api/types';
import {
  fetchHttpSourceJson,
  inspectJsonPayloadFields,
  POLL_INTERVAL_OPTIONS,
  SAMPLE_PUBLIC_HTTP_SOURCE,
  type HttpMethod,
  type InspectedJsonFields,
  type WidgetSource,
} from './DataSourceHelpers';
import { upsertSemanticSourceFromInspect } from './SemanticCatalogStore';

interface PollIntervalPickerProps {
  value: number;
  onChange: (sec: number) => void;
  label?: string;
}

export function PollIntervalPicker({
  value,
  onChange,
  label = 'Atualização automática (polling)',
}: PollIntervalPickerProps) {
  return (
    <div className="poll-picker">
      <span className="poll-picker-label">
        <Clock size={12} /> {label}
      </span>
      <div className="poll-chip-row" role="group" aria-label={label}>
        {POLL_INTERVAL_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            className={`tpl-chip ${value === opt.value ? 'tpl-chip-active' : ''}`}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

interface HttpApiConfigFormProps {
  source: Extract<WidgetSource, { kind: 'http' }>;
  refreshIntervalSec: number;
  onChangeSource: (next: Extract<WidgetSource, { kind: 'http' }>) => void;
  onChangeInterval: (sec: number) => void;
  compact?: boolean;
}

export function HttpApiConfigForm({
  source,
  refreshIntervalSec,
  onChangeSource,
  onChangeInterval,
  compact = false,
}: HttpApiConfigFormProps) {
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [inspected, setInspected] = useState<InspectedJsonFields | null>(null);
  const [secretStatus, setSecretStatus] = useState<SecretResolverStatusResponse | null>(null);

  const executionMode: 'proxy' | 'browser' =
    source.executionMode ?? (source.authHeader && !source.authSecretRef ? 'browser' : 'proxy');

  useEffect(() => {
    let active = true;
    fetchSecretsStatus()
      .then((res) => {
        if (active) setSecretStatus(res);
      })
      .catch(() => {
        // backend pode estar offline
      });
    return () => {
      active = false;
    };
  }, []);

  const patch = (partial: Partial<Extract<WidgetSource, { kind: 'http' }>>) => {
    onChangeSource({ ...source, ...partial });
  };

  const activeValueFields = source.valueFields
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const toggleValueField = (field: string) => {
    const exists = activeValueFields.includes(field);
    if (exists) {
      if (activeValueFields.length <= 1) return;
      patch({ valueFields: activeValueFields.filter((f) => f !== field).join(', ') });
    } else {
      patch({ valueFields: [...activeValueFields, field].join(', ') });
    }
  };

  const handleTestAndDetect = async () => {
    setTesting(true);
    setTestError(null);
    setInspected(null);
    try {
      let info: InspectedJsonFields;
      if (executionMode === 'proxy') {
        let parsedBody: Record<string, unknown> | undefined;
        if (source.method === 'POST' && source.bodyJson?.trim()) {
          try {
            parsedBody = JSON.parse(source.bodyJson.trim()) as Record<string, unknown>;
          } catch {
            throw new Error('Body JSON inválido.');
          }
        }
        const res = await inspectHttpSourceProxy({
          url: source.url.trim(),
          method: source.method ?? 'GET',
          body: parsedBody,
          items_path: source.itemsPath?.trim() || undefined,
          auth_secret_ref: source.authSecretRef?.trim() || undefined,
          auth_header_name: source.authHeaderName?.trim() || 'Authorization',
          auth_scheme: source.authScheme ?? 'Bearer',
        });
        info = {
          arrayPath: res.array_path,
          itemCount: res.item_count,
          stringFields: res.string_fields,
          numericFields: res.numeric_fields,
          suggestedLabelField: res.suggested_label_field,
          suggestedValueFields: res.suggested_value_fields[0] ?? 'value',
        };
      } else {
        const payload = await fetchHttpSourceJson(source);
        info = inspectJsonPayloadFields(payload, source.itemsPath);
      }

      setInspected(info);

      // Auto-indexa os campos da API no catálogo semântico para o builder NL
      if (source.url.trim()) {
        let hostLabel = source.url.trim();
        try {
          const u = new URL(source.url.trim());
          hostLabel = `${u.host}${u.pathname === '/' ? '' : u.pathname}`;
        } catch {
          // keep raw
        }
        upsertSemanticSourceFromInspect({
          label: `API: ${hostLabel}`,
          source: {
            ...source,
            itemsPath: source.itemsPath?.trim() || info.arrayPath,
          },
          stringFields: info.stringFields,
          numericFields: info.numericFields,
        });
      }

      const allDetected = [...info.stringFields, ...info.numericFields];
      const nextPatch: Partial<Extract<WidgetSource, { kind: 'http' }>> = {};

      if (!source.itemsPath?.trim() && info.arrayPath) {
        nextPatch.itemsPath = info.arrayPath;
      }
      if (!source.labelField.trim() || !allDetected.includes(source.labelField.trim())) {
        nextPatch.labelField = info.suggestedLabelField;
      }
      const validValues = activeValueFields.filter((f) => info.numericFields.includes(f));
      if (validValues.length === 0) {
        nextPatch.valueFields = info.suggestedValueFields;
      }
      if (Object.keys(nextPatch).length > 0) {
        patch(nextPatch);
      }
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Erro ao testar a API.');
    } finally {
      setTesting(false);
    }
  };

  const configuredProviders =
    secretStatus?.providers.filter((p) => p.configured).map((p) => p.id) ?? [];

  return (
    <div className={`http-api-form ${compact ? 'http-api-form-compact' : ''}`}>
      <div className="http-form-head">
        <div className="segmented">
          <button
            type="button"
            className={`seg-btn ${executionMode === 'proxy' ? 'seg-btn-active' : ''}`}
            onClick={() => patch({ executionMode: 'proxy' })}
          >
            Backend Seguro (Sem CORS)
          </button>
          <button
            type="button"
            className={`seg-btn ${executionMode === 'browser' ? 'seg-btn-active' : ''}`}
            onClick={() => patch({ executionMode: 'browser' })}
          >
            Navegador (Pública)
          </button>
        </div>

        <button
          type="button"
          className="tpl-chip"
          onClick={() => {
            setTestError(null);
            setInspected(null);
            onChangeSource({
              ...SAMPLE_PUBLIC_HTTP_SOURCE,
              executionMode,
              authHeaderName: 'Authorization',
              authScheme: 'Bearer',
            });
          }}
        >
          <Sparkles size={11} /> API de exemplo
        </button>
      </div>

      {executionMode === 'proxy' && secretStatus && (
        <div className="mongo-env-bar">
          <span className="mongo-status-pill">
            <ShieldCheck size={12} />
            SecretResolver: <strong>{secretStatus.default_provider}</strong> • ativos:{' '}
            {configuredProviders.join(', ') || 'env'}
          </span>
        </div>
      )}

      <div className="http-url-row">
        <select
          className="dash-chart-select http-method-select"
          value={source.method ?? 'GET'}
          onChange={(e) => patch({ method: e.target.value as HttpMethod })}
          aria-label="Método HTTP"
        >
          <option value="GET">GET</option>
          <option value="POST">POST</option>
        </select>
        <input
          className="qve-title-input"
          value={source.url}
          onChange={(e) => patch({ url: e.target.value })}
          placeholder="https://api.exemplo.com/dados"
          spellCheck={false}
        />
      </div>

      {source.method === 'POST' && (
        <label className="field">
          <span>Body JSON (opcional)</span>
          <textarea
            className="text-editor http-body-textarea"
            value={source.bodyJson ?? ''}
            onChange={(e) => patch({ bodyJson: e.target.value })}
            placeholder='{"period": "30d"}'
            spellCheck={false}
          />
        </label>
      )}

      {executionMode === 'proxy' ? (
        <>
          <div className="http-auth-test-row">
            <input
              className="qve-title-input"
              value={source.authSecretRef ?? ''}
              onChange={(e) => patch({ authSecretRef: e.target.value || undefined })}
              placeholder="Ref. do segredo opcional (ex: env://API_TOKEN, azure-kv://..., gcp-sm://...)"
              list="t2c-secret-refs"
            />
            <datalist id="t2c-secret-refs">
              {secretStatus?.available_refs.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
            <button
              type="button"
              className="btn btn-secondary btn-sm http-test-btn"
              onClick={handleTestAndDetect}
              disabled={testing || !source.url.trim()}
            >
              {testing ? <Loader2 size={13} className="spin" /> : <FlaskConical size={13} />}
              {testing ? 'Testando...' : 'Testar & Detectar'}
            </button>
          </div>

          {source.authSecretRef?.trim() && (
            <div className="http-field-grid">
              <label className="field">
                <span>Header HTTP</span>
                <input
                  value={source.authHeaderName ?? 'Authorization'}
                  onChange={(e) => patch({ authHeaderName: e.target.value || 'Authorization' })}
                  placeholder="Authorization ou X-API-Key"
                />
              </label>
              <label className="field">
                <span>Esquema</span>
                <select
                  value={source.authScheme ?? 'Bearer'}
                  onChange={(e) => patch({ authScheme: e.target.value as HttpAuthScheme })}
                >
                  <option value="Bearer">Bearer &lt;token&gt;</option>
                  <option value="Basic">Basic &lt;base64&gt;</option>
                  <option value="Raw">Raw (valor puro)</option>
                </select>
              </label>
            </div>
          )}

          {secretStatus && secretStatus.available_refs.length > 0 && (
            <div className="http-field-chips">
              <span className="muted">
                <KeyRound size={11} /> Refs:
              </span>
              {secretStatus.available_refs.slice(0, 6).map((refName) => (
                <button
                  key={refName}
                  type="button"
                  className={`tpl-chip ${source.authSecretRef === refName ? 'tpl-chip-active' : ''}`}
                  onClick={() => patch({ authSecretRef: refName })}
                >
                  {refName}
                </button>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="http-auth-test-row">
          <input
            type="password"
            className="qve-title-input"
            value={source.authHeader ?? ''}
            onChange={(e) => patch({ authHeader: e.target.value || undefined })}
            placeholder="Apenas API pública / dev (não use chaves de prod no navegador)"
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm http-test-btn"
            onClick={handleTestAndDetect}
            disabled={testing || !source.url.trim()}
          >
            {testing ? <Loader2 size={13} className="spin" /> : <FlaskConical size={13} />}
            {testing ? 'Testando...' : 'Testar & Detectar'}
          </button>
        </div>
      )}

      {testError && <div className="error-banner">{testError}</div>}

      {inspected && (
        <div className="http-test-status">
          <div className="http-test-status-head">
            <CheckCircle2 size={13} />
            <strong>
              {inspected.itemCount}{' '}
              {inspected.itemCount === 1 ? 'item encontrado' : 'itens encontrados'}
            </strong>
            <span className="muted">
              array: <code>{inspected.arrayPath || 'raiz []'}</code>
            </span>
          </div>

          {inspected.stringFields.length > 0 && (
            <div className="http-field-chips">
              <span className="muted">Rótulo:</span>
              {inspected.stringFields.slice(0, 8).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`tpl-chip ${source.labelField.trim() === f ? 'tpl-chip-active' : ''}`}
                  onClick={() => patch({ labelField: f })}
                >
                  {f}
                </button>
              ))}
            </div>
          )}

          {inspected.numericFields.length > 0 && (
            <div className="http-field-chips">
              <span className="muted">Valores:</span>
              {inspected.numericFields.slice(0, 8).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`tpl-chip ${activeValueFields.includes(f) ? 'tpl-chip-active' : ''}`}
                  onClick={() => toggleValueField(f)}
                >
                  {f}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="http-field-grid">
        <label className="field">
          <span>Caminho do array (itemsPath)</span>
          <input
            value={source.itemsPath ?? ''}
            onChange={(e) => patch({ itemsPath: e.target.value })}
            placeholder="vazio = raiz, ou ex: data.items"
          />
        </label>
        <label className="field">
          <span>Campo de rótulo (labelField)</span>
          <input
            value={source.labelField}
            onChange={(e) => patch({ labelField: e.target.value })}
            placeholder="ex: title ou nome"
          />
        </label>
        <label className="field http-field-span-2">
          <span>Campos de valor (vírgula para multi-série)</span>
          <input
            value={source.valueFields}
            onChange={(e) => patch({ valueFields: e.target.value })}
            placeholder="ex: price ou vendas, meta"
          />
        </label>
      </div>

      <PollIntervalPicker value={refreshIntervalSec} onChange={onChangeInterval} />
    </div>
  );
}
