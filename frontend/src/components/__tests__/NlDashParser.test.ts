import assert from 'node:assert/strict';
import test from 'node:test';
import { isChatExample } from '../DashboardsStore.ts';
import { parseMongoJsonFields } from '../DataSourceHelpers.ts';
import {
  buildNlDashboardRecord,
  assistantIntent,
  collectionTotalHint,
  groupedRequest,
  combineMongoFilters,
  extractMongoFilters,
  subjectRequest,
  withFilterValue,
  readRefinement,
  isNaturalLanguageDashIntent,
  parseNaturalLanguageDash,
  parseSelectedSource,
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

test('separa navegação, criação, ajuda e consulta de dados', () => {
  assert.equal(assistantIntent('Quero abrir meu dashboard de vendas'), 'open');
  assert.equal(assistantIntent('Quais são meus painéis?'), 'open');
  assert.equal(assistantIntent('Criar dashboard financeiro'), 'templates');
  assert.equal(assistantIntent('Quero um gráfico'), 'chart');
  assert.equal(assistantIntent('Como criar um dashboard?'), 'help');
  assert.equal(assistantIntent('Oi!'), 'greeting');
  assert.equal(assistantIntent('Vendas por mês'), 'data');
  assert.equal(assistantIntent('Excluir dashboard'), 'manage');
});

test('troca a visualização e limita o ranking sem perder os vínculos', () => {
  const options = { ...readRefinement('agora em pizza'), ...readRefinement('só os 5 primeiros') };
  assert.deepEqual(options, { chartType: 'pie', topN: 5 });
  assert.equal(readRefinement('top 10 clientes por receita'), undefined);
  const original = parseNaturalLanguageDash(COMPOUND_USER_PROMPT, MONGO_CATALOG);
  const edited = parseNaturalLanguageDash(COMPOUND_USER_PROMPT, MONGO_CATALOG, options);
  edited.clauses.forEach((c, i) => {
    assert.equal(c.widget.chartOverride, 'pie');
    assert.equal(c.matchedSource?.id, MONGO_CATALOG[0].id);
    assert.deepEqual(c.requestedMetrics, original.clauses[i].requestedMetrics);
    assert.deepEqual(c.filter, original.clauses[i].filter);
    assert.equal(c.topN, 5);
    assert.equal(c.widget.source?.kind, 'mongodb');
    if (c.widget.source?.kind === 'mongodb') {
      assert.ok(JSON.parse(c.widget.source.pipelineJson!).some((stage: { $limit?: number }) => stage.$limit === 5));
    }
  });
});

test('reconhece vendas por mês e prioriza o tipo explícito', () => {
  const [c] = parseNaturalLanguageDash('vendas por mês em barras').clauses;
  assert.equal(c.chartType, 'bar');
  assert.equal(c.dimensionLabel, 'Mês');
  assert.deepEqual(c.requestedMetrics, ['vendas']);
  assert.equal(c.mode, 'preview');
});

test('Big Number funciona em pedidos e ajustes da prévia', () => {
  assert.deepEqual(readRefinement('agora em bignumber'), { chartType: 'big-number' });
  assert.deepEqual(readRefinement('em número grande'), { chartType: 'big-number' });
  assert.equal(assistantIntent('Big Number de vendas'), 'data');
  assert.equal(parseNaturalLanguageDash('Big Number de vendas').widgets[0].chartOverride, 'big-number');
});


test('não permite salvar dados sintéticos nem pedidos parcialmente vinculados', () => {
  const simulated = parseNaturalLanguageDash('total de total por item', []);
  assert.throws(() => buildNlDashboardRecord(simulated), /sem fonte/);
  assert.equal(parseSelectedSource('vendas por região', MONGO_CATALOG[0]), null);
  assert.equal(parseSelectedSource('total_access por desconhecido', MONGO_CATALOG[0]), null);
  assert.equal(parseSelectedSource('total_access por user; vendas por região', MONGO_CATALOG[0]), null);
  assert.equal(parseSelectedSource('métricas: total_access e vendas', MONGO_CATALOG[0]), null);
});

test('mantém a base selecionada e o filtro ao contar por dimensão aninhada', () => {
  const selected: SemanticSourceEntry = {
    ...MONGO_CATALOG[0],
    fields: [{ name: 'data.owner.name', kind: 'dimension' }, { name: 'data.price', kind: 'metric' }],
    source: { kind: 'mongodb', database: 'escolhida', collection: 'eventos', uriEnv: 'MONGO',
      mode: 'find', labelField: '_id', valueFields: 'data.price', filterJson: '{"active":true}' },
  };
  const result = parseSelectedSource('Contar por data.owner.name', selected);
  const source = result?.widgets[0].source;
  assert.equal(source?.kind, 'mongodb');
  if (source?.kind !== 'mongodb') return;
  assert.equal(source.database, 'escolhida');
  const pipeline = JSON.parse(source.pipelineJson!);
  assert.deepEqual(pipeline[0], { $match: { active: true } });
  assert.deepEqual(pipeline[1], { $group: { _id: '$data.owner.name', count: { $sum: 1 } } });
  const sum = parseSelectedSource('data.price por data.owner.name', selected)?.widgets[0].source;
  assert.equal(sum?.kind, 'mongodb');
  if (sum?.kind === 'mongodb') {
    assert.equal(sum.valueFields, 'metric_0');
    assert.deepEqual(JSON.parse(sum.pipelineJson!)[1].$group.metric_0, { $sum: '$data.price' });
  }
});

test('distingue o exemplo antigo de 1.155 de uma tabela manual ou de um card conectado', () => {
  const sample = parseNaturalLanguageDash('total de total por item', []).widgets[0];
  assert.equal(isChatExample(sample), true);
  assert.equal(isChatExample({ ...sample, id: 'manual' }), false);
  assert.equal(isChatExample({ ...sample, source: MONGO_CATALOG[0].source }), false);
  assert.equal(isChatExample({ ...sample, text: 'Receita: 1155' }), false);
});

const bidsPrompt = 'quero cadastrar o total de supplierbids';

test('total de supplierbids conta itens de todas as listas após o filtro da fonte', () => {
  const selected: SemanticSourceEntry = {
    ...MONGO_CATALOG[0],
    fields: [{ name: 'data.supplierBids', kind: 'array' }],
    source: { kind: 'mongodb', database: 'escolhida', collection: 'eventos', uriEnv: 'MONGO',
      mode: 'find', labelField: '_id', valueFields: 'total', filterJson: '{"active":true}' },
  };
  assert.equal(assistantIntent(bidsPrompt), 'data');
  for (const prompt of [bidsPrompt, 'Total de supplier bids?', 'Total de data.supplierBids']) {
    const widget = parseSelectedSource(prompt, selected)?.widgets[0];
    assert.equal(widget?.chartOverride, 'big-number');
    const source = widget?.source;
    assert.equal(source?.kind, 'mongodb');
    if (source?.kind !== 'mongodb') return;
    assert.equal(source.database, 'escolhida');
    assert.equal(source.limit, 1);
    assert.equal(source.valueFields, 'total');
    assert.deepEqual(JSON.parse(source.pipelineJson!), [
      { $match: { active: true } },
      { $match: { $expr: { $isArray: '$data.supplierBids' } } },
      { $group: { _id: 'Total', total: { $sum: { $size: '$data.supplierBids' } } } },
    ]);
  }
});

test('total exige campo único e distingue números, listas e categorias', () => {
  const selected: SemanticSourceEntry = {
    ...MONGO_CATALOG[0], fields: [{ name: 'total', kind: 'metric' }],
  };
  assert.equal(parseSelectedSource(bidsPrompt, selected), null);
  selected.fields.push({ name: 'data.supplierBids', kind: 'dimension' });
  assert.equal(parseSelectedSource(bidsPrompt, selected), null);
  selected.fields.push({ name: 'event.supplierBids', kind: 'metric' });
  assert.equal(parseSelectedSource(bidsPrompt, selected), null);
  const source = parseSelectedSource('total de event.supplierBids', selected)?.widgets[0].source;
  assert.equal(source?.kind, 'mongodb');
  if (source?.kind === 'mongodb') {
    assert.deepEqual(JSON.parse(source.pipelineJson!).at(-1).$group.total, { $sum: { $toDouble: '$event.supplierBids' } });
  }
});

test('fuzzy de totais reconhece erros no nome e preserva o caminho da fonte', () => {
  const entry: SemanticSourceEntry = { ...MONGO_CATALOG[0], fields: [
    { name: 'data.supplierBids', kind: 'array' },
    { name: 'data.supplier', kind: 'metric' },
  ] };
  for (const name of ['suplierbids', 'supplier bid', 'data.supplier_bdis']) {
    const result = parseSelectedSource('quero cadastrar o total de ' + name, entry);
    assert.equal(result?.clauses[0].matchedMetrics[0].field, 'data.supplierBids');
  }
  for (const name of ['other.suplierbids', 'fornecedor', 'supplierbids ativos', 'bid']) {
    assert.equal(parseSelectedSource('total de ' + name, entry), null);
  }
  entry.fields.push({ name: 'old.supplierBid', kind: 'metric' });
  assert.equal(parseSelectedSource('total de suplierbids', entry), null);
  assert.equal(parseSelectedSource(bidsPrompt, entry)?.clauses[0].matchedMetrics[0].field, 'data.supplierBids');
  assert.equal(parseSelectedSource('total de old.suplierbid', entry)?.clauses[0].matchedMetrics[0].field, 'old.supplierBid');
});

test('nome aproximado da coleção sugere o assunto sem confundir documentos com itens', () => {
  const collection = 'ariba_sourcing_event_supplier_bid_datas';
  const entry: SemanticSourceEntry = {
    ...MONGO_CATALOG[0],
    source: { kind: 'mongodb', database: 'escolhida', collection, uriEnv: 'DEV',
      mode: 'find', labelField: '_id', valueFields: '__v', filterJson: '{"active":true}' },
    fields: [{ name: '__v', kind: 'metric' }, { name: 'data.payload', kind: 'array' }],
  };
  for (const term of ['supperbidds', 'supperbids', 'supplierbids', 'supplier bids']) {
    assert.equal(collectionTotalHint(entry, term), 'supplier bid');
    assert.equal(parseSelectedSource('listar total de ' + term, entry), null);
  }
  assert.equal(collectionTotalHint(entry, 'faturamento'), undefined);
  for (const prompt of ['Contar documentos da coleção', 'Total de registros', 'listar total de documentos']) {
    assert.equal(assistantIntent(prompt), 'data');
    const result = parseSelectedSource(prompt, entry);
    assert.equal(result?.clauses[0].agg, 'count');
    assert.equal(result?.widgets[0].chartOverride, 'big-number');
    const source = result?.widgets[0].source;
    assert.equal(source?.kind, 'mongodb');
    if (source?.kind !== 'mongodb') return;
    assert.equal(source.collection, collection);
    assert.deepEqual(JSON.parse(source.pipelineJson!), [
      { $match: { active: true } },
      { $group: { _id: 'Total', total: { $sum: 1 } } },
    ]);
  }
  const items = parseSelectedSource('Total de data.payload', entry)?.widgets[0].source;
  assert.equal(items?.kind, 'mongodb');
  if (items?.kind === 'mongodb') {
    assert.deepEqual(JSON.parse(items.pipelineJson!).at(-1).$group.total, { $sum: { $size: '$data.payload' } });
  }
});

test('agrupa contagens por dimensão e pergunta quando o assunto não é um campo', () => {
  const entry: SemanticSourceEntry = {
    id: 'mongodb:MONGODB_URI:prod.bids', label: 'MongoDB: prod.bids', updatedAt: '',
    source: { kind: 'mongodb', uriEnv: 'MONGODB_URI', database: 'prod', collection: 'supplier_bid_datas',
      mode: 'find', labelField: 'clientName', valueFields: '__v', filterJson: '{"active":true}' },
    fields: [
      { name: '__v', kind: 'metric' }, { name: 'data.payload', kind: 'array' },
      { name: 'clientName', kind: 'dimension' }, { name: 'createdAt', kind: 'dimension' },
    ],
  };
  const pipeline = (prompt: string) => {
    const source = parseSelectedSource(prompt, entry)?.widgets[0]?.source;
    assert.equal(source?.kind, 'mongodb');
    return source?.kind === 'mongodb' ? JSON.parse(source.pipelineJson!) : [];
  };

  // "bids" may mean documents or list items: never guess.
  assert.equal(parseSelectedSource('quero ver bids por clientName', entry), null);
  assert.equal(groupedRequest('quero ver bids por clientName', entry)?.subject, 'bids');
  assert.equal(groupedRequest('quero ver bids por cliente', entry), undefined);

  assert.deepEqual(pipeline('Contar documentos por clientName'), [
    { $match: { active: true } },
    { $group: { _id: '$clientName', total: { $sum: 1 } } },
    { $sort: { total: -1 } }, { $limit: 20 },
  ]);
  assert.deepEqual(pipeline('Total de data.payload por clientName').slice(1, 3), [
    { $match: { $expr: { $isArray: '$data.payload' } } },
    { $group: { _id: '$clientName', total: { $sum: { $size: '$data.payload' } } } },
  ]);
  const result = parseSelectedSource('Contar documentos por clientName', entry, { topN: 5 });
  assert.equal(result?.widgets[0].chartOverride, 'bar');
  assert.equal(result?.clauses[0].matchedDimension?.field, 'clientName');
  assert.deepEqual(pipeline('contar por clientName').at(-1), { $limit: 20 });
});

test('entende filtros por valor, período e "por campo valor" junto com o filtro da fonte', () => {
  const entry: SemanticSourceEntry = {
    id: 'mongodb:MONGODB_URI:prod.bids', label: 'MongoDB: prod.bids', updatedAt: '',
    source: { kind: 'mongodb', uriEnv: 'MONGODB_URI', database: 'prod', collection: 'supplier_bid_datas',
      mode: 'find', labelField: 'clientName', valueFields: 'price', filterJson: '{"active":true}' },
    fields: [
      { name: 'price', kind: 'metric' }, { name: 'data.payload', kind: 'array' },
      { name: 'clientName', kind: 'dimension' }, { name: 'createdAt', kind: 'dimension' },
      { name: 'updatedAt', kind: 'dimension' },
    ],
  };
  const now = new Date('2026-12-21T12:00:00');
  const read = (prompt: string) => extractMongoFilters(prompt, entry, now, 'America/Sao_Paulo');
  const day = (dateString: string) => ({ $dateFromString: { dateString, timezone: 'America/Sao_Paulo' } });

  // A bare value never picks a field on its own.
  assert.deepEqual(read('quero ver bids da randon por clientName').pending, { value: 'randon', span: 'da randon' });
  assert.equal(withFilterValue('quero ver bids da randon por clientName', entry, 'clientName'),
    'quero ver bids por clientName onde clientName = "randon"');
  assert.equal(read('bids por randon').pending?.value, 'randon');
  assert.equal(read('contar documentos da coleção').pending, undefined);
  assert.equal(read('total de itens de data.payload').pending, undefined);
  assert.equal(parseSelectedSource('quero ver bids da randon', entry), null);
  // A value known in exactly one field filters on its own; an ambiguous one is still asked about.
  const known = { clientName: ['csn', 'Kinross'], 'data.owner': ['ana'] };
  const auto = extractMongoFilters('bids da kinross por clientName', entry, now, 'America/Sao_Paulo', known);
  assert.equal(auto.pending, undefined);
  assert.equal(auto.cleaned, 'bids por clientName');
  assert.deepEqual(auto.stages, [{ $match: { clientName: { $regex: '^Kinross$', $options: 'i' } } }]);
  assert.equal(read('bids por kinross').pending?.value, 'kinross');
  const twice = { clientName: ['csn'], 'data.owner': ['csn'] };
  assert.equal(extractMongoFilters('bids da csn', { ...entry, fields: [...entry.fields,
    { name: 'data.owner', kind: 'dimension' }] }, now, 'UTC', twice).pending?.value, 'csn');
  assert.equal(parseSelectedSource('contar documentos por clientName da kinross', entry, {}, [], known)?.widgets[0].title,
    'Documentos por clientName · clientName = Kinross');

  const byValue = read('quero ver bids por clientName randon');
  assert.equal(byValue.cleaned, 'quero ver bids');
  assert.deepEqual(byValue.stages, [{ $match: { clientName: { $regex: '^randon$', $options: 'i' } } }]);
  assert.deepEqual(read('contar documentos onde clientName != "Grupo X"').stages,
    [{ $match: { clientName: { $not: { $regex: '^Grupo X$', $options: 'i' } } } }]);

  assert.deepEqual(read('contar por clientName de dezembro').stages, [{ $match: { $expr: { $and: [
    { $gte: ['$createdAt', day('2026-12-01T00:00:00')] }, { $lt: ['$createdAt', day('2027-01-01T00:00:00')] },
  ] } } }]);
  assert.equal(read('contar por clientName de janeiro').labels[0], 'Janeiro de 2026');
  assert.deepEqual(read('contar por clientName atualizados nos últimos 30 dias').stages, [{ $match: { $expr:
    { $gte: ['$updatedAt', { $dateSubtract: { startDate: '$$NOW', unit: 'day', amount: 30 } }] } } }]);
  assert.equal(read('contar por clientName criados este mês').labels[0], 'Este mês');
  // The chat's field chips write the date field name before the period.
  assert.equal(read('Contar documentos da coleção updatedAt nos últimos 7 dias').labels[0], 'updatedAt: Últimos 7 dias');
  assert.equal(read('contar por clientName createdAt hoje').labels[0], 'Hoje');
  assert.equal(read('contar por clientName entre 01/11/2026 e 30/11/2026').labels[0], 'De 01/11/2026 a 30/11/2026');

  const result = parseSelectedSource('Contar documentos por clientName onde clientName = "randon" nos últimos 7 dias', entry);
  const source = result?.widgets[0].source;
  assert.equal(source?.kind, 'mongodb');
  if (source?.kind !== 'mongodb') return;
  const pipeline = JSON.parse(source.pipelineJson!);
  assert.deepEqual(pipeline[0], { $match: { active: true } });
  assert.deepEqual(pipeline[1], { $group: { _id: '$clientName', total: { $sum: 1 } } });
  // The chat filter is saved in the card, editable apart from the pipeline.
  const filter = JSON.parse(source.filterJson!);
  assert.deepEqual(filter.clientName, { $regex: '^randon$', $options: 'i' });
  assert.ok(filter.$expr.$gte);
  assert.deepEqual(parseMongoJsonFields(source).pipeline?.[0], { $match: filter });
  assert.equal(result?.widgets[0].title, 'Documentos por clientName · Últimos 7 dias · clientName = randon');
  assert.deepEqual(result?.filters?.map((f) => f.field), ['createdAt', 'clientName']);

  // Saved filters apply to the next request; the prompt replaces a filter on the same field.
  const saved = result!.filters!;
  const next = parseSelectedSource('Total de data.payload por clientName', entry, {}, saved);
  assert.equal(next?.widgets[0].title, 'Total de itens em data.payload por clientName · Últimos 7 dias · clientName = randon');
  const replaced = parseSelectedSource('contar documentos por clientName onde clientName = csn', entry, {}, saved);
  assert.deepEqual(replaced?.filters?.map((f) => f.label), ['Últimos 7 dias', 'clientName = csn']);
  const plain = parseSelectedSource('Contar documentos por clientName', entry)?.widgets[0].source;
  assert.equal(plain?.kind === 'mongodb' ? plain.filterJson : 'not mongo', undefined);
  assert.deepEqual(combineMongoFilters([
    { field: 'a', label: 'a', match: { $expr: 1 } }, { field: 'b', label: 'b', match: { $expr: 2 } },
  ]), { $and: [{ $expr: 1 }, { $expr: 2 }] });

  const total = parseSelectedSource('Total de data.payload onde clientName = "csn"', entry)?.widgets[0].source;
  assert.equal(total?.kind === 'mongodb' && total.limit, 1);
  assert.equal(parseSelectedSource('Contar documentos da coleção de 2026', entry)?.widgets[0].title,
    'Documentos em supplier_bid_datas · 2026');
  assert.equal(parseSelectedSource('media de price por clientName onde clientName != csn', entry)?.clauses[0].agg, 'avg');
  assert.equal(subjectRequest('bids', entry)?.subject, 'bids');
});
