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
  buildWidgetFromSourceBinding,
  isNaturalLanguageDashIntent,
  parseNaturalLanguageDash,
  type NlParseResult,
} from './NlDashParser';
import {
  collectAllSemanticSources,
  loadSemanticCatalog,
  upsertSemanticSourceFromInspect,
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
    actionLabel: 'Ver Galeria de 34 gráficos',
  },
];

type ChartGoalId = 'ranking' | 'evolution' | 'share' | 'kpi' | 'flow' | 'hierarchy';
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
      text: 'Oi! Sou o assistente determinístico do Text2Chart (sem IA). Posso tirar dúvidas rápidas, montar um dashboard inteiro ou criar um gráfico passo a passo.',
    },
  ];
}

interface GlobalAssistantChatbotProps {
  open: boolean;
  requestedMode: ChatbotMode | null;
  onOpenChange: (open: boolean) => void;
  onConsumeMode: () => void;
  dashboards: DashboardRecord[];
  activeDashboardId: string | null;
  routes: SelectableRoute[];
  currentTab: NavTab;
  onCreateDashboard: (dash: DashboardRecord) => void;
  onAddWidgetToDashboard: (widget: DashboardWidget) => void;
  onAddWidgetsToDashboard?: (widgets: DashboardWidget[]) => void;
  onOpenInStudio: (text: string, chartType: string) => void;
  onNavigate: (tab: NavTab) => void;
  onOpenEmbed: () => void;
}

const NL_EXAMPLES = [
  {
    label: 'Top acessos (totl access)',
    prompt: 'eu quero um total de usuarios que mais acessaram a app pela metrica totl access',
  },
  {
    label: 'Membros com erro',
    prompt: 'eu quero um total de membros com erro com as metricas de members e erros',
  },
  {
    label: 'Os 2 juntos (Dash)',
    prompt:
      'eu quero um total de usuarios que mais acessaram a app pela metrica totl access ou tambem por, eu quero um total de membros com erro com as metricas de members e erros',
  },
];

export function GlobalAssistantChatbot({
  open,
  requestedMode,
  onOpenChange,
  onConsumeMode,
  dashboards,
  activeDashboardId,
  routes,
  currentTab,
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
  const [showRegisterForm, setShowRegisterForm] = useState(false);
  const [regDb, setRegDb] = useState('');
  const [regCol, setRegCol] = useState('');
  const [regDims, setRegDims] = useState('user');
  const [regMetrics, setRegMetrics] = useState('total_access, members, errors');

  const allSemanticSources = collectAllSemanticSources(catalogEntries, routes, dashboards);
  const totalMetricCount = allSemanticSources.reduce(
    (acc, s) => acc + s.fields.filter((f) => f.kind === 'metric').length,
    0,
  );

  useEffect(() => {
    if (open) {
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
      startMode(requestedMode);
      onConsumeMode();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, requestedMode]);

  const append = (msg: Omit<ChatMessage, 'id'>) => {
    setMessages((prev) => [...prev, { ...msg, id: makeMsgId() }]);
  };

  const resetAll = () => {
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
        text: 'Descreva o dashboard ou gráfico em português natural! Eu detecto métricas (mesmo com erro de digitação como "totl access"), ranking, filtros ("com erro"), polling e conecto automaticamente no seu MongoDB/API catalogado.',
      });
    } else if (target === 'create-dash') {
      setDashStep('type');
      setDashNameDraft('');
      append({
        role: 'bot',
        text: 'Vamos criar um novo dashboard! Escolha um modelo pronto ou monte um personalizado com seus blocos e rotas.',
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

  const runNlParser = (rawPrompt: string) => {
    const clean = rawPrompt.trim();
    if (!clean) return;
    const sources = collectAllSemanticSources(loadSemanticCatalog(), routes, dashboards);
    const result: NlParseResult = parseNaturalLanguageDash(clean, sources);

    const lines = result.clauses.map(
      (c, i) =>
        `${i + 1}. ${c.summary}\n   • Gráfico: ${c.chartType}${c.sortOrder ? ` • Ordenar: ${c.sortOrder}${c.topN ? ` (Top ${c.topN})` : ''}` : ''}${c.filter ? ` • Filtro: ${c.filter.field} ${c.filter.cmp} ${c.filter.value}` : ''}${c.refreshIntervalSec ? ` • Live ${c.refreshIntervalSec}s` : ''}`,
    );

    const actions: ChatAction[] = [
      {
        label:
          result.widgets.length > 1
            ? `Criar Dashboard (${result.widgets.length} cards)`
            : 'Criar novo Dashboard',
        variant: 'primary',
        onClick: () => {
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
          pushWidgets(result.widgets);
          append({
            role: 'bot',
            text: `${result.widgets.length} card(s) adicionado(s) ao dashboard!`,
          });
        },
      },
    ];

    if (result.clauses.length === 1 && result.clauses[0].alternateSources.length > 0) {
      const c = result.clauses[0];
      c.alternateSources.slice(0, 2).forEach((alt) => {
        actions.push({
          label: `Usar ${alt.label}`,
          onClick: () => {
            const rebound = buildWidgetFromSourceBinding(c, alt, 0);
            pushWidgets([rebound]);
            append({
              role: 'bot',
              text: `Card "${rebound.title}" conectado em "${alt.label}" e adicionado ao dashboard!`,
            });
          },
        });
      });
    }

    const previewNote = result.clauses.some((c) => c.mode === 'preview')
      ? '\n\nDica: cards em modo prévia usam dados de exemplo com seus campos exatos. Clique em "Testar & Detectar" em uma fonte MongoDB/HTTP (ou registre abaixo) para ligar em dados reais!'
      : '';

    append({
      role: 'bot',
      text: `Entendi ${result.clauses.length} gráfico(s):\n\n${lines.join('\n\n')}${previewNote}`,
      actions,
    });
  };

  const handleRegisterSemanticSchema = () => {
    const db = regDb.trim();
    const col = regCol.trim();
    if (!db || !col) return;
    const stringFields = regDims
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const numericFields = regMetrics
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const next = upsertSemanticSourceFromInspect({
      label: `MongoDB: ${db}.${col}`,
      source: {
        kind: 'mongodb',
        uriEnv: 'MONGODB_URI',
        database: db,
        collection: col,
        mode: 'aggregate',
        labelField: stringFields[0] || '_id',
        valueFields: numericFields.join(', ') || 'total',
      },
      stringFields: stringFields.length > 0 ? stringFields : ['user'],
      numericFields: numericFields.length > 0 ? numericFields : ['total'],
    });
    setCatalogEntries(next);
    setShowRegisterForm(false);
    append({
      role: 'bot',
      text: `Fonte "${db}.${col}" registrada no catálogo (${numericFields.join(', ')})! Agora pode pedir os gráficos em português natural.`,
    });
  };

  const handleFaqSubmit = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    append({ role: 'user', text: clean });
    setInput('');

    const norm = normalize(clean);

    // Direct natural-language dashboard/chart builder intent (100% deterministic)
    if (isNaturalLanguageDashIntent(clean)) {
      runNlParser(clean);
      return;
    }

    // Direct intent shortcuts
    if (
      (norm.includes('criar') || norm.includes('novo') || norm.includes('montar')) &&
      (norm.includes('dash') || norm.includes('painel'))
    ) {
      startMode('create-dash');
      return;
    }
    if (
      (norm.includes('criar') || norm.includes('novo') || norm.includes('montar')) &&
      (norm.includes('grafico') || norm.includes('chart'))
    ) {
      startMode('create-chart');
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
    lines.push(chartGoal === 'kpi' ? `${safeTitle}: ${chartData.trim()}` : chartData.trim());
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
          aria-label="Abrir Assistente Text2Chart"
        >
          <MessageCircle size={18} />
          <span>Assistente</span>
        </button>
      )}

      {open && (
        <section className="chatbot-window" aria-label="Assistente Determinístico Text2Chart">
          <div className="chatbot-header">
            <div className="chatbot-header-title">
              <Bot size={16} />
              <div>
                <strong>Assistente Text2Chart</strong>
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
              <Wand2 size={12} /> Frase → Dash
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
                {m.actions && m.actions.length > 0 && (
                  <div className="chatbot-msg-actions">
                    {m.actions.map((act) => (
                      <button
                        key={act.label}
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
                  <span className="muted">
                    <Database size={11} /> Catálogo: <strong>{allSemanticSources.length}</strong>{' '}
                    fonte(s) • <strong>{totalMetricCount}</strong> métrica(s)
                  </span>
                  <button
                    type="button"
                    className="tpl-chip"
                    onClick={() => setShowRegisterForm((v) => !v)}
                  >
                    {showRegisterForm ? 'Fechar' : '+ Registrar métricas'}
                  </button>
                </div>

                {showRegisterForm && (
                  <div className="chatbot-nl-register">
                    <div className="chatbot-nl-grid">
                      <input
                        value={regDb}
                        onChange={(e) => setRegDb(e.target.value)}
                        placeholder="Database (ex: analytics)"
                      />
                      <input
                        value={regCol}
                        onChange={(e) => setRegCol(e.target.value)}
                        placeholder="Collection (ex: app_usage)"
                      />
                    </div>
                    <input
                      value={regDims}
                      onChange={(e) => setRegDims(e.target.value)}
                      placeholder="Dimensões (ex: user, team)"
                    />
                    <input
                      value={regMetrics}
                      onChange={(e) => setRegMetrics(e.target.value)}
                      placeholder="Métricas (ex: total_access, members, errors)"
                    />
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={!regDb.trim() || !regCol.trim()}
                      onClick={handleRegisterSemanticSchema}
                    >
                      <Plus size={12} /> Salvar no catálogo
                    </button>
                  </div>
                )}

                <div className="chatbot-chips">
                  {NL_EXAMPLES.map((ex) => (
                    <button
                      key={ex.label}
                      type="button"
                      className="cmd-chip"
                      onClick={() => setNlInput(ex.prompt)}
                    >
                      {ex.label}
                    </button>
                  ))}
                </div>

                <textarea
                  className="chat-data-input"
                  value={nlInput}
                  onChange={(e) => setNlInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      const clean = nlInput.trim();
                      if (!clean) return;
                      append({ role: 'user', text: clean });
                      setNlInput('');
                      runNlParser(clean);
                    }
                  }}
                  placeholder='Ex: "eu quero um total de usuarios que mais acessaram pela metrica totl access"'
                  autoFocus
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!nlInput.trim()}
                  onClick={() => {
                    const clean = nlInput.trim();
                    if (!clean) return;
                    append({ role: 'user', text: clean });
                    setNlInput('');
                    runNlParser(clean);
                  }}
                >
                  <Wand2 size={13} /> Interpretar e montar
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
