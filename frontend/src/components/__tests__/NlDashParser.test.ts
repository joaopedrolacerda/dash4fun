import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildNlDashboardRecord,
  isNaturalLanguageDashIntent,
  parseNaturalLanguageDash,
  splitNlClauses,
} from '../NlDashParser.ts';
import type { SemanticSourceEntry } from '../SemanticCatalogStore.ts';

const COMPOUND_USER_PROMPT =
  'eu quero um total de usuarios que maisa cessaram a appp pela metrica totl access ou tambem por, eu eu quero um total de membros com erro com as metricas de members e erros';

const MONGO_CATALOG: SemanticSourceEntry[] = [
  {
    id: 'mongodb:MONGODB_URI:analytics.app_usage',
    label: 'MongoDB: analytics.app_usage',
    source: {
      kind: 'mongodb',
      uriEnv: 'MONGODB_URI',
      database: 'analytics',
      collection: 'app_usage',
      mode: 'find',
      labelField: 'user',
      valueFields: 'total_access',
    },
    fields: [
      { name: 'user', kind: 'dimension' },
      { name: 'team', kind: 'dimension' },
      { name: 'total_access', kind: 'metric' },
      { name: 'members', kind: 'metric' },
      { name: 'errors', kind: 'metric' },
    ],
    updatedAt: '2026-12-21T10:00:00.000Z',
  },
];

const HTTP_CATALOG: SemanticSourceEntry[] = [
  {
    id: 'http:https://api.exemplo.com/usage',
    label: 'API: api.exemplo.com/usage',
    source: {
      kind: 'http',
      url: 'https://api.exemplo.com/usage',
      method: 'GET',
      executionMode: 'proxy',
      labelField: 'user',
      valueFields: 'total_access',
    },
    fields: [
      { name: 'user', kind: 'dimension' },
      { name: 'total_access', kind: 'metric' },
      { name: 'members', kind: 'metric' },
      { name: 'errors', kind: 'metric' },
    ],
    updatedAt: '2026-12-21T10:00:00.000Z',
  },
];

test('splits compound PT-BR prompt without breaking "members e erros"', () => {
  const parts = splitNlClauses(COMPOUND_USER_PROMPT);
  assert.equal(parts.length, 2);
  assert.match(parts[0], /totl access/i);
  assert.match(parts[1], /members e erros/i);
});

test('binds compound prompt with typos to MongoDB aggregate pipelines', () => {
  const res = parseNaturalLanguageDash(COMPOUND_USER_PROMPT, MONGO_CATALOG);
  assert.equal(res.clauses.length, 2);

  // Clause 1: top usuarios pela metrica totl access -> total_access
  const c1 = res.clauses[0];
  assert.equal(c1.mode, 'source');
  assert.equal(c1.chartType, 'bar-horizontal');
  assert.equal(c1.sortOrder, 'desc');
  assert.equal(c1.topN, 10);
  assert.deepEqual(c1.requestedMetrics, ['total_access']);
  assert.equal(c1.widget.source?.kind, 'mongodb');
  if (c1.widget.source?.kind === 'mongodb') {
    assert.equal(c1.widget.source.mode, 'aggregate');
    const pipe = JSON.parse(c1.widget.source.pipelineJson ?? '[]') as Record<string, unknown>[];
    assert.ok(pipe.some((s) => '$group' in s));
    assert.ok(pipe.some((s) => '$sort' in s));
    assert.ok(pipe.some((s) => '$limit' in s));
  }

  // Clause 2: membros com erro com as metricas de members e erros
  const c2 = res.clauses[1];
  assert.equal(c2.mode, 'source');
  assert.equal(c2.chartType, 'bar');
  assert.deepEqual(c2.requestedMetrics, ['members', 'errors']);
  assert.deepEqual(c2.filter, { field: 'errors', cmp: 'gt', value: 0 });
  if (c2.widget.source?.kind === 'mongodb') {
    const pipe = JSON.parse(c2.widget.source.pipelineJson ?? '[]') as Record<string, unknown>[];
    assert.deepEqual(pipe[0], { $match: { errors: { $gt: 0 } } });
    assert.ok('$group' in pipe[1]);
  }

  const dash = buildNlDashboardRecord(res);
  assert.equal(dash.widgets.length, 2);
});

test('binds compound prompt to HTTP source with TransformStep pipeline', () => {
  const res = parseNaturalLanguageDash(COMPOUND_USER_PROMPT, HTTP_CATALOG);
  assert.equal(res.clauses.length, 2);
  assert.equal(res.clauses[0].widget.source?.kind, 'http');
  assert.ok(res.clauses[0].widget.transforms?.some((t) => t.op === 'group_by' && t.agg === 'sum'));
  assert.ok(res.clauses[0].widget.transforms?.some((t) => t.op === 'top_n' && t.limit === 10));
  assert.ok(
    res.clauses[1].widget.transforms?.some((t) => t.op === 'filter_value' && t.cmp === 'gt' && t.value === 0),
  );
});

test('works cleanly in preview mode with empty catalog and parses polling', () => {
  const res = parseNaturalLanguageDash(
    'eu quero um total de usuarios que mais acessaram pela metrica totl access a cada 30s ou tambem por total de membros com erro com as metricas de members e erros a cada 5 min',
    [],
  );
  assert.equal(res.clauses.length, 2);
  assert.equal(res.clauses[0].mode, 'preview');
  assert.deepEqual(res.clauses[0].requestedMetrics, ['total_access']);
  assert.equal(res.clauses[0].refreshIntervalSec, 30);
  assert.equal(res.clauses[1].mode, 'preview');
  assert.deepEqual(res.clauses[1].requestedMetrics, ['members', 'errors']);
  assert.equal(res.clauses[1].refreshIntervalSec, 300);
  assert.ok(res.clauses[0].widget.text.includes('@title'));
  assert.ok(res.clauses[1].widget.text.includes('series: members, errors'));
});

test('detects NL dashboard intent in free chat', () => {
  assert.equal(isNaturalLanguageDashIntent(COMPOUND_USER_PROMPT), true);
  assert.equal(isNaturalLanguageDashIntent('como conectar azure key vault?'), false);
});
