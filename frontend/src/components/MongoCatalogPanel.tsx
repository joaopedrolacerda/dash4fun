import { useState } from 'react';
import { Database } from 'lucide-react';
import { collectDatabases, databaseKey, saveDatabase } from './MongoDatabaseStore';
import type { SemanticSourceEntry } from './SemanticCatalogStore';

interface Props {
  entries: SemanticSourceEntry[];
  onUse: (id: string) => void;
}

export function MongoCatalogPanel({ entries, onUse }: Props) {
  const [database, setDatabase] = useState('');
  const [connection, setConnection] = useState('MONGODB_URI');
  const [error, setError] = useState('');
  const databases = collectDatabases(entries);
  const db = { uriEnv: connection.trim(), database: database.trim() };
  const id = databaseKey(db);
  const duplicate = databases.some((entry) => databaseKey(entry) === id);
  const invalidRef = /mongodb(?:\+srv)?:\/\/|@/i.test(db.uriEnv) || /[:/]/.test(db.database);

  return (
    <section className="mongo-catalog">
      <div className="catalog-header">
        <h2>Nova base MongoDB</h2>
        <p className="muted">Salve a conexão e o banco de dados. Escolha a coleção no chat ao montar cada gráfico.</p>
      </div>
      <form className="panel mongo-setup" onSubmit={(e) => {
        e.preventDefault();
        if (!db.database || !db.uriEnv || invalidRef) return;
        try {
          if (!duplicate) saveDatabase(db);
        } catch {
          setError('Não foi possível salvar a base neste navegador.');
          return;
        }
        onUse(id);
      }}>
        <div className="source-form-grid">
          <label className="field"><span>Conexão do servidor</span>
            <input required value={connection} onChange={(e) => setConnection(e.target.value)} placeholder="Nome da variável de ambiente" />
          </label>
          <label className="field"><span>Banco de dados</span>
            <input required value={database} onChange={(e) => setDatabase(e.target.value)} placeholder="analytics" />
          </label>
        </div>
        {invalidRef && <div role="alert">Informe a referência da conexão e o nome do banco. Não cole uma URI ou senha.</div>}
        {error && <div role="alert">{error}</div>}
        <div className="route-builder-actions">
          <button className="btn btn-primary" disabled={!db.database || !db.uriEnv || invalidRef}>
            {duplicate ? 'Usar base existente' : 'Salvar e usar no chat'}
          </button>
        </div>
      </form>
      {databases.length > 0 && <h3>Bases disponíveis ({databases.length})</h3>}
      {databases.map((entry) => (
        <div className="panel mongo-row" key={databaseKey(entry)}>
          <Database size={16} />
          <strong>{entry.database}</strong>
          <span className="muted">{entry.uriEnv}</span>
          <button className="btn btn-secondary btn-sm" onClick={() => onUse(databaseKey(entry))}>Usar no chat</button>
        </div>
      ))}
    </section>
  );
}
