import assert from 'node:assert/strict';
import test from 'node:test';
import { collectDatabases, databaseKey } from '../MongoDatabaseStore.ts';
import { buildInspectedEntry } from '../SemanticCatalogStore.ts';

function inspect(collection: string, uriEnv = 'DEV') {
  return buildInspectedEntry({
    label: collection, stringFields: [], numericFields: [], arrayFields: ['data.bids'],
    source: { kind: 'mongodb', database: 'buy', uriEnv, collection, mode: 'find',
      labelField: '_id', valueFields: '', filterJson: '{"active":true}' },
  });
}

test('agrupar fontes antigas por conexão e banco mantém os gráficos intactos', () => {
  const events = inspect('events');
  const orders = inspect('orders');
  const bases = collectDatabases([events, orders, inspect('events', 'PROD')], [{ database: 'buy', uriEnv: 'DEV' }]);
  assert.deepEqual(bases, [{ database: 'buy', uriEnv: 'DEV' }, { database: 'buy', uriEnv: 'PROD' }]);
  assert.notEqual(databaseKey(bases[0]), databaseKey(bases[1]));
  assert.notEqual(events.id, orders.id);
  assert.equal(events.source.kind === 'mongodb' && events.source.collection, 'events');
  assert.deepEqual(events.fields.map((f) => f.name), ['data.bids']);
});

test('base nova não exige coleção e não guarda URI temporária', () => {
  const db = { database: 'buy', uriEnv: 'DEV', collection: 'events', filterJson: '{}' };
  assert.deepEqual(collectDatabases([], [db, { database: 'tmp', uriEnv: 'mongodb://localhost' }]),
    [{ database: 'buy', uriEnv: 'DEV' }]);
});
