import type { CompareOp, TransformStep } from '../api/types';
import type { DashboardWidget } from './DashBuilderView';
import type { DashboardRecord } from './DashboardsStore';
import type { MongoChatFilter } from './MongoDatabaseStore';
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
  /** MongoDB filters the chart uses (saved ones plus those in the prompt). */
  filters?: MongoChatFilter[];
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
  return assistantIntent(text) === 'data';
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
  if (!rawSegment) {
    const field = norm.match(/\b([a-z]+_[a-z_]+)\b/);
    if (field) return [field[1]];
    const metric = norm.match(/\b(vendas|receita|lucro|pedidos|faturamento|despesas|custos)\b/);
    return metric ? [metric[1]] : [];
  }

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
  if (/\b(contar|contagem|quantos|quantas|quantidade|count|numero de)\b/.test(norm)) return 'count';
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
  if (/\b(big[ -]?number|numero grande)\b/.test(norm)) return 'big-number';
  if (/\bbarras? horizontais\b/.test(norm)) return 'bar-horizontal';
  if (/\bbarras?\b/.test(norm)) return 'bar';
  if (/\b(pizza|pie)\b/.test(norm)) return 'pie';
  if (/\b(rosca|donut|participacao|distribuicao|%)\b/.test(norm)) return 'donut';
  if (/\b(linhas?|line|evolucao|historico|tendencia|por\s+mes|por\s+dia)\b/.test(norm)) return 'line';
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
  return `${aggPrefix} ${formatHumanLabel(metrics[0] || 'Valor')} por ${dimensionLabel}`;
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

function mongoOutputField(name: string, metrics: string[]) {
  return metrics.some((m) => m.includes('.') || m === '_id' || m.startsWith('$'))
    ? `metric_${metrics.indexOf(name)}` : name;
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
    groupStage[mongoOutputField(m, metrics)] = mongoAggOperator(agg, m);
  }
  stages.push({ $group: groupStage });

  const sortField = mongoOutputField(metrics[0] ?? 'total', metrics);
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
      valueFields: uniqueMetrics.map((m) => mongoOutputField(m, uniqueMetrics)).join(', '),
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
  refinement: ChartRefinement = {},
): NlParseResult {
  const rawClauses = splitNlClauses(prompt);
  const clauses: NlParsedClause[] = [];

  rawClauses.forEach((raw, idx) => {
    const norm = normalizePtEn(raw);
    const agg = detectAggregation(norm);
    const ranking = detectRanking(norm);
    if (refinement.topN) {
      ranking.topN = refinement.topN;
      ranking.sortOrder ??= 'desc';
    }
    const explicitMetrics = extractExplicitMetrics(raw.split(/\s+por\s+/i)[0]);
    const dimensionLabel = detectDimensionLabel(norm);
    const normalizePct = /\b(percentual|porcentagem|participacao|share|%)\b/.test(norm);
    const deriveErrorRate = /\b(taxa\s+de\s+erro|error\s+rate)\b/.test(norm);
    const refreshIntervalSec = detectPollingInterval(norm);

    const matched = matchCatalogSources(norm, dimensionLabel, explicitMetrics, catalog);
    // A count by a named MongoDB dimension needs no invented numeric column.
    const only = catalog.length === 1 ? catalog[0] : null;
    const group = norm.match(/\bpor\s+([\w.]+)/)?.[1];
    const field = only?.fields.find((f) => f.kind === 'dimension' && normalizePtEn(f.name) === group);
    if (field && matched.best) {
      matched.matchedDim = { raw: field.name, field: field.name, score: 1 };
    }
    if (only?.source.kind === 'mongodb' && field && agg === 'count' && !explicitMetrics.length) {
      matched.best = only;
      matched.matchedDim = { raw: field.name, field: field.name, score: 1 };
      matched.matchedMetrics = [{ raw: 'count', field: 'count', score: 1 }];
    }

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
    const chartType = refinement.chartType ?? detectChartType(norm, finalMetrics.length, Boolean(ranking.sortOrder));
    const hasErrorFilter = Boolean(filter && /erro|error|falh|fail/i.test(filter.field));
    const title = agg === 'count' && field && finalMetrics[0] === 'count'
      ? `Contagem por ${field.name}`
      : buildTitle(norm, dimensionLabel, finalMetrics, agg, ranking.topN, hasErrorFilter);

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
            valueFields: finalMetrics.map((m) => mongoOutputField(m, finalMetrics)).join(', '),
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
  if (!result.clauses.length || result.clauses.some((c) => c.mode !== 'source' || !c.widget.source)) {
    throw new Error('Não é possível salvar uma prévia sem fonte de dados.');
  }
  const now = new Date().toISOString();
  return {
    id: `dash-nl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: customName?.trim() || result.suggestedDashboardName,
    createdAt: now,
    updatedAt: now,
    widgets: result.widgets,
  };
}

export interface ChartRefinement {
  chartType?: string;
  topN?: number;
}

export function readRefinement(text: string): ChartRefinement | undefined {
  const request = normalizePtEn(text).replace(/[.!?]+$/, '')
    .replace(/^(?:agora |e |so |apenas |os |mostra |mostre |troca |troque |muda |mude |coloca |quero |para |pra |em |um |grafico |de )+/, '');
  const limit = request.match(/^(?:top\s*(\d{1,3})|(\d{1,3}) primeiros?)$/);
  if (limit) return { topN: Math.min(100, Math.max(1, Number(limit[1] || limit[2]))) };
  if (/^(big[ -]?number|numero grande|pizza|rosca|linhas?|barras?( horizontais)?|area|donut|pie|line)$/.test(request)) {
    return { chartType: detectChartType(request, 1, false) };
  }
}

export function assistantIntent(text: string) {
  const norm = normalizePtEn(text).replace(/[?!.,]+$/, '').replace(/\s+/g, ' ');
  if (/^(como |onde |o que |pra que |para que )/.test(norm)) return 'help';
  if (countDocuments(text)) return 'data';
  const panel = /\b(dash(?:boards?)?|painel|paineis)\b/.test(norm);
  const chart = /\b(graficos?|chart)\b/.test(norm);
  if (/\b(exclu\w*|apag\w*|delet\w*|remov\w*|renome\w*)\b/.test(norm)) return 'manage';
  if (/\b(modelos?|templates?)\b/.test(norm)) return 'templates';
  if (/\b(abrir|abra|abre|acessar|buscar|busca|encontrar)\b/.test(norm) ||
      (panel && /\b(quais|listar|lista|meus|disponiveis|salvos|ver|mostra|mostre)\b/.test(norm)
        && !/\b(criar?|novo|montar?)\b/.test(norm))) return 'open';
  if (/\b(por (mes|dia|regiao|produto|cliente|categoria|usuario|equipe|estado|cidade)|ranking|top\s*\d+|metricas?|total de|acessos?|erros?|a cada|mais acess\w*)\b/.test(norm)) return 'data';
  if (/\bpor\s+[a-z0-9_]+/.test(norm) && !norm.includes('por favor')) return 'data';
  if (/\b(big[ -]?number|numero grande)\b/.test(norm)) return 'data';
  if (panel && !chart) return 'templates';
  if (/^(?:(?:eu |quero |um |novo |criar? |fazer |montar? |gerar? )+)?(?:grafico|chart)$/.test(norm)) return 'chart';
  if (/^(oi|ola|bom dia|boa tarde|boa noite|ajuda|quero ajuda|obrigado|obrigada)$/.test(norm)) return 'greeting';
  if (/\b(mongo(db)?|api|conectar|embed|token|exportar|importar)\b/.test(norm)) return 'help';
  if (chart || /\b(vendas|receita|lucro|pedidos|faturamento|despesas|custos)\b/.test(norm)) return 'data';
  if (/\b(evolucao|comparar|media de|grafico|[a-z]+_[a-z_]+)\b/.test(norm)) return 'data';
  return 'faq';
}


function mongoStages(source: Extract<WidgetSource, { kind: 'mongodb' }>): Record<string, unknown>[] {
  if (source.mode === 'aggregate') {
    const stages = JSON.parse(source.pipelineJson || '[]');
    if (!Array.isArray(stages)) throw new Error('Pipeline inválido');
    const filter = JSON.parse(source.filterJson?.trim() || '{}');
    return filter && typeof filter === 'object' && Object.keys(filter).length ? [{ $match: filter }, ...stages] : stages;
  }
  const filter = JSON.parse(source.filterJson?.trim() || '{}');
  if (!filter || typeof filter !== 'object' || Array.isArray(filter)) throw new Error('Filtro inválido');
  return Object.keys(filter).length ? [{ $match: filter }] : [];
}

export function totalFieldName(prompt: string) {
  const normalized = normalizePtEn(prompt).replace(/[.!?]+$/, '');
  const name = normalized.match(/\b(?:total|soma)\s+(?:de|dos?|das?)\s+([\w. -]+)$/)?.[1]?.trim();
  if (!name || /\b(por|com|em|top|pela|pelas|metrica|metricas|e)\b/.test(name)
      || splitNlClauses(prompt).length !== 1) return undefined;
  return name;
}

// Compare the whole leaf, not isolated words like "supplier" or a shared "data" prefix.
export function totalCandidates(entry: SemanticSourceEntry, name: string) {
  const normalized = normalizePtEn(name);
  const exact = entry.fields.filter((f) => normalizePtEn(f.name) === normalized);
  if (exact.length) return exact;

  const compact = (s: string) => normalizePtEn(s).replace(/[\s_-]/g, '');
  const prefix = normalized.slice(0, normalized.lastIndexOf('.') + 1);
  const query = compact(normalized.slice(prefix.length));
  if (!query) return [];
  const matches = entry.fields.map((field) => {
    const dot = field.name.lastIndexOf('.') + 1;
    if (prefix && normalizePtEn(field.name.slice(0, dot)) !== prefix) return { field, score: 0 };
    const names = [field.name.slice(dot), ...(prefix ? [] : field.aliases ?? [])];
    let score = 0;
    for (const candidate of names) {
      const key = compact(candidate);
      if (key === query) return { field, score: 1 };
      if (Math.min(key.length, query.length) < 5 || Math.abs(key.length - query.length) > 2) continue;
      const distance = levenshtein(query, key);
      if (distance <= 2) score = Math.max(score, 1 - distance / Math.max(key.length, query.length));
    }
    return { field, score };
  });
  const threshold = matches.some((m) => m.score === 1) ? 1 : 0.8;
  return matches.filter((m) => m.score >= threshold).sort((a, b) => b.score - a.score).map((m) => m.field);
}

// A collection name hints at the subject, never at how documents map to list items.
export function collectionTotalHint(entry: SemanticSourceEntry, name: string): string | undefined {
  if (entry.source.kind !== 'mongodb' || name.includes('.')) return;
  const words = splitIdentifierTokens(entry.source.collection);
  const query = normalizePtEn(name).replace(/[\s_-]/g, '');
  if (query.length < 5 || query.length > 128) return;
  let best = 0;
  let hint: string | undefined;
  for (let start = 0; start < words.length; start++) {
    for (let end = start + 1; end <= words.length; end++) {
      const phrase = words.slice(start, end).join('');
      if (phrase.length > query.length + 3) break;
      const score = Math.max(similarity(query, phrase), similarity(query, phrase + 's'));
      if (score >= 0.7 && score > best) {
        best = score;
        hint = words.slice(start, end).join(' ');
      }
    }
  }
  return hint;
}

function countDocuments(prompt: string) {
  return /^(?:contar|(?:listar |mostrar )?total de) (?:documentos|registros)(?: da colecao)?$/.test(
    normalizePtEn(prompt).replace(/[.!?]+$/, ''),
  );
}

const GROUP_FILLER = new Set([
  'eu', 'quero', 'queria', 'gostaria', 'ver', 'mostrar', 'listar', 'exibir', 'contar', 'grafico',
  'o', 'a', 'os', 'as', 'um', 'uma', 'de', 'do', 'da', 'dos', 'das', 'total', 'soma', 'quantidade',
  'numero', 'contagem',
]);

/** "<assunto> [por <campo>]": the grouping field must be a cataloged dimension. */
export function subjectRequest(prompt: string, entry: SemanticSourceEntry) {
  if (splitNlClauses(prompt).length !== 1) return undefined;
  const text = normalizePtEn(prompt).replace(/[.!?]+$/, '').trim();
  const match = text.match(/^(.*?)\s*\bpor\s+([\w.]+)$/);
  let dimension: SemanticField | undefined;
  if (match) {
    const dimensions = totalCandidates(entry, match[2]).filter((f) => f.kind === 'dimension');
    if (dimensions.length !== 1) return undefined;
    dimension = dimensions[0];
  }
  const words = (match ? match[1] : text).split(/\s+/).filter(Boolean);
  while (words.length && GROUP_FILLER.has(words[0])) words.shift();
  return { subject: words.join(' '), dimension };
}

export function groupedRequest(prompt: string, entry: SemanticSourceEntry) {
  const request = subjectRequest(prompt, entry);
  return request?.dimension ? { subject: request.subject, dimension: request.dimension } : undefined;
}

const MONTHS = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto',
  'setembro', 'outubro', 'novembro', 'dezembro'];
const UNITS: Record<string, string> = { hora: 'hour', horas: 'hour', dia: 'day', dias: 'day',
  semana: 'week', semanas: 'week', mes: 'month', meses: 'month', ano: 'year', anos: 'year' };
const DATE = String.raw`(\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2})`;
const VALUE = String.raw`(?:"([^"]+)"|'([^']+)'|“([^”]+)”|([\w.@-]+))`;
const NOT_VALUES = new Set(['em', 'de', 'do', 'da', 'no', 'na', 'nos', 'nas', 'e', 'desde', 'entre', 'ate',
  'hoje', 'ontem', 'ultimos', 'ultimas', 'ultimo', 'ultima', 'este', 'esta', 'neste', 'nesta', 'onde', 'com', 'por']);
const TIME_UNITS = new Set(['hora', 'dia', 'semana', 'mes', 'ano', 'favor']);

export interface MongoFilterRequest {
  /** The prompt without the filter phrases. */
  cleaned: string;
  stages: Record<string, unknown>[];
  items: MongoChatFilter[];
  labels: string[];
  /** Canonical phrases the chat appends when it rewrites the prompt. */
  phrases: string[];
  /** A value whose field the user must choose, as in "bids da randon". */
  pending?: { value: string; span: string };
}

const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}T00:00:00`;

function parseDay(raw: string): [number, number, number] | undefined {
  const br = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const [y, m, d] = br ? [+br[3], +br[2], +br[1]] : raw.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? [y, m, d] : undefined;
}

function nextDay([y, m, d]: [number, number, number]) {
  const date = new Date(Date.UTC(y, m - 1, d + 1));
  return isoDay(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

export function isDateField(field: SemanticField) {
  return field.kind === 'dimension'
    && /(?:^|[._])(?:date|data|dt|timestamp)|(?:At|_at|Date|Em|_em)$|criad|atualiz|created|updated/i.test(field.name);
}

/**
 * Reads field values and periods from a MongoDB request. Dates become a $match that
 * runs before the aggregation; relative periods use $$NOW so a saved card keeps rolling.
 */
export function extractMongoFilters(
  prompt: string, entry: SemanticSourceEntry, now = new Date(),
  timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  knownValues: Record<string, string[]> = {},
): MongoFilterRequest {
  let text = fold(prompt).replace(/[.!?]+$/, '');
  const stages: Record<string, unknown>[] = [];
  const items: MongoChatFilter[] = [];
  const labels: string[] = [];
  const phrases: string[] = [];
  const add = (field: string, label: string, match: Record<string, unknown>, phrase: string) => {
    stages.push({ $match: match });
    items.push({ field, label, match });
    labels.push(label);
    phrases.push(phrase);
  };
  const fields = entry.fields;
  const dateFields = fields.filter(isDateField);
  const dateField = (hint?: string) => {
    const named = hint && dateFields.find((f) => f.name.toLowerCase() === hint.toLowerCase());
    if (named) return named.name;
    const wanted = hint && /atualiz|updated|modific/i.test(hint) ? /updat|atualiz|modif/i : /creat|criad/i;
    return (dateFields.find((f) => wanted.test(f.name)) ?? dateFields[0])?.name;
  };
  const date = (iso: string) => ({ $dateFromString: { dateString: iso, timezone } });
  const truncNow = (unit: string) => ({ $dateTrunc: { date: '$$NOW', unit, timezone,
    ...(unit === 'week' ? { startOfWeek: 'monday' } : {}) } });
  const consume = (re: RegExp, read: (m: RegExpMatchArray, field: string) => [unknown, unknown, string] | undefined) => {
    for (;;) {
      const m = text.match(re);
      if (!m) return;
      const field = dateField(m[1]);
      const range = field ? read(m, field) : undefined;
      if (!field || !range) return;
      const [from, to, period] = range;
      const label = dateFields.length > 1 && field !== dateField() ? `${field}: ${period}` : period;
      const parts = [from && { $gte: [`$${field}`, from] }, to && { $lt: [`$${field}`, to] }].filter(Boolean);
      add(field, label, { $expr: parts.length === 1 ? parts[0] : { $and: parts } }, m[0].trim());
      text = text.replace(m[0], ' ');
    }
  };
  const names = dateFields.map((f) => f.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const hint = String.raw`(?:(${[...names, String.raw`criad\w*|atualizad\w*|modificad\w*|created|updated`].join('|')})\s+)?`;

  consume(new RegExp(String.raw`\b${hint}(?:n[oa]s?\s+)?ultim[oa]s?\s+(?:(\d+)\s+)?(horas?|dias?|semanas?|mes|meses|anos?)\b`, 'i'),
    (m) => {
      const amount = Number(m[2] ?? 1);
      if (!amount) return undefined;
      const unit = m[3].toLowerCase();
      return [{ $dateSubtract: { startDate: '$$NOW', unit: UNITS[unit], amount } }, null,
        m[2] ? `Últimos ${amount} ${unit}` : `Último ${unit}`];
    });
  consume(new RegExp(String.raw`\b${hint}(?:(hoje)|(ontem)|(?:n?est[ae]|n?ess[ae])\s+(semana|mes|ano))\b`, 'i'),
    (m) => {
      if (m[3]) {
        return [{ $dateSubtract: { startDate: truncNow('day'), unit: 'day', amount: 1 } }, truncNow('day'), 'Ontem'];
      }
      const unit = m[4]?.toLowerCase();
      return [truncNow(unit ? UNITS[unit] : 'day'), null, unit ? `Est${unit === 'semana' ? 'a' : 'e'} ${unit === 'mes' ? 'mês' : unit}` : 'Hoje'];
    });
  consume(new RegExp(String.raw`\b${hint}entre\s+${DATE}\s+e\s+${DATE}\b`, 'i'), (m) => {
    const a = parseDay(m[2]);
    const b = parseDay(m[3]);
    return a && b ? [date(isoDay(...a)), date(nextDay(b)), `De ${m[2]} a ${m[3]}`] : undefined;
  });
  consume(new RegExp(String.raw`\b${hint}(desde|a partir de|apos|depois de|ate|antes de)\s+${DATE}\b`, 'i'), (m) => {
    const day = parseDay(m[3]);
    if (!day) return undefined;
    const kind = m[2].toLowerCase();
    if (kind === 'ate') return [null, date(nextDay(day)), `Até ${m[3]}`];
    if (kind === 'antes de') return [null, date(isoDay(...day)), `Antes de ${m[3]}`];
    if (kind === 'apos' || kind === 'depois de') return [date(nextDay(day)), null, `Depois de ${m[3]}`];
    return [date(isoDay(...day)), null, `Desde ${m[3]}`];
  });
  consume(new RegExp(String.raw`\b${hint}(?:em|de|no mes de|durante)\s+(${MONTHS.join('|')})(?:\s+(?:de\s+)?(\d{4}))?\b`, 'i'),
    (m) => {
      const month = MONTHS.indexOf(m[2].toLowerCase()) + 1;
      // Without a year, the most recent month that has already started.
      const year = m[3] ? Number(m[3]) : now.getFullYear() - (month > now.getMonth() + 1 ? 1 : 0);
      const end = month === 12 ? isoDay(year + 1, 1, 1) : isoDay(year, month + 1, 1);
      const name = MONTHS[month - 1].replace('marco', 'março');
      return [date(isoDay(year, month, 1)), date(end), `${name[0].toUpperCase()}${name.slice(1)} de ${year}`];
    });
  consume(new RegExp(String.raw`\b${hint}(?:em|de|no ano de|durante)\s+((?:19|20)\d{2})\b`, 'i'), (m) => {
    const year = Number(m[2]);
    return [date(isoDay(year, 1, 1)), date(isoDay(year + 1, 1, 1)), String(year)];
  });

  const valueField = (name: string) => {
    const found = totalCandidates(entry, name).filter((f) => f.kind !== 'array');
    return found.length === 1 ? found[0] : undefined;
  };
  const equality = (field: SemanticField, value: string, negate: boolean) => {
    const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const number = Number(value);
    // Text ignores case; a numeric value also matches the number stored as text.
    const condition = Number.isFinite(number)
      ? { $in: [value, number] }
      : { $regex: `^${escaped}$`, $options: 'i' };
    add(field.name, `${field.name} ${negate ? '≠' : '='} ${value}`,
      { [field.name]: negate ? { $not: condition } : condition }, `onde ${field.name} ${negate ? '!=' : '='} "${value}"`);
  };
  const consumeValues = (re: RegExp, read: (m: RegExpMatchArray) => [string, string, boolean] | undefined) => {
    let rest = text;
    for (;;) {
      const m = rest.match(re);
      if (!m) break;
      rest = rest.replace(m[0], ' ');
      const found = read(m);
      const field = found && valueField(found[0]);
      if (!found || !field || NOT_VALUES.has(found[1].toLowerCase()) || valueField(found[1])) continue;
      equality(field, found[1], found[2]);
      text = text.replace(m[0], ' ');
    }
  };
  const value = (m: RegExpMatchArray, at: number) => m[at] ?? m[at + 1] ?? m[at + 2] ?? m[at + 3];
  const OP = String.raw`(!=|<>|==|=|e diferente de|diferente de|nao e|e igual a|igual a|e|for|seja)`;
  consumeValues(new RegExp(String.raw`\b(?:onde|com|quando|cujo|cuja|em que|filtrando)\s+([\w.]+)\s*${OP}\s*${VALUE}`, 'i'),
    (m) => [m[1], value(m, 3), /!=|<>|diferente|nao/i.test(m[2])]);
  consumeValues(new RegExp(String.raw`([\w.]+)\s*(!=|<>|==|=)\s*${VALUE}`, 'i'),
    (m) => [m[1], value(m, 3), /!=|<>/.test(m[2])]);
  consumeValues(new RegExp(String.raw`\bpor\s+([\w.]+)\s+(?:=\s*)?${VALUE}`, 'i'), (m) => {
    const field = valueField(m[1]);
    return field?.kind === 'dimension' ? [m[1], value(m, 2), false] : undefined;
  });

  const tidy = (raw: string) => raw.replace(/\s+/g, ' ').replace(/(?:\s+(?:e|em|de|do|da|onde|com|no|na))+\s*$/i, '').trim();
  let cleaned = tidy(text);

  // A value with no field: "bids da randon" or "bids por randon".
  let pending: MongoFilterRequest['pending'];
  const lower = cleaned.toLowerCase();
  const byValue = lower.match(/\bpor\s+([\w.@-]+)$/);
  if (byValue && !TIME_UNITS.has(byValue[1]) && !totalCandidates(entry, byValue[1]).length) {
    pending = { value: cleaned.slice(byValue.index! + 4).trim(), span: cleaned.slice(byValue.index!) };
  } else {
    const body = lower.replace(/\s*\bpor\s+[\w.]+$/, '');
    const of = body.match(/^(.*?\S)\s+(?:do|da|de|dos|das|para|pra|pro)\s+(.+)$/);
    if (of) {
      const lead = of[1].split(/\s+/).filter((w) => !GROUP_FILLER.has(w));
      const rest = of[2].trim();
      if (lead.length && !/^(?:colecao|itens|documentos|registros)\b/.test(rest)
          && !totalCandidates(entry, rest).length && !/^(?:media|maximo|minimo|soma)\b/.test(rest)) {
        const span = cleaned.slice(of[1].length, body.length).trim();
        pending = { value: span.replace(/^\S+\s+/, ''), span };
      }
    }
  }
  // A value seen in exactly one field (index or sample) needs no question.
  if (pending) {
    const wanted = pending.value.toLowerCase();
    const owners = Object.entries(knownValues).flatMap(([name, values]) => {
      const exact = values.find((v) => v.toLowerCase() === wanted);
      const field = exact !== undefined ? valueField(name) : undefined;
      return field ? [{ field, exact: exact! }] : [];
    });
    if (owners.length === 1) {
      equality(owners[0].field, owners[0].exact, false);
      cleaned = tidy(cleaned.replace(pending.span, ' '));
      pending = undefined;
    }
  }
  return { cleaned, stages, items, labels, phrases, pending };
}

/** One filter object, editable in the card. Repeated keys such as $expr go under $and. */
export function combineMongoFilters(filters: MongoChatFilter[]): Record<string, unknown> {
  const keys = filters.flatMap((f) => Object.keys(f.match));
  if (new Set(keys).size === keys.length) return Object.assign({}, ...filters.map((f) => f.match));
  return { $and: filters.map((f) => f.match) };
}

/** Rewrites the prompt once the user says which field holds the pending value. */
export function withFilterValue(prompt: string, entry: SemanticSourceEntry, field: string) {
  const request = extractMongoFilters(prompt, entry);
  if (!request.pending) return prompt;
  const base = request.cleaned.replace(request.pending.span, ' ').replace(/\s+/g, ' ').trim();
  return [base, ...request.phrases, `onde ${field} = "${request.pending.value}"`].join(' ');
}

// A global total has one output row. Never sum the first 20 groups of a ranking.
function mongoTotal(prompt: string, entry: SemanticSourceEntry, field: SemanticField | null,
  options: ChartRefinement, group?: SemanticField): NlParseResult | null {
  if (entry.source.kind !== 'mongodb' || field?.kind === 'dimension' || (options.topN && !group)) return null;
  const path = field ? '$' + field.name : '';
  const isList = field?.kind === 'array';
  const base = !field ? `Documentos em ${entry.source.collection}` : isList ? `Total de itens em ${field.name}` : `Total de ${field.name}`;
  const title = !group ? base : !field ? `Documentos por ${group.name}` : `${base} por ${group.name}`;
  const chartType = options.chartType ?? (group ? 'bar' : 'big-number');
  const stages = mongoStages(entry.source);
  const key = group ? '$' + group.name : 'Total';
  if (!field) {
    stages.push({ $group: { _id: key, total: { $sum: 1 } } });
  } else if (isList) {
    stages.push({ $match: { $expr: { $isArray: path } } });
    stages.push({ $group: { _id: key, total: { $sum: { $size: path } } } });
  } else {
    stages.push({ $match: { [field.name]: { $exists: true, $ne: null } } });
    stages.push({ $group: { _id: key, total: { $sum: { $toDouble: path } } } });
  }
  const limit = group ? options.topN ?? 20 : 1;
  if (group) stages.push({ $sort: { total: -1 } }, { $limit: limit });
  const widget: DashboardWidget = {
    id: makeWidgetId(0), title, text: '', chartOverride: chartType, span: 1,
    source: { ...entry.source, mode: 'aggregate', pipelineJson: JSON.stringify(stages, null, 2),
      labelField: '_id', valueFields: 'total', limit },
  };
  const clause: NlParsedClause = {
    raw: prompt, title, agg: field ? 'sum' : 'count', deriveErrorRate: false, normalizePct: false,
    chartType, dimensionLabel: group?.name ?? '', requestedMetrics: field ? [field.name] : [], matchedSource: entry,
    alternateSources: [], topN: group ? options.topN : undefined,
    matchedDimension: group ? { raw: group.name, field: group.name, score: 1 } : null,
    matchedMetrics: field ? [{ raw: field.name, field: field.name, score: 1 }] : [],
    mode: 'source', widget, summary: !field ? 'Um por documento' : isList ? 'Soma das quantidades de itens' : 'Soma dos valores numéricos',
  };
  return { prompt, clauses: [clause], widgets: [widget], suggestedDashboardName: title };
}

/**
 * The chat must never promote a parser illustration to a connected dashboard.
 * Saved filters apply unless the prompt filters the same field again.
 */
export function parseSelectedSource(
  prompt: string, entry: SemanticSourceEntry, options: ChartRefinement = {}, saved: MongoChatFilter[] = [],
  knownValues: Record<string, string[]> = {},
): NlParseResult | null {
  if (entry.source.kind !== 'mongodb') return parseSelectedCore(prompt, entry, options, false);
  const filters = extractMongoFilters(prompt, entry, undefined, undefined, knownValues);
  if (filters.pending || (filters.items.length && !filters.cleaned)) return null;
  const applied = [...saved.filter((f) => !filters.items.some((i) => i.field === f.field)), ...filters.items];
  const result = parseSelectedCore(filters.cleaned, entry, options, applied.length > 0);
  if (!result) return null;
  // The source's own stages are already in the pipeline; the card filter holds only the chat filters.
  const filterJson = applied.length ? JSON.stringify(combineMongoFilters(applied), null, 2) : undefined;
  const suffix = applied.length ? ` · ${applied.map((f) => f.label).join(' · ')}` : '';
  for (const clause of result.clauses) {
    const source = clause.widget.source;
    if (source?.kind === 'mongodb') clause.widget.source = { ...source, filterJson };
    clause.raw = prompt;
    clause.title += suffix;
    clause.widget.title = clause.title;
  }
  return { ...result, prompt, suggestedDashboardName: result.suggestedDashboardName + suffix, filters: applied };
}

function parseSelectedCore(
  prompt: string, entry: SemanticSourceEntry, options: ChartRefinement, filtered: boolean,
): NlParseResult | null {
  if (entry.source.kind === 'mongodb' && countDocuments(prompt)) {
    try {
      return mongoTotal(prompt, entry, null, options);
    } catch {
      return null;
    }
  }
  const request = entry.source.kind === 'mongodb' ? subjectRequest(prompt, entry) : undefined;
  // "Contar por X" (no subject) keeps the generic parser. A bare subject needs a filter.
  const grouped = request?.subject && (request.dimension || filtered) ? request : undefined;
  if (grouped) {
    const { subject, dimension } = grouped;
    if (/^(?:documentos|registros)(?: da colecao)?$/.test(subject)) {
      try {
        return mongoTotal(prompt, entry, null, options, dimension);
      } catch {
        return null;
      }
    }
    const candidates = totalCandidates(entry, subject);
    // Metrics and phrases like "média de x" keep the generic parser; the chat asks about the rest.
    if (candidates.length === 1 && candidates[0].kind === 'array') {
      try {
        return mongoTotal(prompt, entry, candidates[0], options, dimension);
      } catch {
        return null;
      }
    }
  }
  const name = totalFieldName(prompt);
  if (entry.source.kind === 'mongodb' && name) {
    const candidates = totalCandidates(entry, name);
    if (candidates.length !== 1) return null;
    try {
      return mongoTotal(prompt, entry, candidates[0], options);
    } catch {
      return null;
    }
  }
  const result = parseNaturalLanguageDash(prompt, [entry], options);
  if (!result.clauses.length) return null;
  for (const clause of result.clauses) {
    const source = clause.widget.source;
    if (clause.mode !== 'source' || !source || clause.matchedSource?.id !== entry.id) return null;
    const explicit = extractExplicitMetrics(clause.raw.split(/\s+por\s+/i)[0]);
    if (explicit.length > clause.matchedMetrics.length) return null;
    for (const metric of clause.matchedMetrics) {
      if (metric.field === 'count' && clause.agg === 'count' && source.kind === 'mongodb') continue;
      if (!entry.fields.some((f) => f.kind === 'metric' && f.name === metric.field)) return null;
    }
    if (clause.filter && !entry.fields.some((f) => f.name === clause.filter?.field)) return null;
    const group = normalizePtEn(clause.raw).match(/\bpor\s+([\w.]+)/)?.[1];
    if (group && group !== 'favor') {
      const dimension = entry.fields.find((f) => f.name === clause.matchedDimension?.field);
      if (!dimension || dimension.kind !== 'dimension' || scoreFieldMatch(group, dimension) < 0.8) return null;
    }
    if (source.kind === 'mongodb' && entry.source.kind === 'mongodb') {
      // Keep filters and existing stages (including array expansion) from the chosen source.
      try {
        const stages = mongoStages(entry.source);
        source.pipelineJson = JSON.stringify([...stages, ...JSON.parse(source.pipelineJson!)], null, 2);
      } catch {
        return null;
      }
    }
  }
  return result;
}
