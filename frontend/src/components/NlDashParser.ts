import type { CompareOp, TransformStep } from '../api/types';
import type { DashboardWidget } from './DashBuilderView';
import type { DashboardRecord } from './DashboardsStore';
import type { WidgetSource } from './DataSourceHelpers';
import type { SemanticField, SemanticSourceEntry } from './SemanticCatalogStore';

export type NlAggOp = 'sum' | 'avg' | 'count' | 'max' | 'min';

export interface NlFilterSpec {
  field: string;
  cmp: CompareOp;
  value: number;
}

export interface NlMatchedField {
  raw: string;
  field: string;
  score: number;
}

export interface NlParsedClause {
  raw: string;
  title: string;
  agg: NlAggOp;
  sortOrder?: 'asc' | 'desc';
  topN?: number;
  filter?: NlFilterSpec;
  deriveErrorRate: boolean;
  normalizePct: boolean;
  refreshIntervalSec?: number;
  chartType: string;
  dimensionLabel: string;
  requestedMetrics: string[];
  matchedSource: SemanticSourceEntry | null;
  alternateSources: SemanticSourceEntry[];
  matchedDimension: NlMatchedField | null;
  matchedMetrics: NlMatchedField[];
  mode: 'source' | 'preview';
  widget: DashboardWidget;
  summary: string;
}

export interface NlParseResult {
  prompt: string;
  clauses: NlParsedClause[];
  widgets: DashboardWidget[];
  suggestedDashboardName: string;
}

const BUILTIN_SYNONYMS: Record<string, string[]> = {
  user: ['usuario', 'usuarios', 'user', 'users', 'conta', 'contas', 'pessoa', 'pessoas'],
  member: ['membro', 'membros', 'member', 'members', 'integrante', 'integrantes', 'assinante'],
  members: ['membro', 'membros', 'member', 'members', 'integrante', 'integrantes'],
  team: ['equipe', 'time', 'squad', 'area', 'departamento', 'setor', 'team', 'department'],
  client: ['cliente', 'clientes', 'client', 'clients', 'customer', 'customers', 'tenant'],
  region: ['regiao', 'estado', 'cidade', 'pais', 'region', 'state', 'city', 'country'],
  category: ['categoria', 'categorias', 'tipo', 'grupo', 'category', 'type', 'group'],
  product: ['produto', 'produtos', 'item', 'itens', 'product', 'products'],
  date: ['data', 'dia', 'mes', 'ano', 'periodo', 'semana', 'date', 'day', 'month', 'created'],
  status: ['status', 'estado', 'situacao', 'stage'],
  total_access: ['acesso', 'acessos', 'access', 'total_access', 'visita', 'visitas', 'visits', 'hits', 'logins'],
  access: ['acesso', 'acessos', 'access', 'total_access', 'visita', 'visitas', 'hits'],
  errors: ['erro', 'erros', 'error', 'errors', 'falha', 'falhas', 'fail', 'fails', 'bug', 'bugs'],
  error: ['erro', 'erros', 'error', 'errors', 'falha', 'falhas', 'fail', 'fails'],
  sales: ['venda', 'vendas', 'sales', 'receita', 'revenue', 'faturamento'],
  value: ['valor', 'value', 'total', 'amount', 'price', 'preco', 'custo', 'cost'],
  count: ['contagem', 'quantidade', 'qtd', 'count', 'num', 'numero'],
};

const TYPO_TOKEN_REPAIRS: Record<string, string> = {
  totl: 'total',
  totla: 'total',
  acess: 'access',
  acesss: 'access',
  acceso: 'access',
  acces: 'access',
  membr: 'member',
  membrs: 'members',
  memers: 'members',
  eror: 'error',
  erors: 'errors',
  errros: 'errors',
  usurio: 'usuario',
  usarios: 'usuarios',
  usario: 'usuario',
  appp: 'app',
};

const STOP_WORDS = new Set([
  'eu',
  'quero',
  'um',
  'uma',
  'o',
  'a',
  'os',
  'as',
  'de',
  'do',
  'da',
  'dos',
  'das',
  'em',
  'no',
  'na',
  'nos',
  'nas',
  'por',
  'para',
  'pra',
  'com',
  'pela',
  'pelo',
  'pelas',
  'pelos',
  'que',
  'se',
  'ao',
  'e',
  'ou',
  'tambem',
  'app',
  'aplicativo',
  'sistema',
  'metrica',
  'metricas',
  'campo',
  'campos',
  'grafico',
  'chart',
  'dash',
  'dashboard',
  'mostre',
  'mostra',
  'cria',
  'criar',
  'gera',
  'gerar',
  'faca',
  'faz',
  'usando',
]);

export function normalizePtEn(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function splitIdentifierTokens(name: string): string[] {
  return normalizePtEn(name.replace(/([a-z0-9])([A-Z])/g, '$1 $2'))
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let prev = new Array<number>(b.length + 1);
  let curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[b.length];
}

function similarity(a: string, b: string): number {
  const na = a.replace(/[^a-z0-9]/g, '');
  const nb = b.replace(/[^a-z0-9]/g, '');
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const maxLen = Math.max(na.length, nb.length);
  const dist = levenshtein(na, nb);
  return Math.max(0, 1 - dist / maxLen);
}

function expandFieldSynonyms(field: SemanticField): string[] {
  const set = new Set<string>();
  const fullNorm = normalizePtEn(field.name);
  set.add(fullNorm);
  set.add(fullNorm.replace(/[^a-z0-9]/g, ''));

  const tokens = splitIdentifierTokens(field.name);
  if (tokens.length > 0) {
    set.add(tokens.join(' '));
  }
  if (BUILTIN_SYNONYMS[fullNorm]) {
    for (const s of BUILTIN_SYNONYMS[fullNorm]) set.add(normalizePtEn(s));
  }
  for (const t of tokens) {
    set.add(t);
    if (BUILTIN_SYNONYMS[t]) {
      for (const s of BUILTIN_SYNONYMS[t]) set.add(normalizePtEn(s));
    }
  }
  if (field.aliases) {
    for (const a of field.aliases) {
      set.add(normalizePtEn(a));
    }
  }
  return Array.from(set).filter(Boolean);
}

export function scoreFieldMatch(phrase: string, field: SemanticField): number {
  const pNorm = normalizePtEn(phrase);
  if (!pNorm) return 0;

  const pCompact = pNorm.replace(/[^a-z0-9]/g, '');
  const fieldCompact = normalizePtEn(field.name).replace(/[^a-z0-9]/g, '');
  if (pCompact && pCompact === fieldCompact) return 1.0;

  const pTokens = pNorm
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((t) => TYPO_TOKEN_REPAIRS[t] ?? t);
  const repairedCompact = pTokens.join('');
  if (repairedCompact && repairedCompact === fieldCompact) return 0.96;

  // Check exact/fuzzy against field name compact and multi-word synonyms
  let best = Math.max(similarity(pCompact, fieldCompact), similarity(repairedCompact, fieldCompact));

  const candidates = expandFieldSynonyms(field);
  for (const cand of candidates) {
    const cCompact = cand.replace(/[^a-z0-9]/g, '');
    if (cCompact === pCompact || cCompact === repairedCompact) {
      best = Math.max(best, cand === normalizePtEn(field.name) ? 1.0 : 0.9);
      continue;
    }
    if (cCompact.length >= 4 && repairedCompact.length >= 4) {
      const sim = similarity(repairedCompact, cCompact);
      if (sim >= 0.72) {
        best = Math.max(best, sim * 0.95);
      }
    }
  }

  // N-gram sliding window (1, 2, 3 tokens) over the input phrase
  const maxN = Math.min(3, pTokens.length);
  for (let n = 1; n <= maxN; n++) {
    for (let i = 0; i <= pTokens.length - n; i++) {
      const gram = pTokens.slice(i, i + n).join('');
      if (gram.length < 3) continue;
      if (gram === fieldCompact) {
        best = Math.max(best, n >= 2 ? 0.98 : 0.94);
        continue;
      }
      const simField = similarity(gram, fieldCompact);
      if (simField >= 0.75) {
        best = Math.max(best, simField * (n >= 2 ? 0.96 : 0.9));
      }
      if (n === 1) {
        for (const cand of candidates) {
          if (cand === gram) {
            best = Math.max(best, 0.86);
          }
        }
      }
    }
  }

  return Math.min(1, best);
}

/**
 * Divide frases compostas sem quebrar listas como "members e erros".
 */
export function splitNlClauses(prompt: string): string[] {
  const rawParts = prompt
    .split(/(?:\bou\s+tamb[eé]m(?:\s+por)?\b|\be\s+tamb[eé]m(?:\s+por)?\b|\n+|;+|\s+---\s+)/i)
    .map((p) => p.replace(/^[\s,.:;-]+/, '').replace(/[\s,.:;-]+$/, '').trim())
    .filter((p) => p.length >= 4);

  if (rawParts.length > 0) return rawParts;
  const fallback = prompt.trim();
  return fallback ? [fallback] : [];
}

/**
 * Detecta se a mensagem do usuário no chat é um pedido de criação de dash/gráfico.
 */
export function isNaturalLanguageDashIntent(text: string): boolean {
  const norm = normalizePtEn(text);
  if (norm.length < 8) return false;
  if (norm.includes('?')) {
    if (!/\b(metrica|total de|ranking|top \d+|mais acess)\b/.test(norm)) {
      return false;
    }
  }
  return /\b(quero|cria|criar|gera|gerar|mostra|mostre|faca|faz|monte|montar|total de|ranking de|top\s+\d+|pelas? metricas?|com as? metricas?)\b/.test(
    norm,
  );
}

function cleanMetricTokenToSlug(raw: string, hasEnglishSibling: boolean): string {
  const norm = normalizePtEn(raw)
    .replace(/^(?:de|da|do|das|dos|os|as|o|a|um|uma|por|pela|pelo)\s+/i, '')
    .replace(/[\s.,;:!?]+$/, '')
    .trim();

  const tokens = norm
    .split(/[^a-z0-9_]+/)
    .filter(Boolean)
    .filter((t) => !STOP_WORDS.has(t))
    .map((t) => TYPO_TOKEN_REPAIRS[t] ?? t)
    .map((t) => {
      if (hasEnglishSibling && t === 'erros') return 'errors';
      if (hasEnglishSibling && t === 'erro') return 'error';
      if (hasEnglishSibling && t === 'membros') return 'members';
      if (hasEnglishSibling && t === 'membro') return 'member';
      if (hasEnglishSibling && t === 'usuarios') return 'users';
      if (hasEnglishSibling && t === 'usuario') return 'user';
      return t;
    });

  return tokens.join('_');
}

function extractExplicitMetrics(clause: string): string[] {
  const norm = normalizePtEn(clause);
  const patterns = [
    /(?:pelas?|usando\s+as?|com\s+as?|das?|nas?)\s+metricas?\s+(?:de\s+|do\s+|da\s+)?(.+?)(?=$|[.;]|(?:a\s+cada|ordenad|top\s+\d|filtra|em\s+pizza|em\s+barras?|em\s+linha|no\s+grafico))/,
    /(?:pela|usando\s+a|com\s+a)\s+metrica\s+(?:de\s+|do\s+|da\s+)?(.+?)(?=$|[.;]|(?:a\s+cada|ordenad|top\s+\d|filtra|em\s+pizza|em\s+barras?|em\s+linha|no\s+grafico))/,
    /\bmetricas?\s*[:=]\s*(.+?)(?=$|[.;]|(?:a\s+cada|ordenad|top\s+\d|filtra))/,
    /\bmetrica\s+(?:de\s+)?(.+?)(?=$|[.;]|(?:a\s+cada|ordenad|top\s+\d|filtra))/,
  ];

  let rawSegment = '';
  for (const re of patterns) {
    const m = norm.match(re);
    if (m?.[1]?.trim()) {
      rawSegment = m[1].trim();
      break;
    }
  }
  if (!rawSegment) return [];

  const parts = rawSegment
    .split(/\s*(?:,|\be\b|\band\b|\|)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const hasEnglishSibling = parts.some((p) =>
    /\b(members?|errors?|access|total|sales|revenue|users?|count|avg|score|price|hits|views)\b/.test(
      p.split(/[^a-z0-9]+/).map((t) => TYPO_TOKEN_REPAIRS[t] ?? t).join(' '),
    ),
  );

  const out: string[] = [];
  for (const p of parts) {
    const slug = cleanMetricTokenToSlug(p, hasEnglishSibling);
    if (slug && slug.length >= 2 && !out.includes(slug)) {
      out.push(slug);
    }
  }
  return out;
}

function detectAggregation(norm: string): NlAggOp {
  if (/\b(media|average|avg|medio)\b/.test(norm)) return 'avg';
  if (/\b(contagem|quantos|quantas|quantidade|count|numero de)\b/.test(norm)) return 'count';
  if (/\b(maximo|maior valor|peak|pico)\b/.test(norm)) return 'max';
  if (/\b(minimo|menor valor)\b/.test(norm)) return 'min';
  return 'sum';
}

function detectRanking(norm: string): { sortOrder?: 'asc' | 'desc'; topN?: number } {
  const topMatch = norm.match(/\btop\s*(\d{1,3})\b/);
  const explicitTop = topMatch ? Math.max(1, Math.min(100, Number(topMatch[1]))) : undefined;

  if (/\b(menos\w*\s+acess\w*|menor(?:es)?|piores?|bottom|asc(?:endente)?|crescente)\b/.test(norm)) {
    return { sortOrder: 'asc', topN: explicitTop ?? 10 };
  }
  if (
    explicitTop !== undefined ||
    /\b(mais\w*\s+acess\w*|maisa\s+cess\w*|que\s+mais|maior(?:es)?|ranking|principais|desc(?:endente)?|decrescente)\b/.test(
      norm,
    )
  ) {
    return { sortOrder: 'desc', topN: explicitTop ?? 10 };
  }
  return {};
}

function detectFilter(
  norm: string,
  metricCandidates: string[],
): NlFilterSpec | undefined {
  const gtMatch = norm.match(/(?:maior\s+que|acima\s+de|>)\s*(-?\d+(?:[.,]\d+)?)/);
  if (gtMatch) {
    const val = Number(gtMatch[1].replace(',', '.'));
    if (Number.isFinite(val)) {
      return { field: metricCandidates[0] ?? 'value', cmp: 'gt', value: val };
    }
  }
  const ltMatch = norm.match(/(?:menor\s+que|abaixo\s+de|<)\s*(-?\d+(?:[.,]\d+)?)/);
  if (ltMatch) {
    const val = Number(ltMatch[1].replace(',', '.'));
    if (Number.isFinite(val)) {
      return { field: metricCandidates[0] ?? 'value', cmp: 'lt', value: val };
    }
  }
  if (/\bcom\s+(?:erro|erros|falha|falhas|error|errors)\b/.test(norm)) {
    const errField =
      metricCandidates.find((m) => /erro|error|falh|fail/i.test(m)) ??
      metricCandidates[0] ??
      'errors';
    return { field: errField, cmp: 'gt', value: 0 };
  }
  return undefined;
}

function detectPollingInterval(norm: string): number | undefined {
  const secMatch = norm.match(/(?:a\s+cada|atualiz\w*\s+em)\s*(\d+)\s*(?:s|seg|segundos?)\b/);
  if (secMatch) {
    const n = Number(secMatch[1]);
    if (n <= 10) return 10;
    if (n <= 30) return 30;
    return 60;
  }
  const minMatch = norm.match(/(?:a\s+cada|atualiz\w*\s+em)\s*(\d+)\s*(?:m|min|minutos?)\b/);
  if (minMatch) {
    const n = Number(minMatch[1]);
    if (n <= 1) return 60;
    if (n <= 5) return 300;
    return 900;
  }
  if (/\b(tempo\s+real|live|ao\s+vivo)\b/.test(norm)) return 10;
  return undefined;
}

function detectDimensionLabel(norm: string): string {
  if (/\b(usuari\w*|users?)\b/.test(norm)) return 'Usuário';
  if (/\b(membr\w*|members?)\b/.test(norm)) return 'Membro';
  if (/\b(equip\w*|times?|squads?|teams?)\b/.test(norm)) return 'Equipe';
  if (/\b(client\w*|customers?|tenants?)\b/.test(norm)) return 'Cliente';
  if (/\b(regi[aã]o|estados?|cidad\w*|region)\b/.test(norm)) return 'Região';
  if (/\b(categori\w*|category)\b/.test(norm)) return 'Categoria';
  if (/\b(produt\w*|products?)\b/.test(norm)) return 'Produto';
  if (/\b(m[eê]s|meses|month)\b/.test(norm)) return 'Mês';
  if (/\b(dia|dias|data|day|date)\b/.test(norm)) return 'Dia';
  return 'Item';
}

function detectChartType(norm: string, metricCount: number, hasRanking: boolean): string {
  if (/\b(pizza|pie)\b/.test(norm)) return 'pie';
  if (/\b(rosca|donut|participacao|distribuicao|%)\b/.test(norm)) return 'donut';
  if (/\b(linha|line|evolucao|historico|tendencia|por\s+mes|por\s+dia)\b/.test(norm)) return 'line';
  if (/\b(area)\b/.test(norm)) return 'area';
  if (/\b(meta|kpi|sla|bullet)\b/.test(norm)) return 'bullet';
  if (/\b(gauge|velocimetro)\b/.test(norm)) return 'gauge';
  if (/\b(funil|funnel|sankey|fluxo)\b/.test(norm)) return 'sankey';
  if (metricCount >= 2) return 'bar';
  if (hasRanking) return 'bar-horizontal';
  return 'bar-horizontal';
}

function formatHumanLabel(raw: string): string {
  return raw
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function buildTitle(
  norm: string,
  dimensionLabel: string,
  metrics: string[],
  agg: NlAggOp,
  topN?: number,
  hasErrorFilter?: boolean,
): string {
  const aggPrefix =
    agg === 'avg' ? 'Média de' : agg === 'count' ? 'Contagem de' : 'Total de';
  if (topN && /\b(mais\w*\s+acess\w*|maisa\s+cess\w*|ranking|top)\b/.test(norm)) {
    const dimPlural =
      dimensionLabel === 'Usuário'
        ? 'Usuários'
        : dimensionLabel === 'Membro'
          ? 'Membros'
          : `${dimensionLabel}s`;
    return `Top ${topN} ${dimPlural} (${metrics.join(', ') || 'acessos'})`;
  }
  if (hasErrorFilter) {
    const dimPlural = dimensionLabel === 'Membro' ? 'Membros' : `${dimensionLabel}s`;
    return `${aggPrefix} ${dimPlural} com Erro (${metrics.join(' vs ')})`;
  }
  if (metrics.length >= 2) {
    return `${dimensionLabel}: ${metrics.map(formatHumanLabel).join(' vs ')}`;
  }
  return `${aggPrefix} ${dimensionLabel} por ${formatHumanLabel(metrics[0] || 'Valor')}`;
}

function mongoAggOperator(agg: NlAggOp, field: string): Record<string, unknown> {
  switch (agg) {
    case 'avg':
      return { $avg: `$${field}` };
    case 'count':
      return { $sum: 1 };
    case 'max':
      return { $max: `$${field}` };
    case 'min':
      return { $min: `$${field}` };
    default:
      return { $sum: `$${field}` };
  }
}

function mongoCompareOperator(cmp: CompareOp, value: number): Record<string, unknown> {
  switch (cmp) {
    case 'gte':
      return { $gte: value };
    case 'lt':
      return { $lt: value };
    case 'lte':
      return { $lte: value };
    case 'eq':
      return { $eq: value };
    case 'neq':
      return { $ne: value };
    default:
      return { $gt: value };
  }
}

function buildMongoPipelineJson(
  dimensionField: string,
  metrics: string[],
  agg: NlAggOp,
  filter?: NlFilterSpec,
  sortOrder?: 'asc' | 'desc',
  topN?: number,
): string {
  const stages: Record<string, unknown>[] = [];

  if (filter) {
    stages.push({
      $match: {
        [filter.field]: mongoCompareOperator(filter.cmp, filter.value),
      },
    });
  }

  const groupStage: Record<string, unknown> = {
    _id: `$${dimensionField}`,
  };
  for (const m of metrics) {
    groupStage[m] = mongoAggOperator(agg, m);
  }
  stages.push({ $group: groupStage });

  const sortField = metrics[0] ?? 'total';
  if (sortOrder) {
    stages.push({ $sort: { [sortField]: sortOrder === 'asc' ? 1 : -1 } });
  } else {
    stages.push({ $sort: { [sortField]: -1 } });
  }

  stages.push({ $limit: topN ?? 20 });
  return JSON.stringify(stages, null, 2);
}

function buildTransforms(
  agg: NlAggOp,
  filter?: NlFilterSpec,
  sortOrder?: 'asc' | 'desc',
  topN?: number,
  normalizePct?: boolean,
  deriveErrorRate?: boolean,
  metrics: string[] = [],
): TransformStep[] {
  const steps: TransformStep[] = [];
  if (filter) {
    steps.push({ op: 'filter_value', cmp: filter.cmp, value: filter.value });
  }
  steps.push({ op: 'group_by', agg });
  if (deriveErrorRate && metrics.length >= 2) {
    const errCol = metrics.find((m) => /erro|error|falh|fail/i.test(m)) ?? metrics[1];
    const baseCol = metrics.find((m) => m !== errCol) ?? metrics[0];
    steps.push({
      op: 'derive_series',
      name: 'taxa_erro_pct',
      left: errCol,
      right: baseCol,
      math: 'pct_of',
    });
  }
  if (normalizePct) {
    steps.push({ op: 'normalize_pct' });
  }
  if (sortOrder) {
    steps.push({ op: 'sort', order: sortOrder });
  }
  if (topN) {
    steps.push({ op: 'top_n', limit: topN });
  }
  return steps;
}

function buildPreviewDsl(
  title: string,
  dimensionLabel: string,
  metrics: string[],
  hasErrorFilter: boolean,
): string {
  const rowsByDim: Record<string, string[]> = {
    Usuário: ['Ana Silva', 'Bruno Costa', 'Carla Dias', 'Diego Lima', 'Eva Rocha'],
    Membro: ['Equipe Alpha', 'Equipe Beta', 'Equipe Gamma', 'Equipe Delta'],
    Equipe: ['Platform', 'Growth', 'Core', 'Data'],
    Cliente: ['Acme', 'Globex', 'Initech', 'Umbrella'],
    Região: ['SP', 'RJ', 'MG', 'PR'],
  };
  const labels = rowsByDim[dimensionLabel] ?? [
    `${dimensionLabel} A`,
    `${dimensionLabel} B`,
    `${dimensionLabel} C`,
    `${dimensionLabel} D`,
  ];

  const lines: string[] = [`@title ${title}`];
  if (metrics.length > 1) {
    lines.push(`series: ${metrics.join(', ')}`);
    const baseSamples = [
      [140, 12],
      [98, 7],
      [76, 15],
      [54, 4],
      [40, 2],
    ];
    labels.forEach((lbl, idx) => {
      const pair = baseSamples[idx % baseSamples.length];
      const vals = metrics.map((m, mi) => {
        if (hasErrorFilter && /erro|error|falh|fail/i.test(m)) return String(pair[1]);
        return String(mi === 0 ? pair[0] : Math.max(1, pair[1] + mi * 3));
      });
      lines.push(`${lbl}: ${vals.join(' | ')}`);
    });
  } else {
    const singleSamples = [420, 315, 240, 180, 125];
    labels.forEach((lbl, idx) => {
      lines.push(`${lbl}: ${singleSamples[idx % singleSamples.length]}`);
    });
  }
  return lines.join('\n');
}

function makeWidgetId(idx: number): string {
  return `w-nl-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`;
}

function matchCatalogSources(
  clauseNorm: string,
  dimensionHint: string,
  explicitMetrics: string[],
  catalog: SemanticSourceEntry[],
): {
  best: SemanticSourceEntry | null;
  alternates: SemanticSourceEntry[];
  matchedDim: NlMatchedField | null;
  matchedMetrics: NlMatchedField[];
} {
  if (catalog.length === 0) {
    return { best: null, alternates: [], matchedDim: null, matchedMetrics: [] };
  }

  interface ScoredEntry {
    entry: SemanticSourceEntry;
    score: number;
    matchedDim: NlMatchedField | null;
    matchedMetrics: NlMatchedField[];
  }

  const scored: ScoredEntry[] = [];

  for (const entry of catalog) {
    const metricFields = entry.fields.filter((f) => f.kind === 'metric');
    const dimFields = entry.fields.filter((f) => f.kind === 'dimension');
    const allFields = entry.fields;

    const matchedMetrics: NlMatchedField[] = [];
    let metricScoreSum = 0;

    if (explicitMetrics.length > 0) {
      for (const req of explicitMetrics) {
        let bestField: SemanticField | null = null;
        let bestScore = 0;
        const pool = metricFields.length > 0 ? metricFields : allFields;
        for (const f of pool) {
          const s = scoreFieldMatch(req, f);
          if (s > bestScore) {
            bestScore = s;
            bestField = f;
          }
        }
        if (bestField && bestScore >= 0.72) {
          if (!matchedMetrics.some((m) => m.field === bestField!.name)) {
            matchedMetrics.push({ raw: req, field: bestField.name, score: bestScore });
            metricScoreSum += bestScore;
          }
        }
      }
    } else {
      for (const f of metricFields) {
        const s = scoreFieldMatch(clauseNorm, f);
        if (s >= 0.8) {
          matchedMetrics.push({ raw: f.name, field: f.name, score: s });
          metricScoreSum += s;
        }
      }
    }

    let matchedDim: NlMatchedField | null = null;
    let dimScore = 0;
    const dimPool = dimFields.length > 0 ? dimFields : allFields;
    for (const f of dimPool) {
      const s = Math.max(
        scoreFieldMatch(dimensionHint, f),
        scoreFieldMatch(clauseNorm, f) * 0.9,
      );
      if (s > dimScore) {
        dimScore = s;
        matchedDim = { raw: dimensionHint, field: f.name, score: s };
      }
    }
    if (!matchedDim && dimFields.length > 0) {
      matchedDim = { raw: dimensionHint, field: dimFields[0].name, score: 0.4 };
    }

    const totalScore = metricScoreSum + (matchedDim && matchedDim.score >= 0.7 ? 0.45 : 0);
    if (matchedMetrics.length > 0 && totalScore >= 0.72) {
      scored.push({ entry, score: totalScore, matchedDim, matchedMetrics });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  if (scored.length === 0) {
    return { best: null, alternates: [], matchedDim: null, matchedMetrics: [] };
  }

  return {
    best: scored[0].entry,
    alternates: scored.slice(1, 4).map((s) => s.entry),
    matchedDim: scored[0].matchedDim,
    matchedMetrics: scored[0].matchedMetrics,
  };
}

export function buildWidgetFromSourceBinding(
  clause: Omit<NlParsedClause, 'widget' | 'matchedSource' | 'matchedDimension' | 'matchedMetrics' | 'mode' | 'summary'>,
  sourceEntry: SemanticSourceEntry,
  idx: number,
): DashboardWidget {
  const metricFields = sourceEntry.fields.filter((f) => f.kind === 'metric');
  const dimFields = sourceEntry.fields.filter((f) => f.kind === 'dimension');

  const resolvedMetrics =
    clause.requestedMetrics.length > 0
      ? clause.requestedMetrics.map((req) => {
          let bestName = req;
          let bestScore = 0;
          for (const f of metricFields) {
            const s = scoreFieldMatch(req, f);
            if (s > bestScore) {
              bestScore = s;
              bestName = f.name;
            }
          }
          return bestScore >= 0.72 ? bestName : req;
        })
      : metricFields.slice(0, 1).map((f) => f.name);

  const uniqueMetrics = Array.from(new Set(resolvedMetrics)).filter(Boolean);
  const labelField = dimFields[0]?.name ?? 'name';

  let widgetSource: WidgetSource = sourceEntry.source;
  if (sourceEntry.source.kind === 'mongodb') {
    const pipelineJson = buildMongoPipelineJson(
      labelField,
      uniqueMetrics,
      clause.agg,
      clause.filter,
      clause.sortOrder,
      clause.topN,
    );
    widgetSource = {
      ...sourceEntry.source,
      mode: 'aggregate',
      pipelineJson,
      labelField: '_id',
      valueFields: uniqueMetrics.join(', '),
      limit: clause.topN ?? sourceEntry.defaultLimit ?? 50,
    };
    return {
      id: makeWidgetId(idx),
      title: clause.title,
      text: '',
      source: widgetSource,
      chartOverride: clause.chartType,
      refreshIntervalSec: clause.refreshIntervalSec,
      span: uniqueMetrics.length >= 2 ? 2 : 1,
    };
  }

  if (sourceEntry.source.kind === 'http') {
    widgetSource = {
      ...sourceEntry.source,
      labelField,
      valueFields: uniqueMetrics.join(', '),
    };
  }

  return {
    id: makeWidgetId(idx),
    title: clause.title,
    text: '',
    source: widgetSource,
    chartOverride: clause.chartType,
    transforms: buildTransforms(
      clause.agg,
      clause.filter,
      clause.sortOrder,
      clause.topN,
      clause.normalizePct,
      clause.deriveErrorRate,
      uniqueMetrics,
    ),
    refreshIntervalSec: clause.refreshIntervalSec,
    span: uniqueMetrics.length >= 2 ? 2 : 1,
  };
}

export function parseNaturalLanguageDash(
  prompt: string,
  catalog: SemanticSourceEntry[] = [],
): NlParseResult {
  const rawClauses = splitNlClauses(prompt);
  const clauses: NlParsedClause[] = [];

  rawClauses.forEach((raw, idx) => {
    const norm = normalizePtEn(raw);
    const agg = detectAggregation(norm);
    const ranking = detectRanking(norm);
    const explicitMetrics = extractExplicitMetrics(raw);
    const dimensionLabel = detectDimensionLabel(norm);
    const normalizePct = /\b(percentual|porcentagem|participacao|share|%)\b/.test(norm);
    const deriveErrorRate = /\b(taxa\s+de\s+erro|error\s+rate)\b/.test(norm);
    const refreshIntervalSec = detectPollingInterval(norm);

    const matched = matchCatalogSources(norm, dimensionLabel, explicitMetrics, catalog);

    const finalMetrics =
      matched.matchedMetrics.length > 0
        ? matched.matchedMetrics.map((m) => m.field)
        : explicitMetrics.length > 0
          ? explicitMetrics
          : /\b(acess\w*)\b/.test(norm)
            ? ['total_access']
            : /\b(erro|erros|error|errors)\b/.test(norm)
              ? ['errors']
              : ['total'];

    const filter = detectFilter(norm, finalMetrics);
    const chartType = detectChartType(norm, finalMetrics.length, Boolean(ranking.sortOrder));
    const hasErrorFilter = Boolean(filter && /erro|error|falh|fail/i.test(filter.field));
    const title = buildTitle(norm, dimensionLabel, finalMetrics, agg, ranking.topN, hasErrorFilter);

    let widget: DashboardWidget;
    let mode: 'source' | 'preview' = 'preview';
    let summary: string;

    if (matched.best) {
      mode = 'source';
      const dimField = matched.matchedDim?.field ?? '_id';
      if (matched.best.source.kind === 'mongodb') {
        const pipelineJson = buildMongoPipelineJson(
          dimField,
          finalMetrics,
          agg,
          filter,
          ranking.sortOrder,
          ranking.topN,
        );
        widget = {
          id: makeWidgetId(idx),
          title,
          text: '',
          source: {
            ...matched.best.source,
            mode: 'aggregate',
            pipelineJson,
            labelField: '_id',
            valueFields: finalMetrics.join(', '),
            limit: ranking.topN ?? matched.best.defaultLimit ?? 50,
          },
          chartOverride: chartType,
          refreshIntervalSec,
          span: finalMetrics.length >= 2 ? 2 : 1,
        };
        summary = `${title} • ${matched.best.label} (${dimField} × ${finalMetrics.join(', ')}) • MongoDB aggregate`;
      } else if (matched.best.source.kind === 'http') {
        const transforms = buildTransforms(
          agg,
          filter,
          ranking.sortOrder,
          ranking.topN,
          normalizePct,
          deriveErrorRate,
          finalMetrics,
        );
        widget = {
          id: makeWidgetId(idx),
          title,
          text: '',
          source: {
            ...matched.best.source,
            labelField: dimField,
            valueFields: finalMetrics.join(', '),
          },
          chartOverride: chartType,
          transforms,
          refreshIntervalSec,
          span: finalMetrics.length >= 2 ? 2 : 1,
        };
        summary = `${title} • ${matched.best.label} (${dimField} × ${finalMetrics.join(', ')}) • ${transforms.length} tratamento(s)`;
      } else {
        widget = {
          id: makeWidgetId(idx),
          title,
          text: buildPreviewDsl(title, dimensionLabel, finalMetrics, hasErrorFilter),
          chartOverride: chartType,
          refreshIntervalSec,
          span: finalMetrics.length >= 2 ? 2 : 1,
        };
        summary = `${title} • prévia (${finalMetrics.join(', ')})`;
      }
    } else {
      const transforms = buildTransforms(
        agg,
        filter,
        ranking.sortOrder,
        ranking.topN,
        normalizePct,
        deriveErrorRate,
        finalMetrics,
      );
      widget = {
        id: makeWidgetId(idx),
        title,
        text: buildPreviewDsl(title, dimensionLabel, finalMetrics, hasErrorFilter),
        chartOverride: chartType,
        transforms,
        refreshIntervalSec,
        span: finalMetrics.length >= 2 ? 2 : 1,
      };
      summary = `${title} • prévia (${dimensionLabel} × ${finalMetrics.join(', ')}) — conecte MongoDB/API em 1. Dados`;
    }

    clauses.push({
      raw,
      title,
      agg,
      sortOrder: ranking.sortOrder,
      topN: ranking.topN,
      filter,
      deriveErrorRate,
      normalizePct,
      refreshIntervalSec,
      chartType,
      dimensionLabel,
      requestedMetrics: finalMetrics,
      matchedSource: matched.best,
      alternateSources: matched.alternates,
      matchedDimension: matched.matchedDim,
      matchedMetrics: matched.matchedMetrics,
      mode,
      widget,
      summary,
    });
  });

  const suggestedDashboardName =
    clauses.length === 1
      ? clauses[0].title
      : clauses.length > 1
        ? `Dashboard: ${clauses[0].dimensionLabel} & ${clauses[1].dimensionLabel}`
        : 'Dashboard NL';

  return {
    prompt,
    clauses,
    widgets: clauses.map((c) => c.widget),
    suggestedDashboardName,
  };
}

export function buildNlDashboardRecord(result: NlParseResult, customName?: string): DashboardRecord {
  const now = new Date().toISOString();
  return {
    id: `dash-nl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: customName?.trim() || result.suggestedDashboardName,
    createdAt: now,
    updatedAt: now,
    widgets: result.widgets,
  };
}
