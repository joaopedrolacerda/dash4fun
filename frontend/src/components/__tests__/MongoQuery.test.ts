import assert from 'node:assert/strict';
import test from 'node:test';
import { queryMongoToChart } from '../../api/client.ts';

const request = {
  database: 'test', collection: 'events', mode: 'aggregate' as const,
  pipeline: [{ $group: { _id: 'Total', total: { $sum: { $size: '$data.payload' } } } }],
  label_field: '_id', value_fields: ['total'],
};

function pendingFetch(_url: unknown, init?: RequestInit) {
  return new Promise<Response>((_, reject) => {
    const signal = init!.signal!;
    signal.throwIfAborted();
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

test('consulta pendente expira sem bloquear nova tentativa', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fetchMock = t.mock.method(globalThis, 'fetch', pendingFetch);
  const pending = queryMongoToChart(request);
  t.mock.timers.tick(45_000);
  await assert.rejects(pending, /não respondeu em 45 s/);
  fetchMock.mock.mockImplementation(async () => Response.json({ chart_type: 'big-number' }));
  assert.equal((await queryMongoToChart(request)).chart_type, 'big-number');
});

test('cancelamento de um card não cancela o outro nem exibe erro de tempo', async (t) => {
  t.mock.method(globalThis, 'fetch', pendingFetch);
  const first = new AbortController();
  const second = new AbortController();
  const a = queryMongoToChart(request, first.signal);
  const b = queryMongoToChart(request, second.signal);
  first.abort();
  await assert.rejects(a, { name: 'AbortError' });
  assert.equal(second.signal.aborted, false);
  second.abort();
  await assert.rejects(b, { name: 'AbortError' });
});
