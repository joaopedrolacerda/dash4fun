import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  FlaskConical,
  List,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import {
  fetchMongoCollections,
  fetchMongoStatus,
  fetchSecretsStatus,
  inspectMongoSource,
} from '../api/client';
import type {
  MongoInspectResponse,
  MongoQueryMode,
  MongoStatusResponse,
  SecretResolverStatusResponse,
} from '../api/types';
import type { WidgetSource } from './DataSourceHelpers';
import { PollIntervalPicker } from './HttpApiConfigForm';
import { upsertSemanticSourceFromInspect } from './SemanticCatalogStore';

export type MongoWidgetSource = Extract<WidgetSource, { kind: 'mongodb' }>;

export function parseMongoJsonFields(source: MongoWidgetSource): {
  filter?: Record<string, unknown>;
  pipeline?: Record<string, unknown>[];
  sort?: Record<string, unknown>;
} {
  if (source.mode === 'aggregate') {
    const rawPipe = source.pipelineJson?.trim() || '[]';
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawPipe);
    } catch {
      throw new Error('Pipeline JSON inválido. Use um array de estágios (ex: [{ "$group": ... }]).');
    }
    if (!Array.isArray(parsed)) {
      throw new Error('O pipeline de aggregation precisa ser um array JSON ([ ... ]).');
    }
    return { pipeline: parsed as Record<string, unknown>[] };
  }

  let filter: Record<string, unknown> = {};
  if (source.filterJson?.trim()) {
    try {
      const parsed = JSON.parse(source.filterJson.trim()) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Filtro MongoDB precisa ser um objeto JSON ({ ... }).');
      }
      filter = parsed as Record<string, unknown>;
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('Filtro MongoDB')) throw err;
      throw new Error('Filtro JSON inválido. Exemplo: { "status": "pago" } ou {}.');
    }
  }

  let sort: Record<string, unknown> | undefined;
  if (source.sortJson?.trim()) {
    try {
      const parsed = JSON.parse(source.sortJson.trim()) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Sort MongoDB precisa ser um objeto JSON (ex: { "total": -1 }).');
      }
      sort = parsed as Record<string, unknown>;
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('Sort MongoDB')) throw err;
      throw new Error('Sort JSON inválido. Exemplo: { "total": -1 }.');
    }
  }

  return { filter, sort };
}

interface MongoConfigFormProps {
  source: MongoWidgetSource;
  refreshIntervalSec: number;
  onChangeSource: (next: MongoWidgetSource) => void;
  onChangeInterval: (sec: number) => void;
  compact?: boolean;
}

export function MongoConfigForm({
  source,
  refreshIntervalSec,
  onChangeSource,
  onChangeInterval,
  compact = false,
}: MongoConfigFormProps) {
  const [status, setStatus] = useState<MongoStatusResponse | null>(null);
  const [secretStatus, setSecretStatus] = useState<SecretResolverStatusResponse | null>(null);
  const [devUri, setDevUri] = useState(''); // Somente memória local — nunca salvo no localStorage
  const [loadingList, setLoadingList] = useState(false);
  const [databases, setDatabases] = useState<string[]>([]);
  const [collections, setCollections] = useState<string[]>([]);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inspected, setInspected] = useState<MongoInspectResponse | null>(null);

  useEffect(() => {
    let active = true;
    fetchMongoStatus()
      .then((res) => {
        if (active) setStatus(res);
      })
      .catch(() => {
        // backend pode estar offline
      });
    fetchSecretsStatus()
      .then((res) => {
        if (active) setSecretStatus(res);
      })
      .catch(() => {
        // ignore
      });
    return () => {
      active = false;
    };
  }, []);

  const patch = (partial: Partial<MongoWidgetSource>) => {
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

  const handleListCollections = async () => {
    setLoadingList(true);
    setError(null);
    try {
      const res = await fetchMongoCollections({
        uri_env: source.uriEnv.trim() || 'MONGODB_URI',
        uri: devUri.trim() || undefined,
        database: source.database.trim() || undefined,
      });
      setDatabases(res.databases);
      setCollections(res.collections);
      if (!source.database.trim() && res.databases.length > 0) {
        patch({ database: res.databases[0] });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao listar bancos/coleções.');
    } finally {
      setLoadingList(false);
    }
  };

  const handleTestAndDetect = async () => {
    setTesting(true);
    setError(null);
    setInspected(null);
    try {
      const parsed = parseMongoJsonFields(source);
      const res = await inspectMongoSource({
        uri_env: source.uriEnv.trim() || 'MONGODB_URI',
        uri: devUri.trim() || undefined,
        database: source.database.trim(),
        collection: source.collection.trim(),
        mode: source.mode,
        filter: parsed.filter,
        pipeline: parsed.pipeline,
        sort: parsed.sort,
        limit: source.limit ?? 20,
      });
      setInspected(res);

      // Auto-indexa o schema detectado no catálogo semântico (nunca armazena devUri)
      upsertSemanticSourceFromInspect({
        label: `MongoDB: ${source.database.trim()}.${source.collection.trim()}`,
        source: {
          ...source,
          database: source.database.trim(),
          collection: source.collection.trim(),
        },
        stringFields: res.string_fields,
        numericFields: res.numeric_fields,
        defaultLimit: source.limit,
      });

      const allDetected = [...res.string_fields, ...res.numeric_fields];
      const nextPatch: Partial<MongoWidgetSource> = {};
      if (!source.labelField.trim() || !allDetected.includes(source.labelField.trim())) {
        nextPatch.labelField = res.suggested_label_field;
      }
      const validValues = activeValueFields.filter((f) => res.numeric_fields.includes(f));
      if (validValues.length === 0 && res.suggested_value_fields.length > 0) {
        nextPatch.valueFields = res.suggested_value_fields.join(', ');
      }
      if (Object.keys(nextPatch).length > 0) {
        patch(nextPatch);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao consultar MongoDB.');
    } finally {
      setTesting(false);
    }
  };

  const currentRef = source.uriEnv.trim() || 'MONGODB_URI';
  const hasKnownRef = Boolean(
    status?.env_vars.includes(currentRef) ||
      secretStatus?.available_refs.includes(currentRef) ||
      secretStatus?.available_refs.includes(`env://${currentRef}`) ||
      /^(azure-kv|gcp-sm|vault|file):\/\//i.test(currentRef),
  );

  return (
    <div className={`http-api-form ${compact ? 'http-api-form-compact' : ''}`}>
      <div className="mongo-env-bar">
        <span className={`mongo-status-pill ${hasKnownRef ? '' : 'mongo-status-warn'}`}>
          <ShieldCheck size={12} />
          {hasKnownRef
            ? `Ref '${currentRef}' pronta (SecretResolver: ${secretStatus?.default_provider ?? 'env'})`
            : 'Defina MONGODB_URI em backend/.env ou use azure-kv://, gcp-sm://, vault://, file://'}
        </span>
        {secretStatus && secretStatus.available_refs.length > 0 && (
          <div className="http-field-chips">
            {secretStatus.available_refs.slice(0, 6).map((refName) => (
              <button
                key={refName}
                type="button"
                className={`tpl-chip ${source.uriEnv === refName ? 'tpl-chip-active' : ''}`}
                onClick={() => patch({ uriEnv: refName })}
              >
                {refName}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="http-field-grid">
        <label className="field">
          <span>Ref. do segredo (uriEnv / SecretResolver)</span>
          <input
            value={source.uriEnv}
            onChange={(e) => patch({ uriEnv: e.target.value })}
            placeholder="MONGODB_URI ou azure-kv://mongo-uri"
            list="t2c-mongo-secret-refs"
          />
          <datalist id="t2c-mongo-secret-refs">
            {secretStatus?.available_refs.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </label>
        <label className="field">
          <span>Limite de documentos</span>
          <input
            type="number"
            min={1}
            max={500}
            value={source.limit ?? 50}
            onChange={(e) => {
              const n = Number(e.target.value);
              patch({ limit: Number.isFinite(n) && n > 0 ? Math.min(500, n) : 50 });
            }}
          />
        </label>
      </div>

      {status?.allow_direct_uri && (
        <label className="field">
          <span>URI temporária (opcional, apenas teste em dev — nunca salva no navegador)</span>
          <input
            type="password"
            value={devUri}
            onChange={(e) => setDevUri(e.target.value)}
            placeholder="mongodb://127.0.0.1:27017 (deixe vazio para usar backend/.env)"
          />
        </label>
      )}

      <div className="mongo-db-row">
        <label className="field">
          <span>Database</span>
          <input
            value={source.database}
            onChange={(e) => patch({ database: e.target.value })}
            placeholder="ex: loja"
            list="t2c-mongo-dbs"
          />
          <datalist id="t2c-mongo-dbs">
            {databases.map((db) => (
              <option key={db} value={db} />
            ))}
          </datalist>
        </label>
        <label className="field">
          <span>Collection</span>
          <input
            value={source.collection}
            onChange={(e) => patch({ collection: e.target.value })}
            placeholder="ex: vendas"
            list="t2c-mongo-cols"
          />
          <datalist id="t2c-mongo-cols">
            {collections.map((col) => (
              <option key={col} value={col} />
            ))}
          </datalist>
        </label>
        <button
          type="button"
          className="btn btn-secondary btn-sm http-test-btn"
          onClick={handleListCollections}
          disabled={loadingList}
          title="Listar bancos e coleções disponíveis"
        >
          {loadingList ? <Loader2 size={13} className="spin" /> : <List size={13} />}
          Listar
        </button>
      </div>

      {(databases.length > 0 || collections.length > 0) && (
        <div className="http-field-chips">
          {databases.slice(0, 6).map((db) => (
            <button
              key={`db-${db}`}
              type="button"
              className={`tpl-chip ${source.database === db ? 'tpl-chip-active' : ''}`}
              onClick={() => patch({ database: db })}
            >
              <Database size={10} /> {db}
            </button>
          ))}
          {collections.slice(0, 8).map((col) => (
            <button
              key={`col-${col}`}
              type="button"
              className={`tpl-chip ${source.collection === col ? 'tpl-chip-active' : ''}`}
              onClick={() => patch({ collection: col })}
            >
              {col}
            </button>
          ))}
        </div>
      )}

      <div className="http-form-head">
        <div className="segmented">
          <button
            type="button"
            className={`seg-btn ${source.mode === 'find' ? 'seg-btn-active' : ''}`}
            onClick={() => patch({ mode: 'find' as MongoQueryMode })}
          >
            Find (filtro)
          </button>
          <button
            type="button"
            className={`seg-btn ${source.mode === 'aggregate' ? 'seg-btn-active' : ''}`}
            onClick={() => patch({ mode: 'aggregate' as MongoQueryMode })}
          >
            Aggregate (pipeline)
          </button>
        </div>

        <button
          type="button"
          className="btn btn-secondary btn-sm http-test-btn"
          onClick={handleTestAndDetect}
          disabled={testing || !source.database.trim() || !source.collection.trim()}
        >
          {testing ? <Loader2 size={13} className="spin" /> : <FlaskConical size={13} />}
          {testing ? 'Testando...' : 'Testar & Detectar'}
        </button>
      </div>

      {source.mode === 'find' ? (
        <div className="http-field-grid">
          <label className="field http-field-span-2">
            <span>Filtro JSON (find)</span>
            <textarea
              className="text-editor mongo-query-textarea"
              value={source.filterJson ?? '{}'}
              onChange={(e) => patch({ filterJson: e.target.value })}
              placeholder='{}'
              spellCheck={false}
            />
          </label>
          <label className="field http-field-span-2">
            <span>Ordenação JSON opcional (sort)</span>
            <input
              value={source.sortJson ?? ''}
              onChange={(e) => patch({ sortJson: e.target.value })}
              placeholder='ex: { "total": -1 }'
              spellCheck={false}
            />
          </label>
        </div>
      ) : (
        <label className="field">
          <span>Pipeline JSON (aggregate — bloqueia $out/$merge/$where/$function)</span>
          <textarea
            className="text-editor mongo-query-textarea"
            value={source.pipelineJson ?? '[]'}
            onChange={(e) => patch({ pipelineJson: e.target.value })}
            placeholder='[{ "$group": { "_id": "$categoria", "total": { "$sum": "$valor" } } }]'
            spellCheck={false}
          />
        </label>
      )}

      {error && <div className="error-banner">{error}</div>}

      {inspected && (
        <div className="http-test-status">
          <div className="http-test-status-head">
            <CheckCircle2 size={13} />
            <strong>
              {inspected.item_count}{' '}
              {inspected.item_count === 1 ? 'documento encontrado' : 'documentos encontrados'}
            </strong>
          </div>

          {inspected.string_fields.length > 0 && (
            <div className="http-field-chips">
              <span className="muted">Rótulo:</span>
              {inspected.string_fields.slice(0, 8).map((f) => (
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

          {inspected.numeric_fields.length > 0 && (
            <div className="http-field-chips">
              <span className="muted">Valores:</span>
              {inspected.numeric_fields.slice(0, 8).map((f) => (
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
          <span>Campo de rótulo (labelField)</span>
          <input
            value={source.labelField}
            onChange={(e) => patch({ labelField: e.target.value })}
            placeholder="_id ou categoria"
          />
        </label>
        <label className="field">
          <span>Campos de valor (vírgula)</span>
          <input
            value={source.valueFields}
            onChange={(e) => patch({ valueFields: e.target.value })}
            placeholder="total ou vendas, meta"
          />
        </label>
      </div>

      <PollIntervalPicker value={refreshIntervalSec} onChange={onChangeInterval} />
    </div>
  );
}
