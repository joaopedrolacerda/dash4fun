import type { SemanticSourceEntry } from './SemanticCatalogStore';

/** A chat filter: the field it constrains, a readable label and the MongoDB condition. */
export interface MongoChatFilter {
  field: string;
  label: string;
  match: Record<string, unknown>;
}

export interface MongoDatabase {
  uriEnv: string;
  database: string;
}

const key = 't2c_mongo_databases_v1';

export function databaseKey({ uriEnv, database }: MongoDatabase) {
  return 'mongo-db:' + JSON.stringify([uriEnv.trim() || 'MONGODB_URI', database.trim()]);
}

export function collectDatabases(entries: SemanticSourceEntry[], saved = loadDatabases()) {
  const unique = new Map<string, MongoDatabase>();
  const add = ({ uriEnv, database }: MongoDatabase) => {
    if (!database?.trim() || /mongodb(?:\+srv)?:\/\/|@/i.test(uriEnv)) return;
    const db = { uriEnv: uriEnv.trim() || 'MONGODB_URI', database: database.trim() };
    unique.set(databaseKey(db), db);
  };
  saved.forEach(add);
  for (const { source } of entries) {
    if (source.kind === 'mongodb') add(source);
  }
  return [...unique.values()];
}

export function loadDatabases(): MongoDatabase[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(saved) ? saved.filter((d) =>
      typeof d?.uriEnv === 'string' && typeof d.database === 'string') : [];
  } catch {
    return [];
  }
}

export function saveDatabase(db: MongoDatabase) {
  const next = collectDatabases([], [db, ...loadDatabases()]);
  localStorage.setItem(key, JSON.stringify(next));
}

const filtersKey = 't2c_mongo_collection_filters_v1';
const collectionKey = (db: MongoDatabase, collection: string) => databaseKey(db) + '|' + collection;

function loadAllFilters(): Record<string, MongoChatFilter[]> {
  try {
    const saved = JSON.parse(localStorage.getItem(filtersKey) || '{}');
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  } catch {
    return {};
  }
}

/** Filters saved for a collection apply to every new chart the chat creates from it. */
export function loadCollectionFilters(db: MongoDatabase, collection: string): MongoChatFilter[] {
  const saved = loadAllFilters()[collectionKey(db, collection)];
  return Array.isArray(saved) ? saved.filter((f) =>
    typeof f?.field === 'string' && typeof f.label === 'string' && f.match && typeof f.match === 'object') : [];
}

export function saveCollectionFilters(db: MongoDatabase, collection: string, filters: MongoChatFilter[]) {
  const all = loadAllFilters();
  const id = collectionKey(db, collection);
  if (filters.length) all[id] = filters;
  else delete all[id];
  localStorage.setItem(filtersKey, JSON.stringify(all));
}
