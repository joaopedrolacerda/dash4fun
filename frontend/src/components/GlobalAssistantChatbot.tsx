import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Database,
  LayoutDashboard,
  MessageCircle,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { fetchMongoCollections, fetchMongoValues, inspectMongoSource } from '../api/client';
import {
  collectDatabases, databaseKey, loadCollectionFilters, saveCollectionFilters, type MongoChatFilter,
} from './MongoDatabaseStore';
import type { SelectableRoute } from './CustomRoutesStore';
import type { DashboardWidget } from './DashBuilderView';
import {
  createCustomDashboard,
  createDashboardFromTemplate,
  DASHBOARD_TEMPLATES,
  QUICK_BLOCK_PRESETS,
  type DashboardRecord,
} from './DashboardsStore';
import {
  buildNlDashboardRecord,
  assistantIntent,
  readRefinement,
  type ChartRefinement,
  parseSelectedSource,
  collectionTotalHint,
  extractMongoFilters,
  isDateField,
  subjectRequest,
  withFilterValue,
  totalFieldName,
  totalCandidates,
} from './NlDashParser';
import {
  collectAllSemanticSources,
  loadSemanticCatalog,
  buildInspectedEntry,
  type SemanticSourceEntry,
} from './SemanticCatalogStore';

export type ChatbotMode = 'faq' | 'nl' | 'create-dash' | 'create-chart';
type NavTab = 'dash' | 'studio' | 'routes' | 'catalog';

interface ChatAction {
  label: string;
  variant?: 'primary' | 'secondary';
  onClick: () => void;
}

interface ChatMessage {
  id: string;
  role: 'bot' | 'user';
  text: string;
  actions?: ChatAction[];
  sourceId?: string;
}

interface FaqEntry {
  id: string;
  chip: string;
  keywords: string[];
  answer: string;
  actionType?: 'routes' | 'embed' | 'catalog' | 'create-dash' | 'create-chart' | 'studio';
  actionLabel?: string;
}

const FAQ_ENTRIES: FaqEntry[] = [
  {
    id: 'how-dash',
    chip: 'Como criar um dash',
    keywords: ['dashboard', 'dash', 'painel', 'criar dash', 'novo dash', 'template', 'comecar'],
    answer:
      'Na aba Dashboards você pode: 1) clicar em um template pronto (Comercial, Marketing ou Executivo), 2) clicar em "+ Novo Dashboard" ou 3) usar o modo "Criar Dashboard" aqui mesmo no chat! Dentro do canvas, use "+ Adicionar gráfico" e arraste os cards para reordenar.',
    actionType: 'create-dash',
    actionLabel: 'Criar Dashboard agora',
  },
  {
    id: 'routes',
    chip: 'Conectar API / Polling',
    keywords: [
      'api',
      'rota',
      'route',
      'http',
      'rest',
      'gcp',
      'bigquery',
      'mcp',
      'conectar',
      'fonte',
      'base',
      'readonly',
      'somente leitura',
      'polling',
      'tempo',
      'intervalo',
      'atualizar',
      'segundos',
      'minutos',
      'auto',
      'live',
      'tempo real',
      'mongo',
      'mongodb',
      'banco',
      'database',
      'collection',
      'colecao',
      'aggregate',
    ],
    answer:
      'Você pode conectar uma URL HTTP direta, um banco MongoDB (nativo e somente leitura via MONGODB_URI em backend/.env) ou uma rota salva em "Fontes & Rotas" — direto no card (1. Dados → API / Rota) ou em "+ Adicionar gráfico". Todos aceitam detecção automática de campos e polling (10s, 30s, 1 min, 5 min ou 15 min) com pausa/retomada no topo.',
    actionType: 'routes',
    actionLabel: 'Ir para Fontes & Rotas',
  },
  {
    id: 'syntax',
    chip: 'Sintaxe de texto',
    keywords: ['sintaxe', 'texto', 'dsl', 'markdown', 'csv', 'formato', 'sankey', 'treemap', 'exemplo', 'escrever'],
    answer:
      'O motor é 100% determinístico (sem IA). Exemplos:\n• Ranking: "Ana 45 mil, Bruno 62 mil"\n• Pizza %: "SP 45% RJ 30% MG 25%"\n• Meta: "atingimos 82 mil de 100 mil"\n• Sankey: "A -> B: 100"\n• Treemap: "Empresa > Tech: 18"\n• Vários blocos: separe com "---".',
    actionType: 'create-chart',
    actionLabel: 'Montar gráfico pelo chat',
  },
  {
    id: 'transform',
    chip: 'Tratar dados / LTTB',
    keywords: ['tratar', 'transform', 'filtro', 'filtrar', 'ordenar', 'sort', 'top', 'lttb', 'agrupar', 'escala', 'performance', 'media', 'acumulado'],
    answer:
      'Ao clicar em Editar em qualquer card (ou na etapa "2. Tratar" em Criar Gráfico), você pode aplicar filtros, ordenação, Top-N, média móvel e acumulado. O downsampling LTTB (max_points) mantém gráficos suaves mesmo com milhares de pontos.',
    actionType: 'studio',
    actionLabel: 'Abrir Criar Gráfico',
  },
  {
    id: 'secrets',
    chip: 'Segurança & Key Vault',
    keywords: [
      'seguranca',
      'segredo',
      'secret',
      'keyvault',
      'vault',
      'azure',
      'gcp',
      'chave',
      'senha',
      'token',
      'env',
      'ssrf',
      'proxy',
    ],
    answer:
      'Use o SecretResolver no backend Rust para nunca expor chaves no navegador! Nos cards HTTP (modo "Backend Seguro") e MongoDB, informe apenas a referência: env://CHAVE, file://arquivo, azure-kv://segredo, gcp-sm://segredo ou vault://caminho#campo. O backend tem cache curto, invalidação automática em 401 e proteção anti-SSRF.',
    actionType: 'routes',
    actionLabel: 'Ir para Fontes & Rotas',
  },
  {
    id: 'embed',
    chip: 'Embed & Iframe',
    keywords: ['embed', 'iframe', 'jwt', 'token', 'incorporar', 'site', 'externo', 'csp', 'compartilhar'],
    answer:
      'Clique em "Embed / Iframe" no topo para gerar um JWT HS256 com parâmetros travados (locked_params) e copiar o snippet HTML/JS/Node/Python/cURL. O token pode ir via #token= (fora dos logs HTTP) ou handshake postMessage.',
    actionType: 'embed',
    actionLabel: 'Abrir Embed / Iframe',
  },
  {
    id: 'style',
    chip: 'Personalizar cores',
    keywords: ['cor', 'cores', 'estilo', 'visual', 'tema', 'preset', 'titulo', 'largura', 'coluna'],
    answer:
      'No drawer lateral do card (aba "3. Visual") você aplica presets completos em 1 clique, ajusta paleta, destaques, rótulos e bordas. Na aba "1. Dados" também pode trocar o título, tipo de gráfico e largura (1 col / 2 cols).',
    actionType: 'catalog',
    actionLabel: 'Ver galeria de gráficos',
  },
];

type ChartGoalId = 'ranking' | 'evolution' | 'share' | 'number' | 'kpi' | 'flow' | 'hierarchy';
type ChartWizardStep = 'goal' | 'variant' | 'title' | 'data' | 'done';

const CHART_GOALS: Record<
  ChartGoalId,
  {
    label: string;
    variants: { id: string; label: string }[];
    defaultTitle: string;
    example: string;
    prompt: string;
    unit?: string;
  }
> = {
  ranking: {
    label: 'Ranking / Comparação',
    variants: [
      { id: 'bar-horizontal', label: 'Barras Horizontais' },
      { id: 'bar', label: 'Barras Verticais' },
      { id: 'lollipop', label: 'Lollipop' },
    ],
    defaultTitle: 'Ranking de Vendedores',
    example: 'Ana 45 mil, Bruno 62 mil, Carla 38 mil, Diego 54 mil',
    prompt: 'Informe os itens e valores (ex: Ana 45 mil, Bruno 62 mil):',
  },
  evolution: {
    label: 'Evolução no tempo',
    variants: [
      { id: 'line', label: 'Linha' },
      { id: 'area', label: 'Área' },
      { id: 'spline', label: 'Curva suave' },
    ],
    defaultTitle: 'Receita Mensal',
    example: 'Jan 120, Fev 150, Mar 142, Abr 195',
    prompt: 'Informe período e valor (ex: Jan 120, Fev 150, Mar 142):',
  },
  share: {
    label: 'Partes (%)',
    variants: [
      { id: 'donut', label: 'Rosca (Donut)' },
      { id: 'pie', label: 'Pizza' },
      { id: 'semi-donut', label: 'Meia-Rosca' },
    ],
    defaultTitle: 'Participação por Região',
    example: 'SP 45% RJ 30% MG 25%',
    prompt: 'Informe categorias e percentuais (ex: SP 45% RJ 30% MG 25%):',
    unit: '%',
  },
  number: {
    label: 'Big Number',
    variants: [{ id: 'big-number', label: 'Número em destaque' }],
    defaultTitle: 'Pedidos',
    example: '12840',
    prompt: 'Qual valor quer destacar? Por exemplo, 12840.',
  },
  kpi: {
    label: 'Meta / KPI',
    variants: [
      { id: 'bullet', label: 'Bullet' },
      { id: 'gauge', label: 'Gauge' },
      { id: 'progress-ring', label: 'Anel' },
    ],
    defaultTitle: 'Meta de Vendas',
    example: 'atingimos 82 mil de 100 mil',
    prompt: 'Diga quanto atingiu da meta (ex: atingimos 82 mil de 100 mil):',
  },
  flow: {
    label: 'Fluxo / Funil',
    variants: [
      { id: 'sankey', label: 'Sankey' },
      { id: 'funnel', label: 'Funil' },
    ],
    defaultTitle: 'Funil de Conversão',
    example: 'Tráfego -> Site: 1000\nSite -> Carrinho: 320\nCarrinho -> Compra: 140',
    prompt: 'Digite passagens como Origem -> Destino: valor:',
  },
  hierarchy: {
    label: 'Hierarquia',
    variants: [
      { id: 'treemap', label: 'Treemap' },
      { id: 'sunburst', label: 'Sunburst' },
      { id: 'tree', label: 'Árvore' },
    ],
    defaultTitle: 'Headcount por Área',
    example: 'Empresa > Tech > Backend: 18\nEmpresa > Tech > Frontend: 12\nEmpresa > Vendas > Enterprise: 15',
    prompt: 'Use ">" para níveis (ex: Empresa > Tech > Backend: 18):',
  },
};

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function makeMsgId(): string {
  return `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function initialMessages(): ChatMessage[] {
  return [
    {
      id: 'welcome',
      role: 'bot',
      text: 'Olá! Posso abrir um painel, sugerir um modelo ou montar um gráfico. Experimente “meus dashboards” ou “vendas por mês”.',
    },
  ];
}

interface GlobalAssistantChatbotProps {
  open: boolean;
  onNewSource: (currentId: string) => void;
  requestedSource: string | null;
  requestedMode: ChatbotMode | null;
  onOpenChange: (open: boolean) => void;
  onConsumeMode: () => void;
  dashboards: DashboardRecord[];
  activeDashboardId: string | null;
  routes: SelectableRoute[];
  currentTab: NavTab;
  onOpenDashboard: (id: string) => void;
  onCreateDashboard: (dash: DashboardRecord) => void;
  onAddWidgetToDashboard: (widget: DashboardWidget) => void;
  onAddWidgetsToDashboard?: (widgets: DashboardWidget[]) => void;
  onOpenInStudio: (text: string, chartType: string) => void;
  onNavigate: (tab: NavTab) => void;
  onOpenEmbed: () => void;
}

function sourceName(entry: SemanticSourceEntry) {
  const source = entry.source;
  if (source.kind === 'mongodb') {
    return `MongoDB · ${source.database}.${source.collection} · ${source.uriEnv || 'MONGODB_URI'}`;
  }
  if (source.kind === 'http') {
    try {
      const url = new URL(source.url);
      return `HTTP · ${url.host}${url.pathname}`;
    } catch {
      return 'HTTP · endereço inválido';
    }
  }
  return entry.label;
}

export function GlobalAssistantChatbot({
  open,
  requestedMode,
  requestedSource,
  onNewSource,
  onOpenChange,
  onConsumeMode,
  dashboards,
  activeDashboardId,
  routes,
  currentTab,
  onOpenDashboard,
  onCreateDashboard,
  onAddWidgetToDashboard,
  onAddWidgetsToDashboard,
  onOpenInStudio,
  onNavigate,
  onOpenEmbed,
}: GlobalAssistantChatbotProps) {
  const [mode, setMode] = useState<ChatbotMode>('faq');
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [input, setInput] = useState('');

  // Semantic catalog & NL builder state
  const [catalogEntries, setCatalogEntries] = useState<SemanticSourceEntry[]>(() =>
    loadSemanticCatalog(),
  );
  const [nlInput, setNlInput] = useState('');
  const allSemanticSources = collectAllSemanticSources(catalogEntries, routes, dashboards);
  const [sourceId, setSourceId] = useState('');
  const databases = collectDatabases(allSemanticSources);
  const otherSources = allSemanticSources.filter((entry) => entry.source.kind !== 'mongodb');
  const db = databases.find((base) => databaseKey(base) === sourceId);
  const [collections, setCollections] = useState<string[]>([]);
  const [collection, setCollection] = useState('');
  const [manualCollection, setManualCollection] = useState('');
  const [loadingCollections, setLoadingCollections] = useState(false);
  const [listStatus, setListStatus] = useState('');
  const [reload, setReload] = useState(0);
  const [inspected, setInspected] = useState<SemanticSourceEntry>();
  const selected = db ? inspected : otherSources.find((entry) => entry.id === sourceId);
  const metrics = selected?.fields.filter((f) => f.kind === 'metric') ?? [];
  const lists = selected?.fields.filter((f) => f.kind === 'array') ?? [];
  const [fieldQuery, setFieldQuery] = useState('');
  // Sample values stay in memory only; they are never written to the catalog.
  const [fieldValues, setFieldValues] = useState<Record<string, string[]>>({});
  const fieldValuesRef = useRef<Record<string, string[]>>({});
  // Where each list came from: every value (index) or a random sample of the collection.
  const [valueOrigin, setValueOrigin] = useState<Record<string, { source: 'index' | 'sample' | 'inspect'; complete: boolean }>>({});
  const [sampledDocs, setSampledDocs] = useState(0);
  const [loadingValues, setLoadingValues] = useState(false);
  const showValues = (values: Record<string, string[]>) => {
    fieldValuesRef.current = values;
    setFieldValues(values);
  };
  const [filterField, setFilterField] = useState('');
  const [filterValue, setFilterValue] = useState('');
  const nearbyFields = selected && fieldQuery.trim() ? totalCandidates(selected, fieldQuery) : [];
  const [refreshingFields, setRefreshingFields] = useState(false);
  const inspection = useRef<AbortController | null>(null);
  const dimensions = selected?.fields.filter((f) => f.kind === 'dimension') ?? [];

  const database = db?.database;
  const uriEnv = db?.uriEnv;
  // Filters saved for the chosen collection apply to every new chart until removed.
  const [savedFilters, setSavedFilters] = useState<MongoChatFilter[]>([]);
  const savedFiltersRef = useRef<MongoChatFilter[]>([]);
  useEffect(() => {
    const filters = uriEnv && database && collection ? loadCollectionFilters({ uriEnv, database }, collection) : [];
    savedFiltersRef.current = filters;
    setSavedFilters(filters);
  }, [uriEnv, database, collection]);
  const keepFilters = (filters: MongoChatFilter[]) => {
    if (!uriEnv || !database || !collection) return;
    saveCollectionFilters({ uriEnv, database }, collection, filters);
    savedFiltersRef.current = filters;
    setSavedFilters(filters);
  };
  useEffect(() => {
    setCollections([]);
    setCollection('');
    setManualCollection('');
    setInspected(undefined);
    setFieldQuery('');
    setRefreshingFields(false);
    setListStatus('');
    setLoadingCollections(false);
    if (!open || !database || !uriEnv) return;
    const controller = new AbortController();
    setLoadingCollections(true);
    fetchMongoCollections({ database, uri_env: uriEnv }, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setCollections(result.collections);
      setListStatus(result.collections.length ? '' : 'Nenhuma coleção encontrada.');
    }).catch((err) => {
      if (!controller.signal.aborted) setListStatus(err instanceof Error ? err.message : 'Erro ao listar coleções.');
    }).finally(() => {
      if (!controller.signal.aborted) setLoadingCollections(false);
    });
    return () => {
      controller.abort();
      inspection.current?.abort();
    };
  }, [open, database, uriEnv, reload]);

  useEffect(() => {
    if (!open) {
      setSourceId('');
      clearSourceActions();
    } else {
      setCatalogEntries(loadSemanticCatalog());
    }
  }, [open]);

  // Create-dashboard wizard state
  const [dashStep, setDashStep] = useState<'type' | 'custom' | 'name' | 'done'>('type');
  const [dashTemplateId, setDashTemplateId] = useState<string>('comercial');
  const [dashNameDraft, setDashNameDraft] = useState('');
  const [pickedBlockIds, setPickedBlockIds] = useState<string[]>(['ranking', 'share']);
  const [pickedRouteIds, setPickedRouteIds] = useState<string[]>([]);

  // Create-chart wizard state
  const [chartStep, setChartStep] = useState<ChartWizardStep>('goal');
  const [chartGoal, setChartGoal] = useState<ChartGoalId | null>(null);
  const [chartVariant, setChartVariant] = useState('');
  const [chartTitle, setChartTitle] = useState('');
  const [chartData, setChartData] = useState('');
  const [generatedChart, setGeneratedChart] = useState<{ text: string; chartType: string } | null>(null);

  const feedRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [messages, mode, dashStep, chartStep, open]);

  useEffect(() => {
    if (open && requestedMode) {
      if (requestedSource !== null) {
        setMode('nl');
        setSourceId(requestedSource);
      } else startMode(requestedMode);
      onConsumeMode();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, requestedMode, requestedSource]);

  const append = (msg: Omit<ChatMessage, 'id'>) => {
    setMessages((prev) => [...prev, { ...msg, id: makeMsgId() }]);
  };

  const draft = useRef<{ prompt: string; options: ChartRefinement } | null>(null);

  const clearSourceActions = () => {
    draft.current = null;
    setMessages((old) => old.map((m) => m.sourceId ? { ...m, actions: undefined } : m));
  };

  const resetAll = () => {
    setSourceId('');
    draft.current = null;
    setInput('');
    setNlInput('');
    setMode('faq');
    setDashStep('type');
    setDashNameDraft('');
    setPickedBlockIds(['ranking', 'share']);
    setPickedRouteIds([]);
    setChartStep('goal');
    setChartGoal(null);
    setChartVariant('');
    setChartTitle('');
    setChartData('');
    setGeneratedChart(null);
    setMessages(initialMessages());
  };

  const startMode = (target: ChatbotMode) => {
    setMode(target);
    if (target === 'nl') {
      setCatalogEntries(loadSemanticCatalog());
      append({
        role: 'bot',
        text: 'Escolha uma base e depois uma coleção, ou selecione uma API. Confira os campos antes de enviar o pedido.',
      });
    } else if (target === 'create-dash') {
      setDashStep('type');
      setDashNameDraft('');
      append({
        role: 'bot',
        text: 'Vamos criar um novo dashboard! Os modelos prontos usam dados de exemplo. Para consultar sua base, escolha Criar por texto.',
      });
    } else if (target === 'create-chart') {
      setChartStep('goal');
      setChartGoal(null);
      setChartVariant('');
      setChartTitle('');
      setChartData('');
      setGeneratedChart(null);
      append({
        role: 'bot',
        text: 'Qual objetivo você quer representar nesse gráfico?',
      });
    }
  };

  const makeFaqActions = (entry: FaqEntry): ChatAction[] => {
    if (!entry.actionType || !entry.actionLabel) return [];
    const map: Record<NonNullable<FaqEntry['actionType']>, () => void> = {
      routes: () => {
        onNavigate('routes');
        onOpenChange(false);
      },
      embed: () => {
        onOpenEmbed();
        onOpenChange(false);
      },
      catalog: () => {
        onNavigate('catalog');
        onOpenChange(false);
      },
      studio: () => {
        onNavigate('studio');
        onOpenChange(false);
      },
      'create-dash': () => startMode('create-dash'),
      'create-chart': () => startMode('create-chart'),
    };
    return [{ label: entry.actionLabel, variant: 'primary', onClick: map[entry.actionType] }];
  };

  const pushWidgets = (widgets: DashboardWidget[]) => {
    if (onAddWidgetsToDashboard) {
      onAddWidgetsToDashboard(widgets);
    } else {
      widgets.forEach((w) => onAddWidgetToDashboard(w));
    }
  };

  const runNlParser = (rawPrompt: string, options: ChartRefinement = {}, refreshedSource?: SemanticSourceEntry) => {
    const entry = refreshedSource ?? selected;
    const clean = rawPrompt.trim();
    if (!clean) return;
    clearSourceActions();
    setMode('nl');
    if (!entry) {
      setNlInput(clean);
      append({ role: 'bot', text: 'Escolha a fonte de dados abaixo e reenvie o pedido.' });
      return;
    }
    const saved = entry.source.kind === 'mongodb' ? savedFiltersRef.current : [];
    if (saved.length && /^(?:limpar|remover|tirar|apagar)\s+(?:os\s+)?filtros?$/.test(normalize(clean))) {
      keepFilters([]);
      append({ role: 'bot', text: 'Filtros removidos. Os próximos gráficos usam a coleção inteira.' });
      return;
    }
    const result = parseSelectedSource(clean, entry, options, saved, fieldValuesRef.current);
    if (!result) {
      setNlInput(clean);
      const name = totalFieldName(clean);
      const candidates = name ? totalCandidates(entry, name) : [];
      let message = 'Não consegui vincular todos os campos. Confira os nomes na fonte selecionada.';
      const ask = (text: string, choices: { label: string; prompt: string }[]) => append({
        role: 'bot', sourceId: entry.id, text,
        actions: choices.map((choice) => ({
          label: choice.label,
          onClick: () => {
            setNlInput('');
            runNlParser(choice.prompt, options, entry);
          },
        })),
      });
      const filters = entry.source.kind === 'mongodb' ? extractMongoFilters(clean, entry, undefined, undefined, fieldValuesRef.current) : undefined;
      if (filters?.pending) {
        const value = filters.pending.value;
        const dimensions = entry.fields.filter((f) => f.kind === 'dimension' && f.name !== '_id'
          && !/(?:At|_at|Date)$|^(?:date|data)$/i.test(f.name));
        if (dimensions.length) {
          ask(`Em qual campo está “${value}”?`,
            dimensions.map((f) => ({ label: f.name, prompt: withFilterValue(clean, entry, f.name) })));
          return;
        }
      }
      const request = filters ? subjectRequest(filters.cleaned, entry) : undefined;
      if (filters && request?.subject && (request.dimension || filters.stages.length)
          && !totalCandidates(entry, request.subject).length) {
        const by = request.dimension ? ` por ${request.dimension.name}` : '';
        const rest = filters.phrases.length ? ' ' + filters.phrases.join(' ') : '';
        const arrays = entry.fields.filter((field) => field.kind === 'array');
        const hint = collectionTotalHint(entry, request.subject);
        ask(
          hint
            ? `“${request.subject}” parece se referir a “${hint}” no nome da coleção. O que você quer contar${by}?`
            : `“${request.subject}” não é um campo desta coleção. O que você quer contar${by}?`,
          [
            { label: 'Um por documento', prompt: `Contar documentos${by || ' da coleção'}${rest}` },
            ...arrays.map((field) => ({ label: `Itens de ${field.name}`, prompt: `Total de ${field.name}${by}${rest}` })),
          ],
        );
        return;
      }
      if (name && entry.source.kind === 'mongodb') {
        if (!candidates.length) {
          const hint = collectionTotalHint(entry, name);
          const arrays = entry.fields.filter((field) => field.kind === 'array');
          if (hint || arrays.length) {
            const choices = [
              { label: 'Um por documento', prompt: 'Contar documentos da coleção' },
              ...arrays.map((field) => ({ label: `Contar itens de ${field.name}`, prompt: `Total de ${field.name}` })),
            ];
            append({
              role: 'bot', sourceId: entry.id,
              text: hint
                ? `“${name}” parece se referir a “${hint}” no nome da coleção. O que você quer contar?`
                : `“${name}” não apareceu na amostra. Quer contar os documentos ou os itens de uma lista?`,
              actions: choices.map((choice) => ({
                label: choice.label,
                onClick: () => {
                  setNlInput('');
                  runNlParser(choice.prompt, options, entry);
                },
              })),
            });
            return;
          }
          message = refreshedSource
            ? `“${name}” não apareceu na amostra de ${entry.source.collection}. Confira o caminho, os filtros e a coleção escolhida.`
            : `Não encontrei “${name}” nos campos cadastrados de ${entry.source.collection}. Atualize os campos para consultar uma amostra dessa coleção e tentar novamente.`;
        } else if (candidates.length > 1) {
          append({
            role: 'bot', sourceId: entry.id,
            text: `Encontrei vários campos parecidos com “${name}”. Qual você quis dizer?`,
            actions: candidates.map((field) => ({
              label: field.name,
              onClick: () => {
                setNlInput('');
                runNlParser(`Total de ${field.name}`, options, entry);
              },
            })),
          });
          return;
        } else if (candidates[0].kind === 'dimension') {
          message = `O campo ${candidates[0].name} está cadastrado como categoria. Para contar registros, peça “Contar por ${candidates[0].name}”.`;
        }
      }
      append({ role: 'bot', text: message + ' Nenhum gráfico foi criado.' });
      return;
    }
    draft.current = { prompt: clean, options };
    if (result.filters && entry.source.kind === 'mongodb') keepFilters(result.filters);

    const chartNames: Record<string, string> = {
      'big-number': 'Big Number', bar: 'Barras', 'bar-horizontal': 'Barras horizontais', line: 'Linha',
      pie: 'Pizza', donut: 'Rosca', area: 'Área', gauge: 'Velocímetro',
    };
    const lines = result.clauses.map((c) => [
      c.title,
      [
        chartNames[c.chartType] ?? c.chartType,
        c.topN && !c.title.startsWith('Top ') ? `Top ${c.topN}` : '',
        c.widget.source?.kind === 'mongodb' && !c.topN
          ? (c.matchedDimension === null && c.widget.source.limit === 1 ? c.summary : 'Até 20 grupos')
          : '',
        c.filter ? `${c.filter.field} ${c.filter.cmp} ${c.filter.value}` : '',
        c.refreshIntervalSec ? `A cada ${c.refreshIntervalSec}s` : '',
        c.matchedMetrics.map((m) => m.field).join(', '),
        c.matchedDimension ? `por ${c.matchedDimension.field}` : '',
      ].filter(Boolean).join(' · '),
    ].join('\n'));

    const actions: ChatAction[] = [
      {
        label:
          result.widgets.length > 1
            ? `Criar Dashboard (${result.widgets.length} cards)`
            : 'Criar novo Dashboard',
        variant: 'primary',
        onClick: () => {
          clearSourceActions();
          const created = buildNlDashboardRecord(result);
          onCreateDashboard(created);
          append({
            role: 'bot',
            text: `Dashboard "${created.name}" criado e aberto com ${created.widgets.length} card(s)!`,
          });
        },
      },
      {
        label:
          dashboards.length > 0
            ? `+ Adicionar ao Dash (${result.widgets.length})`
            : 'Adicionar ao primeiro Dash',
        variant: 'secondary',
        onClick: () => {
          clearSourceActions();
          pushWidgets(result.widgets);
          append({
            role: 'bot',
            text: `${result.widgets.length} card(s) adicionado(s) ao dashboard!`,
          });
        },
      },
    ];

    append({
      role: 'bot',
      sourceId: entry.id,
      text: `Fonte escolhida · ${sourceName(entry)}\n\n${lines.join('\n\n')}\n\nA consulta será executada ao abrir o gráfico.`,
      actions,
    });
  };

  const chooseCollection = async (name: string, retryPrompt = false) => {
    if (!db) return;
    clearSourceActions();
    inspection.current?.abort();
    setCollection(name);
    setInspected(undefined);
    setFieldQuery('');
    showValues({});
    setValueOrigin({});
    setSampledDocs(0);
    setFilterField('');
    setFilterValue('');
    setRefreshingFields(Boolean(name));
    if (!name) return;
    const controller = new AbortController();
    inspection.current = controller;
    const prompt = retryPrompt ? nlInput.trim() : '';
    try {
      const info = await inspectMongoSource({
        uri_env: db.uriEnv, database: db.database, collection: name, mode: 'find', limit: 50,
      }, controller.signal);
      if (controller.signal.aborted) return;
      if (!info.fields) throw new Error('A API precisa ser atualizada para detectar listas.');
      const entry = buildInspectedEntry({
        label: `MongoDB: ${db.database}.${name}`,
        source: { kind: 'mongodb', ...db, collection: name, mode: 'find',
          labelField: info.suggested_label_field || '_id', valueFields: info.suggested_value_fields?.join(', ') || '' },
        stringFields: info.string_fields, numericFields: info.numeric_fields,
        arrayFields: info.fields.filter((field) => field.kind === 'array').map((field) => field.path),
      }, catalogEntries);
      setInspected(entry);
      // Text fields that can filter: not dates, ids or lists.
      const textFields = entry.fields.filter((f) => f.kind === 'dimension' && f.name !== '_id' && !isDateField(f)
        && info.fields.some((field) => field.path === f.name && field.kind === 'text')).map((f) => f.name).slice(0, 20);
      const firstValues: Record<string, string[]> = Object.fromEntries(
        info.fields.filter((field) => textFields.includes(field.path)).map((field) => [field.path, field.values ?? []]));
      showValues(firstValues);
      setValueOrigin(Object.fromEntries(textFields.map((f) => [f, { source: 'inspect' as const, complete: false }])));
      if (textFields.length) {
        setLoadingValues(true);
        try {
          const found = await fetchMongoValues({ uri_env: db.uriEnv, database: db.database, collection: name,
            fields: textFields }, controller.signal);
          if (controller.signal.aborted) return;
          // Keep values from the first documents too: a rare value may miss the random sample.
          const merged = { ...firstValues };
          for (const field of found.fields) {
            merged[field.field] = field.source === 'index'
              ? field.values
              : [...new Set([...field.values, ...(firstValues[field.field] ?? [])])];
          }
          showValues(merged);
          setValueOrigin(Object.fromEntries(found.fields.map((f) => [f.field, { source: f.source, complete: f.complete }])));
          setSampledDocs(found.sampled);
        } catch {
          // Older APIs have no values route: the first documents still help.
        } finally {
          if (!controller.signal.aborted) setLoadingValues(false);
        }
      }
      if (prompt) {
        setNlInput('');
        runNlParser(prompt, {}, entry);
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        append({ role: 'bot', text: err instanceof Error ? err.message : 'Não foi possível atualizar os campos.' });
      }
    } finally {
      if (!controller.signal.aborted) setRefreshingFields(false);
    }
  };

  const handleFaqSubmit = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    append({ role: 'user', text: clean });
    setInput('');

    const norm = normalize(clean);

    const change = readRefinement(clean);
    if (change && draft.current) {
      runNlParser(draft.current.prompt, { ...draft.current.options, ...change });
      return;
    }
    if (change) {
      append({ role: 'bot', text: 'Qual informação você quer visualizar? Por exemplo, “vendas por região em pizza”.' });
      return;
    }

    const intent = assistantIntent(clean);
    if (intent === 'open' || intent === 'templates') {
      draft.current = null;
      const opening = intent === 'open';
      const words = norm.split(/[^a-z0-9]+/).filter((word) =>
        word && !/^(eu|me|meus?|minhas?|quero|ver|por|favor|pode|voce|todos?|quais|sao|os?|as?|de|do|da|um|uma|pra|para|dash|dashboards?|painel|paineis|modelos?|templates?|abrir|abra|abre|acessar|buscar|busca|encontrar|listar|lista|disponiveis|salvos|mostra|mostre|cria|criar|novo|montar|monte|faz|fazer|gera|gerar|chamado|com)$/.test(word));
      const items = opening ? dashboards : DASHBOARD_TEMPLATES;
      const matches = items.filter((item) => words.every((word) => normalize(item.name).includes(word)));
      const choices = matches.length ? matches : items;
      append({
        role: 'bot',
        text: !items.length ? 'Você ainda não tem painéis. Quer criar um?'
          : !matches.length ? 'Não encontrei esse nome. Estas são as opções disponíveis.'
          : opening ? 'Qual painel você quer abrir?' : 'Os modelos usam dados de exemplo. Escolha um para começar.',
        actions: choices.length ? choices.map((item) => ({
          label: item.name,
          onClick: () => {
            if (opening) {
              onOpenDashboard(item.id);
              onOpenChange(false);
            } else {
              setDashTemplateId(item.id);
              setDashNameDraft('');
              setMode('create-dash');
              setDashStep('name');
              append({ role: 'bot', text: 'Modelo selecionado: ' + item.name });
            }
          },
        })) : [{ label: 'Criar dashboard', onClick: () => startMode('create-dash') }],
      });
      return;
    }
    if (intent === 'manage') {
      append({ role: 'bot', text: 'Na aba Dashboards, use os ícones ao lado do nome para renomear ou excluir um painel.' });
      return;
    }
    if (intent === 'greeting') {
      append({ role: 'bot', text: 'O que você quer fazer?', actions: [
        { label: 'Meus dashboards', onClick: () => handleFaqSubmit('Meus dashboards') },
        { label: 'Criar dashboard', onClick: () => startMode('create-dash') },
        { label: 'Criar gráfico', onClick: () => startMode('create-chart') },
      ] });
      return;
    }
    if (intent === 'chart') {
      startMode('create-chart');
      return;
    }
    const knownMetric = allSemanticSources.some((source) =>
      source.fields.some((field) => normalize(field.name) === norm),
    );
    if (intent === 'data' || (intent === 'faq' && (mode === 'nl' || knownMetric))) {
      runNlParser(clean);
      return;
    }

    // Score FAQ entries by keyword hits
    let best: FaqEntry | null = null;
    let bestScore = 0;
    for (const entry of FAQ_ENTRIES) {
      const score = entry.keywords.reduce(
        (acc, kw) => (norm.includes(normalize(kw)) ? acc + kw.length : acc),
        0,
      );
      if (score > bestScore) {
        bestScore = score;
        best = entry;
      }
    }

    if (best && bestScore > 0) {
      append({
        role: 'bot',
        text: best.answer,
        actions: makeFaqActions(best),
      });
      return;
    }

    const pageHint =
      currentTab === 'dash'
        ? activeDashboardId
          ? 'Você está editando um dashboard. Use "+ Adicionar gráfico" ou clique em um card para abrir o drawer lateral.'
          : 'Você está na listagem de dashboards.'
        : currentTab === 'routes'
          ? 'Você está em Fontes & Rotas.'
          : currentTab === 'catalog'
            ? 'Você está na Galeria de gráficos.'
            : 'Você está em Criar Gráfico.';

    append({
      role: 'bot',
      text: `Não encontrei uma resposta exata para "${clean}". ${pageHint} Tente um dos atalhos abaixo ou escolha criar um dashboard/gráfico guiado:`,
      actions: [
        { label: 'Criar Dashboard', variant: 'primary', onClick: () => startMode('create-dash') },
        { label: 'Criar Gráfico', onClick: () => startMode('create-chart') },
      ],
    });
  };

  const handleFaqChip = (entry: FaqEntry) => {
    append({ role: 'user', text: entry.chip });
    append({
      role: 'bot',
      text: entry.answer,
      actions: makeFaqActions(entry),
    });
  };

  const handleFinishCreateDash = () => {
    let created: DashboardRecord;
    if (dashTemplateId === 'custom') {
      const chosenWidgets: DashboardWidget[] = [];
      pickedBlockIds.forEach((bId, idx) => {
        const preset = QUICK_BLOCK_PRESETS.find((p) => p.id === bId);
        if (!preset) return;
        chosenWidgets.push({
          id: `w-${Date.now()}-b-${idx}-${Math.random().toString(36).slice(2, 5)}`,
          text: preset.text,
          chartOverride: preset.chartOverride,
          span: preset.span,
        });
      });
      pickedRouteIds.forEach((rId, idx) => {
        const route = routes.find((r) => r.id === rId);
        if (!route) return;
        chosenWidgets.push({
          id: `w-${Date.now()}-r-${idx}-${Math.random().toString(36).slice(2, 5)}`,
          title: route.label,
          text: '',
          routeId: route.id,
          span: 1,
        });
      });
      created = createCustomDashboard(
        dashNameDraft.trim() || 'Dashboard Personalizado',
        chosenWidgets,
        `Criado pelo Assistente (${chosenWidgets.length} blocos).`,
      );
    } else {
      created = createDashboardFromTemplate(dashTemplateId, dashNameDraft.trim() || undefined);
    }

    onCreateDashboard(created);
    setDashStep('done');
    append({
      role: 'user',
      text: created.name,
    });
    append({
      role: 'bot',
      text: `Dashboard "${created.name}" criado e aberto com ${created.widgets.length} bloco(s)!`,
      actions: [
        { label: 'Criar outro dash', onClick: () => startMode('create-dash') },
        { label: 'Voltar para dúvidas', onClick: () => setMode('faq') },
      ],
    });
  };

  const handleSubmitChartData = () => {
    if (!chartGoal || !chartData.trim()) return;
    const goalDef = CHART_GOALS[chartGoal];
    const safeTitle = chartTitle.trim() || goalDef.defaultTitle;
    const lines: string[] = [`${chartVariant} "${safeTitle}"`];
    if (goalDef.unit) lines.push(`@unit ${goalDef.unit}`);
    if (chartGoal === 'ranking' && chartVariant === 'bar-horizontal') lines.push('@sort desc');
    lines.push(chartGoal === 'kpi' || chartGoal === 'number' ? `${safeTitle}: ${chartData.trim()}` : chartData.trim());
    const text = lines.join('\n');

    setGeneratedChart({ text, chartType: chartVariant });
    setChartStep('done');
    append({ role: 'user', text: chartData.trim() });
    append({
      role: 'bot',
      text: `Gráfico "${safeTitle}" pronto! Onde deseja abrir?`,
      actions: [
        {
          label: dashboards.length > 0 ? 'Adicionar ao Dashboard' : 'Criar Dashboard com ele',
          variant: 'primary',
          onClick: () => {
            onAddWidgetToDashboard({
              id: `w-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              text,
              chartOverride: chartVariant,
              span: 1,
            });
          },
        },
        {
          label: 'Abrir em Criar Gráfico',
          onClick: () => {
            onOpenInStudio(text, chartVariant);
          },
        },
      ],
    });
  };

  return (
    <>
      {!open && (
        <button
          type="button"
          className="chatbot-fab"
          onClick={() => onOpenChange(true)}
          aria-label="Abrir Assistente Dash4Fun"
        >
          <MessageCircle size={18} />
          <span>Assistente</span>
        </button>
      )}

      {open && (
        <section className="chatbot-window" aria-label="Assistente Determinístico Dash4Fun">
          <div className="chatbot-header">
            <div className="chatbot-header-title">
              <Bot size={16} />
              <div>
                <strong>Assistente Dash4Fun</strong>
                <span>100% Determinístico • Sem IA</span>
              </div>
            </div>
            <div className="chatbot-header-actions">
              {mode !== 'faq' && (
                <button
                  type="button"
                  className="icon-btn"
                  title="Menu principal"
                  onClick={() => setMode('faq')}
                >
                  <ArrowLeft size={14} />
                </button>
              )}
              <button type="button" className="icon-btn" title="Reiniciar conversa" onClick={resetAll}>
                <RotateCcw size={13} />
              </button>
              <button
                type="button"
                className="icon-btn"
                title="Fechar assistente"
                onClick={() => onOpenChange(false)}
              >
                <X size={15} />
              </button>
            </div>
          </div>

          <div className="chatbot-mode-strip">
            <button
              type="button"
              className={`seg-btn ${mode === 'faq' ? 'seg-btn-active' : ''}`}
              onClick={() => setMode('faq')}
            >
              Dúvidas
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === 'nl' ? 'seg-btn-active' : ''}`}
              onClick={() => startMode('nl')}
            >
              <Wand2 size={12} /> Criar por texto
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === 'create-dash' ? 'seg-btn-active' : ''}`}
              onClick={() => startMode('create-dash')}
            >
              <LayoutDashboard size={12} /> Dash
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === 'create-chart' ? 'seg-btn-active' : ''}`}
              onClick={() => startMode('create-chart')}
            >
              <Sparkles size={12} /> Gráfico
            </button>
          </div>

          <div className="chatbot-feed" ref={feedRef}>
            {messages.map((m) => (
              <div
                key={m.id}
                className={`chat-bubble ${m.role === 'bot' ? 'chat-bubble-bot' : 'chat-bubble-user'}`}
              >
                <div style={{ whiteSpace: 'pre-line' }}>{m.text}</div>
                {(!m.sourceId || m.sourceId === selected?.id) && m.actions && m.actions.length > 0 && (
                  <div className="chatbot-msg-actions">
                    {m.actions.map((act, idx) => (
                      <button
                        key={act.label + idx}
                        type="button"
                        className={`btn btn-sm ${act.variant === 'primary' ? 'btn-primary' : 'btn-secondary'}`}
                        onClick={act.onClick}
                      >
                        {act.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="chatbot-controls">
            {mode === 'faq' && (
              <>
                <div className="chatbot-chips">
                  {FAQ_ENTRIES.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      className="tpl-chip"
                      onClick={() => handleFaqChip(entry)}
                    >
                      {entry.chip}
                    </button>
                  ))}
                </div>
                <div className="chatbot-input-row">
                  <input
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleFaqSubmit(input)}
                    placeholder="Pergunte algo ou peça 'criar dash'..."
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => handleFaqSubmit(input)}
                    disabled={!input.trim()}
                  >
                    <Send size={13} />
                  </button>
                </div>
              </>
            )}

            {mode === 'nl' && (
              <div className="chatbot-custom-picker">
                <div className="chatbot-nl-bar">
                  <strong><Database size={12} /> Fonte de dados</strong>
                  {db && collection && (
                    <button className="tpl-chip" type="button" disabled={refreshingFields}
                      onClick={() => chooseCollection(collection, true)}>
                      {refreshingFields ? 'Buscando…' : 'Atualizar campos'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="tpl-chip"
                    onClick={() => onNewSource(sourceId)}
                  >
                    <Plus size={12} /> Nova fonte
                  </button>
                </div>

                <select aria-label="Fonte de dados do assistente" value={sourceId}
                  onChange={(event) => {
                    clearSourceActions();
                    setInspected(undefined);
                    setSourceId(event.target.value);
                  }}>
                  <option value="">{databases.length || otherSources.length ? 'Selecione a base ou API' : 'Nenhuma fonte cadastrada'}</option>
                  {databases.map((base) => (
                    <option key={databaseKey(base)} value={databaseKey(base)}>{base.database} · {base.uriEnv}</option>
                  ))}
                  {otherSources.map((entry) => (
                    <option key={entry.id} value={entry.id}>{sourceName(entry)}</option>
                  ))}
                </select>
                {db && (
                  <div className="chat-collections">
                    <select aria-label="Coleção do MongoDB" value={collection}
                      onChange={(e) => chooseCollection(e.target.value)}>
                      <option value="">{loadingCollections ? 'Buscando coleções…' : `Selecione a coleção (${collections.length})`}</option>
                      {collections.map((name) => <option key={name} value={name}>{name}</option>)}
                      {collection && !collections.includes(collection) && <option value={collection}>{collection}</option>}
                    </select>
                    <button type="button" className="tpl-chip" onClick={() => {
                      clearSourceActions();
                      setReload((value) => value + 1);
                    }}>Relistar</button>
                    {listStatus && <small role="status">{listStatus}</small>}
                    {listStatus && (
                      <form onSubmit={(e) => { e.preventDefault(); void chooseCollection(manualCollection.trim()); }}>
                        <input aria-label="Nome da coleção" placeholder="Nome da coleção" value={manualCollection}
                          onChange={(e) => setManualCollection(e.target.value)} />
                        <button className="tpl-chip" disabled={!manualCollection.trim()}>Usar</button>
                      </form>
                    )}
                  </div>
                )}
                {selected && (
                  <div className="chat-source-info">
                    {db && <div className="chatbot-nl-bar">
                      {savedFilters.length ? (
                        <span className="chatbot-chips">
                          <small>Filtros salvos:</small>
                          {savedFilters.map((filter) => (
                            <button key={filter.field} type="button" className="tpl-chip" title="Remover filtro"
                              onClick={() => keepFilters(savedFilters.filter((f) => f !== filter))}>
                              {filter.label} ×
                            </button>
                          ))}
                          <button type="button" className="tpl-chip" onClick={() => keepFilters([])}>Limpar</button>
                        </span>
                      ) : <small>Coleção inteira · sem filtros</small>}
                      <button type="button" className="tpl-chip" onClick={() => setNlInput('Contar documentos da coleção')}>
                        Contar documentos
                      </button>
                    </div>}
                    <details className="examples-disclosure">
                      <summary>{metrics.length} métrica{metrics.length === 1 ? '' : 's'} · {lists.length} lista{lists.length === 1 ? '' : 's'} · {dimensions.length} agrupamento{dimensions.length === 1 ? '' : 's'}</summary>
                      <input type="search" aria-label="Buscar campo da fonte" placeholder="Buscar campo"
                        value={fieldQuery} onChange={(event) => setFieldQuery(event.target.value)} />
                      <div className="chatbot-chips">
                        {[...lists, ...metrics, ...dimensions].filter((field) =>
                          nearbyFields.includes(field) || normalize(field.name).includes(normalize(fieldQuery.trim())),
                        ).map((field) => (
                          <button key={field.name} className="tpl-chip" type="button"
                            disabled={refreshingFields}
                            onClick={() => {
                              if (field.kind === 'dimension') setNlInput((text) => `${text.trim() || 'Contar'} por ${field.name}`);
                              else setNlInput(field.kind === 'array' ? `Total de ${field.name}` : field.name);
                            }}>
                            {field.kind === 'array' ? 'Itens de ' : field.kind === 'dimension' ? 'por ' : ''}{field.name}
                          </button>
                        ))}
                      </div>
                    </details>
                    {db && dimensions.length > 0 && (() => {
                      const filterable = dimensions.filter((f) => f.name !== '_id');
                      const current = filterable.find((f) => f.name === filterField);
                      const addFilter = (phrase: string) => {
                        setNlInput((text) => `${text.trim() || 'Contar documentos da coleção'} ${phrase}`);
                        setFilterValue('');
                      };
                      const periods: [string, string][] = [['Hoje', 'hoje'], ['Ontem', 'ontem'],
                        ['Últimos 7 dias', 'nos últimos 7 dias'], ['Últimos 30 dias', 'nos últimos 30 dias'],
                        ['Este mês', 'este mês'], ['Este ano', 'este ano']];
                      return (
                        <details className="examples-disclosure">
                          <summary>Filtrar por campo</summary>
                          <div className="chatbot-chips">
                            {filterable.map((field) => (
                              <button key={field.name} type="button" disabled={refreshingFields}
                                className={`tpl-chip${field.name === filterField ? ' tpl-chip-active' : ''}`}
                                aria-pressed={field.name === filterField}
                                onClick={() => setFilterField(field.name === filterField ? '' : field.name)}>
                                {field.name}
                              </button>
                            ))}
                          </div>
                          {current && (isDateField(current) ? (
                            <div className="chatbot-chips">
                              {periods.map(([label, phrase]) => (
                                <button key={label} type="button" className="tpl-chip"
                                  onClick={() => addFilter(`${current.name} ${phrase}`)}>{label}</button>
                              ))}
                            </div>
                          ) : (
                            <>
                              <div className="chatbot-chips">
                                {(fieldValues[current.name] ?? []).filter((v) => !v.includes('"')).map((value) => (
                                  <button key={value} type="button" className="tpl-chip"
                                    onClick={() => addFilter(`onde ${current.name} = "${value}"`)}>{value}</button>
                                ))}
                              </div>
                              <form onSubmit={(e) => {
                                e.preventDefault();
                                const value = filterValue.trim().replace(/"/g, '');
                                if (value) addFilter(`onde ${current.name} = "${value}"`);
                              }}>
                                <input aria-label={`Valor de ${current.name}`} placeholder={`Outro valor de ${current.name}`}
                                  value={filterValue} onChange={(e) => setFilterValue(e.target.value)} />
                                <button className="tpl-chip" disabled={!filterValue.trim()}>Adicionar</button>
                              </form>
                              <small>
                                {loadingValues ? 'Buscando valores na coleção…'
                                  : valueOrigin[current.name]?.source === 'index'
                                    ? valueOrigin[current.name].complete ? 'Todos os valores (lidos do índice).'
                                      : 'Primeiros valores do índice. Digite para usar outro.'
                                    : valueOrigin[current.name]?.source === 'sample'
                                      ? `Valores de ${sampledDocs} documentos aleatórios da coleção. Um valor raro pode faltar: digite-o.`
                                      : (fieldValues[current.name] ?? []).length
                                        ? 'Valores dos primeiros documentos. Digite para usar outro.'
                                        : 'Nenhum valor encontrado. Digite o valor exato.'}
                              </small>
                            </>
                          ))}
                        </details>
                      );
                    })()}
                  </div>
                )}
                <textarea
                  className="chat-data-input"
                  disabled={refreshingFields}
                  value={nlInput}
                  onChange={(e) => setNlInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      const clean = nlInput.trim();
                      if (!clean) return;
                      setNlInput('');
                      handleFaqSubmit(clean);
                    }
                  }}
                  placeholder={selected ? 'Descreva o gráfico com os campos da fonte' : db ? 'Escolha a coleção antes de enviar' : 'Escolha a fonte antes de enviar'}
                  autoFocus
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!nlInput.trim() || !selected || refreshingFields}
                  onClick={() => {
                    const clean = nlInput.trim();
                    if (!clean) return;
                    setNlInput('');
                    handleFaqSubmit(clean);
                  }}
                >
                  <Wand2 size={13} /> Enviar
                </button>
              </div>
            )}

            {mode === 'create-dash' && dashStep === 'type' && (
              <div className="chatbot-chips">
                {DASHBOARD_TEMPLATES.filter((t) => t.id !== 'blank').map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setDashTemplateId(tpl.id);
                      setDashNameDraft(tpl.name);
                      append({ role: 'user', text: tpl.name });
                      append({
                        role: 'bot',
                        text: `Ótimo! Qual nome você quer dar ao dashboard?`,
                      });
                      setDashStep('name');
                    }}
                  >
                    {tpl.name}
                  </button>
                ))}
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setDashTemplateId('custom');
                    setDashNameDraft('Meu Dashboard');
                    append({ role: 'user', text: 'Personalizado' });
                    append({
                      role: 'bot',
                      text: 'Marque os blocos e/ou rotas que quer incluir:',
                    });
                    setDashStep('custom');
                  }}
                >
                  <Plus size={12} /> Personalizado
                </button>
              </div>
            )}

            {mode === 'create-dash' && dashStep === 'custom' && (
              <div className="chatbot-custom-picker">
                <div className="chatbot-chips">
                  {QUICK_BLOCK_PRESETS.map((p) => {
                    const active = pickedBlockIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        className={`tpl-chip ${active ? 'tpl-chip-active' : ''}`}
                        onClick={() =>
                          setPickedBlockIds((prev) =>
                            active ? prev.filter((id) => id !== p.id) : [...prev, p.id],
                          )
                        }
                      >
                        {active ? '✓ ' : '+ '}
                        {p.label}
                      </button>
                    );
                  })}
                  {routes.slice(0, 4).map((r) => {
                    const active = pickedRouteIds.includes(r.id);
                    return (
                      <button
                        key={r.id}
                        type="button"
                        className={`tpl-chip ${active ? 'tpl-chip-active' : ''}`}
                        onClick={() =>
                          setPickedRouteIds((prev) =>
                            active ? prev.filter((id) => id !== r.id) : [...prev, r.id],
                          )
                        }
                      >
                        {active ? '✓ ' : '+ '}API: {r.label}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={pickedBlockIds.length === 0 && pickedRouteIds.length === 0}
                  onClick={() => {
                    append({
                      role: 'bot',
                      text: `Boa! ${pickedBlockIds.length + pickedRouteIds.length} item(ns) selecionado(s). Qual o nome do dashboard?`,
                    });
                    setDashStep('name');
                  }}
                >
                  Continuar
                </button>
              </div>
            )}

            {mode === 'create-dash' && dashStep === 'name' && (
              <div className="chatbot-input-row">
                <input
                  value={dashNameDraft}
                  onChange={(e) => setDashNameDraft(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleFinishCreateDash()}
                  placeholder="Ex: Comercial Q1"
                  autoFocus
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleFinishCreateDash}
                >
                  Criar
                </button>
              </div>
            )}

            {mode === 'create-chart' && chartStep === 'goal' && (
              <div className="chatbot-chips">
                {(Object.keys(CHART_GOALS) as ChartGoalId[]).map((gId) => (
                  <button
                    key={gId}
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      const def = CHART_GOALS[gId];
                      setChartGoal(gId);
                      setChartTitle(def.defaultTitle);
                      append({ role: 'user', text: def.label });
                      if (def.variants.length === 1) {
                        setChartVariant(def.variants[0].id);
                        append({ role: 'bot', text: 'Qual será o título do gráfico?' });
                        setChartStep('title');
                        return;
                      }
                      append({ role: 'bot', text: 'Qual estilo visual você prefere?' });
                      setChartStep('variant');
                    }}
                  >
                    {CHART_GOALS[gId].label}
                  </button>
                ))}
              </div>
            )}

            {mode === 'create-chart' && chartStep === 'variant' && chartGoal && (
              <div className="chatbot-chips">
                {CHART_GOALS[chartGoal].variants.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setChartVariant(v.id);
                      append({ role: 'user', text: v.label });
                      append({ role: 'bot', text: 'Qual será o título do gráfico?' });
                      setChartStep('title');
                    }}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
            )}

            {mode === 'create-chart' && chartStep === 'title' && chartGoal && (
              <div className="chatbot-input-row">
                <input
                  value={chartTitle}
                  onChange={(e) => setChartTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const def = CHART_GOALS[chartGoal];
                      append({ role: 'user', text: chartTitle.trim() || def.defaultTitle });
                      append({ role: 'bot', text: def.prompt });
                      setChartStep('data');
                    }
                  }}
                  placeholder={CHART_GOALS[chartGoal].defaultTitle}
                  autoFocus
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    const def = CHART_GOALS[chartGoal];
                    append({ role: 'user', text: chartTitle.trim() || def.defaultTitle });
                    append({ role: 'bot', text: def.prompt });
                    setChartStep('data');
                  }}
                >
                  Avançar
                </button>
              </div>
            )}

            {mode === 'create-chart' && chartStep === 'data' && chartGoal && (
              <div className="chatbot-custom-picker">
                <div className="chatbot-chips">
                  <button
                    type="button"
                    className="cmd-chip"
                    onClick={() => setChartData(CHART_GOALS[chartGoal].example)}
                  >
                    Usar exemplo
                  </button>
                </div>
                <textarea
                  className="chat-data-input"
                  value={chartData}
                  onChange={(e) => setChartData(e.target.value)}
                  placeholder={CHART_GOALS[chartGoal].example}
                  autoFocus
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!chartData.trim()}
                  onClick={handleSubmitChartData}
                >
                  <Send size={13} /> Gerar gráfico
                </button>
              </div>
            )}

            {mode === 'create-chart' && chartStep === 'done' && generatedChart && (
              <div className="chatbot-chips">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => startMode('create-chart')}
                >
                  <RotateCcw size={12} /> Criar outro
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setMode('faq')}
                >
                  Voltar às dúvidas
                </button>
              </div>
            )}
          </div>
        </section>
      )}
    </>
  );
}
