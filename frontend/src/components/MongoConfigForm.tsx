import { useEffect, useRef, useState } from 'react';
import {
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
import {
  expandMongoLists,
  parseMongoJsonFields,
  type MongoWidgetSource,
} from './DataSourceHelpers';
import { MongoFieldPicker } from './MongoFieldPicker';
import { PollIntervalPicker } from './HttpApiConfigForm';
import { loadSemanticCatalog } from './SemanticCatalogStore';
import { collectDatabases, databaseKey, saveDatabase, type MongoDatabase } from './MongoDatabaseStore';

export type { MongoWidgetSource };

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
  const [dbFilter, setDbFilter] = useState('');
  const [colFilter, setColFilter] = useState('');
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

  const savedBases = collectDatabases(loadSemanticCatalog());
  const pendingList = useRef<AbortController | null>(null);
  useEffect(() => () => pendingList.current?.abort(), []);

  const handleListCollections = async (base?: MongoDatabase) => {
    pendingList.current?.abort();
    const controller = new AbortController();
    pendingList.current = controller;
    setCollections([]);
    setLoadingList(true);
    setError(null);
    const targetDb = base?.database ?? (source.database.trim() || undefined);
    try {
      const res = await fetchMongoCollections({
        uri_env: (base ?? source).uriEnv.trim() || 'MONGODB_URI',
        uri: devUri.trim() || undefined,
        database: targetDb,
      }, controller.signal);
      if (controller.signal.aborted) return;
      setDatabases(res.databases);
      setCollections(targetDb ? res.collections : []);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Erro ao listar bancos/coleções.');
    } finally {
      if (!controller.signal.aborted) setLoadingList(false);
    }
  };

  const handleSelectDatabase = (db: string) => {
    if (db !== source.database) {
      patch({ database: db, collection: '' });
      setColFilter('');
      void handleListCollections({ database: db, uriEnv: source.uriEnv });
    }
  };

  const filteredDatabases = dbFilter.trim()
    ? databases.filter((db) => db.toLowerCase().includes(dbFilter.trim().toLowerCase()))
    : databases;

  const filteredCollections = colFilter.trim()
    ? collections.filter((col) => col.toLowerCase().includes(colFilter.trim().toLowerCase()))
    : collections;

  const [confirmedUri, setConfirmedUri] = useState('');
  const [expansion, setExpansion] = useState<{ original: MongoWidgetSource; applied: MongoWidgetSource } | null>(null);
  const [listPaths, setListPaths] = useState<string[]>([]);
  const currentList = listPaths[listPaths.length - 1];
  const [retry, setRetry] = useState(0);
  const [inspectionError, setInspectionError] = useState('');
  const { uriEnv, database, collection, mode, filterJson, pipelineJson, sortJson, limit } = source;

  useEffect(() => {
    setListPaths((paths) => paths.length ? [] : paths);
  }, [uriEnv, database, collection, mode, filterJson, sortJson, pipelineJson, devUri]);

  // Changing the selected columns must not re-run the database query.
  useEffect(() => {
    setInspected(null);
    setInspectionError('');
    setTesting(false);
    if (!database.trim() || !collection.trim() || confirmedUri !== devUri) return;
    const controller = new AbortController();
    const { signal } = controller;
    const inspect = async () => {
      setTesting(true);
      try {
        const preview = expandMongoLists(source, listPaths);
        const query = parseMongoJsonFields(preview);
        const result = await inspectMongoSource({
          uri_env: uriEnv.trim() || 'MONGODB_URI',
          uri: devUri.trim() || undefined,
          database: database.trim(),
          collection: collection.trim(),
          mode: preview.mode,
          ...query,
          limit: limit ?? (mode === 'find' ? 50 : 200),
        }, signal);
        if (signal.aborted) return;
        if (!result.fields) throw new Error('Atualize a API para listar os campos do MongoDB.');
        setInspected(result);
      } catch (err) {
        if (!signal.aborted) setInspectionError(err instanceof Error ? err.message : 'Erro ao buscar campos.');
      } finally {
        if (!signal.aborted) setTesting(false);
      }
    };
    const timer = window.setTimeout(inspect, 650);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [uriEnv, database, collection, mode, filterJson, pipelineJson, sortJson, limit, devUri, confirmedUri, retry, listPaths]);

  const selectFields = (fields: Partial<MongoWidgetSource>) => {
    if (!inspected) return;
    const next = { ...expandMongoLists(source, listPaths), ...fields };
    if (listPaths.length) setExpansion({ original: source, applied: next });
    setListPaths([]);
    if (!devUri.trim()) {
      try {
        saveDatabase(next);
      } catch {
        setError('Não foi possível salvar a base no navegador.');
      }
    }
    onChangeSource(next);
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
            onChange={(e) => {
              setConfirmedUri('');
              setDevUri(e.target.value);
            }}
            placeholder="mongodb://127.0.0.1:27017 (deixe vazio para usar backend/.env)"
          />
        </label>
      )}

      {!devUri && savedBases.length > 0 && (
        <label className="field">
          <span>Bases salvas</span>
          <select value={savedBases.some((base) => databaseKey(base) === databaseKey(source)) ? databaseKey(source) : ''}
            onChange={(event) => {
              const base = savedBases.find((item) => databaseKey(item) === event.target.value);
              if (!base) return;
              setDatabases([]);
              setColFilter('');
              patch({ ...base, collection: '', mode: 'find', filterJson: '{}', sortJson: '',
                pipelineJson: '', labelField: '', valueFields: '' });
              void handleListCollections(base);
            }}>
            <option value="" disabled>Escolha uma base</option>
            {savedBases.map((base) => <option key={databaseKey(base)} value={databaseKey(base)}>
              {base.database} · {base.uriEnv}
            </option>)}
          </select>
        </label>
      )}
      <div className="mongo-db-row">
        <label className="field">
          <span>Database</span>
          <input
            value={source.database}
            onChange={(e) => {
              pendingList.current?.abort();
              setCollections([]);
              setLoadingList(false);
              patch({ database: e.target.value, collection: '' });
            }}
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
          onClick={() => void handleListCollections()}
          disabled={loadingList}
          title="Listar bancos e coleções disponíveis"
        >
          {loadingList ? <Loader2 size={13} className="spin" /> : <List size={13} />}
          Listar
        </button>
      </div>

      {(databases.length > 0 || collections.length > 0) && (
        <div className="mongo-picker-box">
          {databases.length > 0 && (
            <div className="mongo-picker-section">
              <div className="mongo-picker-head">
                <span className="muted">
                  <Database size={11} /> Bancos ({databases.length})
                </span>
                {databases.length > 6 && (
                  <input
                    className="mongo-picker-filter"
                    value={dbFilter}
                    onChange={(e) => setDbFilter(e.target.value)}
                    placeholder="Filtrar banco..."
                  />
                )}
              </div>
              <div className="mongo-chip-scroll">
                {filteredDatabases.map((db) => (
                  <button
                    key={`db-${db}`}
                    type="button"
                    className={`tpl-chip ${source.database === db ? 'tpl-chip-active' : ''}`}
                    onClick={() => handleSelectDatabase(db)}
                    title={db}
                  >
                    <Database size={10} /> {db}
                  </button>
                ))}
              </div>
            </div>
          )}

          {collections.length > 0 && (
            <div className="mongo-picker-section">
              <div className="mongo-picker-head">
                <span className="muted">
                  <List size={11} /> Collections de <strong>{source.database || 'banco'}</strong> (
                  {collections.length})
                </span>
                {collections.length > 6 && (
                  <input
                    className="mongo-picker-filter"
                    value={colFilter}
                    onChange={(e) => setColFilter(e.target.value)}
                    placeholder="Filtrar collection..."
                  />
                )}
              </div>
              <div className="mongo-chip-scroll">
                {filteredCollections.map((col) => (
                  <button
                    key={`col-${col}`}
                    type="button"
                    className={`tpl-chip ${source.collection === col ? 'tpl-chip-active' : ''}`}
                    onClick={() => patch({ collection: col })}
                    title={col}
                  >
                    {col}
                  </button>
                ))}
              </div>
            </div>
          )}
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
          onClick={() => {
            setConfirmedUri(devUri);
            setRetry((n) => n + 1);
          }}
          disabled={testing || !source.database.trim() || !source.collection.trim()}
        >
          {testing ? <Loader2 size={13} className="spin" /> : <FlaskConical size={13} />}
          {testing ? 'Buscando…' : 'Atualizar campos'}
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
        <>
        <label className="field">
          <span>Filtro JSON (aplicado antes do pipeline)</span>
          <textarea
            className="text-editor mongo-query-textarea"
            value={source.filterJson ?? '{}'}
            onChange={(e) => patch({ filterJson: e.target.value })}
            placeholder='{}'
            spellCheck={false}
          />
        </label>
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
        </>
      )}

      {error && <div className="error-banner">{error}</div>}

      {expansion && !currentList && mode === 'aggregate' && pipelineJson === expansion.applied.pipelineJson &&
        database === expansion.applied.database && collection === expansion.applied.collection &&
        uriEnv === expansion.applied.uriEnv && (
          <div className="mongo-list-preview">
            <span>Uma linha por item da lista</span>
            <button type="button" className="tpl-chip" onClick={() => {
              onChangeSource({ ...expansion.original, limit });
              setExpansion(null);
            }}>Desfazer expansão</button>
          </div>
        )}
      {currentList && (
        <div className="mongo-list-preview">
          <button type="button" className="tpl-chip" onClick={() => setListPaths(listPaths.slice(0, -1))}>
            ← Voltar
          </button>
          <strong>Itens de {currentList}</strong>
          <small>Cada item vira uma linha, até o limite da consulta. Escolha um campo para aplicar ao gráfico.</small>
        </div>
      )}
      {inspectionError && <div className="error-banner">{inspectionError}</div>}
      {inspected ? (
        <MongoFieldPicker data={inspected} source={source} onSelect={selectFields}
          currentList={currentList}
          onExplore={(path) => {
            setInspected(null);
            setListPaths([...listPaths, path]);
          }}
        />
      ) : (
        <span className="muted" role="status">
          {confirmedUri !== devUri ? 'Clique em Atualizar campos para testar a URI temporária.'
            : testing || (database.trim() && collection.trim() && !inspectionError)
            ? 'Listando os campos da consulta…' : inspectionError
            ? 'Revise a consulta ou informe os campos manualmente.'
            : 'Selecione o banco e a coleção para listar os campos.'}
        </span>
      )}

      <details className="mongo-manual">
        <summary>Informar campos manualmente</summary>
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
      </details>

      <PollIntervalPicker value={refreshIntervalSec} onChange={onChangeInterval} />
    </div>
  );
}
