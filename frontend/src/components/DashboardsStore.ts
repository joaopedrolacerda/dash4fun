import type { StyleOverride, TransformStep } from '../api/types';
import type { WidgetSource } from './DataSourceHelpers';

export interface DashboardWidget {
  id: string;
  text: string;
  title?: string;
  chartOverride?: string;
  style?: StyleOverride;
  transforms?: TransformStep[];
  jsonFields?: Record<string, string>;
  routeId?: string;
  routeToken?: string;
  /** Intervalo de atualização automática (polling) em segundos para cards de API/Rota. 0/undefined = manual. */
  refreshIntervalSec?: number;
  /** Fonte direta HTTP API, MongoDB ou campo legado (`route`) mantido para retrocompatibilidade. */
  source?: WidgetSource;
  span: 1 | 2;
  height?: number;
  /** Width in desktop grid tracks. Older cards use span. */
  columns?: number;
}

export type DashboardCategory =
  | 'Negócios'
  | 'Produto & SaaS'
  | 'Financeiro'
  | 'Operações & SRE'
  | 'Analytics'
  | 'Geral';

export type ChartFamily =
  | 'Séries'
  | 'Proporção'
  | 'Distribuição'
  | 'Fluxo'
  | 'Hierarquia'
  | 'Indicador';

export interface DashboardRecord {
  id: string;
  name: string;
  description?: string;
  theme?: string;
  createdAt: string;
  updatedAt: string;
  widgets: DashboardWidget[];
}

export interface DashboardTemplate {
  id: string;
  name: string;
  category: DashboardCategory;
  description: string;
  badge: string;
  chartTags: string[];
  widgets: Omit<DashboardWidget, 'id'>[];
}

export interface QuickBlockPreset {
  id: string;
  label: string;
  family: ChartFamily;
  desc: string;
  chartOverride: string;
  text: string;
  span: 1 | 2;
}

export const DASHBOARDS_STORAGE_KEY = 't2c_dashboards_v2';
export const ACTIVE_DASHBOARD_STORAGE_KEY = 't2c_active_dashboard_v2';
const LEGACY_STORAGE_KEY = 't2c_dashboard_v1';

export const STARTER_WIDGETS: DashboardWidget[] = [
  {
    id: 'w-ranking',
    text: 'bar-horizontal "Ranking"\n@sort desc\nCategoria A: 62\nCategoria B: 54\nCategoria C: 45\nCategoria D: 38',
    chartOverride: 'bar-horizontal',
    span: 1,
  },
  {
    id: 'w-share',
    text: 'donut "Distribuição (%)"\nGrupo A: 45%\nGrupo B: 30%\nGrupo C: 25%',
    chartOverride: 'donut',
    span: 1,
  },
  {
    id: 'w-meta',
    text: 'bullet "Meta do Período"\nMeta: 82 de 100',
    chartOverride: 'bullet',
    span: 2,
  },
];

export function loadDashboardWidgets(): DashboardWidget[] {
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return STARTER_WIDGETS;
    const parsed = JSON.parse(raw) as DashboardWidget[];
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    // ignore corrupt storage
  }
  return STARTER_WIDGETS;
}

export function saveDashboardWidgets(widgets: DashboardWidget[]): void {
  try {
    localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(widgets));
  } catch {
    // ignore storage quota errors
  }
}

export const QUICK_BLOCK_PRESETS: QuickBlockPreset[] = [
  // Séries
  {
    id: 'area',
    label: 'Área',
    family: 'Séries',
    desc: 'Evolução com preenchimento',
    chartOverride: 'area',
    text: 'area "Área"\nJan: 32\nFev: 55\nMar: 43\nAbr: 75',
    span: 1,
  },
  {
    id: 'spline',
    label: 'Linha suave',
    family: 'Séries',
    desc: 'Curva de evolução mensal',
    chartOverride: 'spline',
    text: 'spline "Linha suave"\nJan: 42\nFev: 76\nMar: 53\nAbr: 90',
    span: 1,
  },
  {
    id: 'step-line',
    label: 'Linha em degraus',
    family: 'Séries',
    desc: 'Mudanças de patamar',
    chartOverride: 'step-line',
    text: 'step-line "Linha em degraus"\nJan: 25\nFev: 45\nMar: 45\nAbr: 80',
    span: 1,
  },
  {
    id: 'bar-stacked-100',
    label: 'Barras empilhadas 100%',
    family: 'Séries',
    desc: 'Participação por período',
    chartOverride: 'bar-stacked-100',
    text: 'bar-stacked-100 "Barras empilhadas 100%"\nseries: Loja, Site\nJan: 30 | 70\nFev: 55 | 45\nMar: 60 | 40',
    span: 1,
  },
  {
    id: 'bar-h',
    label: 'Barras Horizontais',
    family: 'Séries',
    desc: 'Ranking ordenado de categorias',
    chartOverride: 'bar-horizontal',
    text: 'bar-horizontal "Ranking"\n@sort desc\nItem A: 85\nItem B: 64\nItem C: 48\nItem D: 32',
    span: 1,
  },
  {
    id: 'bar-v',
    label: 'Barras Verticais',
    family: 'Séries',
    desc: 'Comparação direta por período ou grupo',
    chartOverride: 'bar',
    text: 'bar "Comparativo"\nJan: 42\nFev: 58\nMar: 51\nAbr: 74',
    span: 1,
  },
  {
    id: 'bar-stacked',
    label: 'Barras Empilhadas',
    family: 'Séries',
    desc: 'Composição de múltiplas séries',
    chartOverride: 'bar-stacked',
    text: 'bar-stacked "Volume Empilhado"\nseries: Canal A, Canal B\nQ1: 40 | 25\nQ2: 52 | 31\nQ3: 48 | 38\nQ4: 65 | 44',
    span: 1,
  },
  {
    id: 'lollipop',
    label: 'Lollipop',
    family: 'Séries',
    desc: 'Alternativa leve para rankings',
    chartOverride: 'lollipop',
    text: 'lollipop "Indicador por Grupo"\nGrupo A: 92\nGrupo B: 76\nGrupo C: 61\nGrupo D: 48',
    span: 1,
  },
  {
    id: 'waterfall',
    label: 'Cascata (Waterfall)',
    family: 'Séries',
    desc: 'Ponte de ganhos e perdas até o total',
    chartOverride: 'waterfall',
    text: 'waterfall "Fluxo de Resultado"\nReceita: 120\nCustos: -45\nImpostos: -18\nExtras: 15\nDespesas: -22',
    span: 2,
  },
  {
    id: 'line',
    label: 'Linha',
    family: 'Séries',
    desc: 'Evolução temporal contínua',
    chartOverride: 'line',
    text: 'line "Evolução"\nJan: 120\nFev: 150\nMar: 142\nAbr: 195\nMai: 220',
    span: 1,
  },
  {
    id: 'area-stacked',
    label: 'Área Empilhada',
    family: 'Séries',
    desc: 'Crescimento acumulado por segmento',
    chartOverride: 'area-stacked',
    text: 'area-stacked "Crescimento por Plano"\nseries: Starter, Pro, Enterprise\nJan: 30 | 20 | 10\nFev: 36 | 28 | 14\nMar: 42 | 35 | 21\nAbr: 49 | 44 | 28',
    span: 1,
  },
  {
    id: 'combo',
    label: 'Combinado (Barra + Linha)',
    family: 'Séries',
    desc: 'Volume em barra com meta em linha',
    chartOverride: 'combo',
    text: 'combo "Realizado vs Meta"\nseries: Realizado, Meta\nJan: 85 | 90\nFev: 98 | 95\nMar: 112 | 105\nAbr: 125 | 115',
    span: 2,
  },
  {
    id: 'pareto',
    label: 'Pareto (80/20)',
    family: 'Séries',
    desc: 'Concentração com curva acumulada',
    chartOverride: 'pareto',
    text: 'pareto "Análise 80/20"\nCausa A: 48\nCausa B: 26\nCausa C: 14\nCausa D: 8\nCausa E: 4',
    span: 1,
  },

  // Proporção (5)
  {
    id: 'donut',
    label: 'Rosca (Donut)',
    family: 'Proporção',
    desc: 'Participação percentual moderna',
    chartOverride: 'donut',
    text: 'donut "Participação (%)"\nGrupo A: 45%\nGrupo B: 30%\nGrupo C: 25%',
    span: 1,
  },
  {
    id: 'pie',
    label: 'Pizza',
    family: 'Proporção',
    desc: 'Divisão proporcional clássica',
    chartOverride: 'pie',
    text: 'pie "Proporção"\nParte A: 50%\nParte B: 32%\nParte C: 18%',
    span: 1,
  },
  {
    id: 'semi-donut',
    label: 'Meia-Rosca',
    family: 'Proporção',
    desc: 'Arco compacto para cards curtos',
    chartOverride: 'semi-donut',
    text: 'semi-donut "Mix de Categorias"\nTipo A: 55%\nTipo B: 29%\nTipo C: 16%',
    span: 1,
  },
  {
    id: 'rose',
    label: 'Rosa (Nightingale)',
    family: 'Proporção',
    desc: 'Comparação radial por magnitude',
    chartOverride: 'rose',
    text: 'rose "Intensidade por Área"\nÁrea A: 42\nÁrea B: 68\nÁrea C: 51\nÁrea D: 79\nÁrea E: 35',
    span: 1,
  },
  {
    id: 'funnel',
    label: 'Funil',
    family: 'Proporção',
    desc: 'Conversão sequencial de etapas',
    chartOverride: 'funnel',
    text: 'funnel "Funil de Etapas"\nEtapa 1: 1000\nEtapa 2: 620\nEtapa 3: 310\nEtapa 4: 120',
    span: 1,
  },
  {
    id: 'radar',
    label: 'Radar (Teia)',
    family: 'Proporção',
    desc: 'Comparação multidimensional',
    chartOverride: 'radar',
    text: 'radar "Perfil de Qualidade"\nseries: Atual, Alvo\nVelocidade: 82 | 90\nConfiabilidade: 94 | 95\nUsabilidade: 78 | 88\nSegurança: 91 | 92\nCusto: 70 | 80',
    span: 1,
  },

  // Distribuição
  {
    id: 'histogram',
    label: 'Histograma',
    family: 'Distribuição',
    desc: 'Frequência por intervalos',
    chartOverride: 'histogram',
    text: 'histogram "Histograma"\nA: 15\nB: 20\nC: 16\nD: 30\nE: 22\nF: 15\nG: 41\nH: 16',
    span: 1,
  },
  {
    id: 'boxplot',
    label: 'Boxplot',
    family: 'Distribuição',
    desc: 'Mediana e quartis por grupo',
    chartOverride: 'boxplot',
    text: 'boxplot "Boxplot"\nTime A: 10, 12, 15, 18, 25, 30\nTime B: 5, 9, 14, 20, 22, 28',
    span: 1,
  },
  {
    id: 'calendar-heatmap',
    label: 'Calendário de calor',
    family: 'Distribuição',
    desc: 'Intensidade diária',
    chartOverride: 'calendar-heatmap',
    text: 'calendar-heatmap "Calendário de calor"\n2026-01-01: 3\n2026-01-02: 7\n2026-01-03: 11\n2026-01-04: 5',
    span: 2,
  },
  {
    id: 'scatter',
    label: 'Dispersão (Scatter)',
    family: 'Distribuição',
    desc: 'Correlação entre X e Y',
    chartOverride: 'scatter',
    text: 'scatter "Correlação X vs Y"\nP1: (10, 22)\nP2: (24, 48)\nP3: (36, 41)\nP4: (52, 74)\nP5: (68, 86)',
    span: 1,
  },
  {
    id: 'bubble',
    label: 'Bolhas (Bubble)',
    family: 'Distribuição',
    desc: '3 dimensões: X, Y e tamanho',
    chartOverride: 'bubble',
    text: 'bubble "Matriz 3D (X, Y, Tam)"\nItem A: (12, 34, 48)\nItem B: (26, 52, 95)\nItem C: (38, 28, 62)\nItem D: (45, 65, 76)',
    span: 1,
  },
  {
    id: 'heatmap',
    label: 'Heatmap',
    family: 'Distribuição',
    desc: 'Intensidade em matriz linha × coluna',
    chartOverride: 'heatmap',
    text: 'heatmap "Mapa de Calor"\nSeg / Manhã: 18\nSeg / Tarde: 42\nTer / Manhã: 25\nTer / Tarde: 51\nQua / Manhã: 31\nQua / Tarde: 39',
    span: 2,
  },
  {
    id: 'candlestick',
    label: 'Candlestick (OHLC)',
    family: 'Distribuição',
    desc: 'Abertura, fechamento, mín e máx',
    chartOverride: 'candlestick',
    text: 'candlestick "Série OHLC"\n01/03: 100, 108, 97, 112\n02/03: 108, 103, 101, 110\n03/03: 103, 115, 102, 118\n04/03: 115, 112, 109, 119',
    span: 2,
  },

  // Fluxo
  {
    id: 'graph',
    label: 'Grafo de rede',
    family: 'Fluxo',
    desc: 'Conexões entre grupos',
    chartOverride: 'graph',
    text: 'graph "Grafo de rede"\nLoja -> Site: 70\nSite -> App: 35\nApp -> Loja: 12',
    span: 1,
  },
  {
    id: 'sankey',
    label: 'Sankey (Fluxo)',
    family: 'Fluxo',
    desc: 'Volume entre origem e destino',
    chartOverride: 'sankey',
    text: 'sankey "Fluxo"\nOrigem -> Etapa A: 1000\nEtapa A -> Destino 1: 620\nEtapa A -> Destino 2: 380\nDestino 1 -> Final: 410',
    span: 2,
  },

  // Hierarquia
  {
    id: 'tree',
    label: 'Árvore',
    family: 'Hierarquia',
    desc: 'Organograma em níveis',
    chartOverride: 'tree',
    text: 'tree "Árvore"\nEmpresa > Produto > Design: 12\nEmpresa > Produto > Dados: 6\nEmpresa > Vendas: 20',
    span: 1,
  },
  {
    id: 'treemap',
    label: 'Treemap',
    family: 'Hierarquia',
    desc: 'Blocos proporcionais hierárquicos',
    chartOverride: 'treemap',
    text: 'treemap "Estrutura"\nRaiz > Grupo A > Sub 1: 18\nRaiz > Grupo A > Sub 2: 12\nRaiz > Grupo B > Sub 3: 15\nRaiz > Grupo B > Sub 4: 9',
    span: 1,
  },
  {
    id: 'sunburst',
    label: 'Sunburst',
    family: 'Hierarquia',
    desc: 'Hierarquia em anéis concêntricos',
    chartOverride: 'sunburst',
    text: 'sunburst "Hierarquia Radial"\nTotal > Área A > Time 1: 20\nTotal > Área A > Time 2: 14\nTotal > Área B > Time 3: 18\nTotal > Área B > Time 4: 11',
    span: 1,
  },

  // Indicador
  {
    id: 'big-number',
    label: 'Big Number',
    family: 'Indicador',
    desc: 'KPI em destaque ou total de uma série',
    chartOverride: 'big-number',
    text: 'big-number "Pedidos"\nPedidos: 12840',
    span: 1,
  },
  {
    id: 'bullet',
    label: 'Bullet / Meta',
    family: 'Indicador',
    desc: 'Valor atual comparado à meta',
    chartOverride: 'bullet',
    text: 'bullet "Meta"\nIndicador: 82 de 100',
    span: 1,
  },
  {
    id: 'gauge',
    label: 'Gauge (Velocímetro)',
    family: 'Indicador',
    desc: 'Medidor visual de 0 a 100',
    chartOverride: 'gauge',
    text: 'gauge "SLA"\nSLA: 94.5% (meta 98%)',
    span: 1,
  },
  {
    id: 'progress-ring',
    label: 'Anel de Progresso',
    family: 'Indicador',
    desc: 'Percentual de conclusão limpo',
    chartOverride: 'progress-ring',
    text: 'progress-ring "Conclusão"\nProgresso: 78% (meta 100%)',
    span: 1,
  },
];

export const DASHBOARD_TEMPLATES: DashboardTemplate[] = [
  {
    id: 'comercial',
    name: 'Comercial & Vendas',
    category: 'Negócios',
    description: 'Ranking de performance, share regional, meta do período e curva 80/20.',
    badge: '4 gráficos',
    chartTags: ['Barras Horiz.', 'Donut', 'Bullet', 'Pareto'],
    widgets: [
      {
        text: 'bar-horizontal "Ranking de Vendedores"\n@sort desc\nAna: 62\nBruno: 54\nCarla: 45\nDiego: 38',
        chartOverride: 'bar-horizontal',
        span: 1,
      },
      {
        text: 'donut "Participação por Região"\nSP: 45%\nRJ: 30%\nMG: 25%',
        chartOverride: 'donut',
        span: 1,
      },
      {
        text: 'pareto "Concentração de Receita (80/20)"\nTop 1: 44\nTop 2: 26\nTop 3: 15\nTop 4: 9\nOutros: 6',
        chartOverride: 'pareto',
        span: 1,
      },
      {
        text: 'bullet "Meta do Trimestre"\nReceita: 82 de 100',
        chartOverride: 'bullet',
        span: 1,
      },
    ],
  },
  {
    id: 'marketing',
    name: 'Marketing & Funil',
    category: 'Negócios',
    description: 'Fluxo de aquisição em Sankey, funil de etapas, canais e tendência de leads.',
    badge: '4 gráficos',
    chartTags: ['Sankey', 'Funil', 'Donut', 'Linha'],
    widgets: [
      {
        text: 'sankey "Fluxo de Conversão"\nTráfego -> Site: 1200\nSite -> Lead: 420\nLead -> Oportunidade: 180\nOportunidade -> Fechado: 64',
        chartOverride: 'sankey',
        span: 2,
      },
      {
        text: 'funnel "Funil de Etapas"\nVisitantes: 1200\nLeads: 420\nMQL: 240\nClientes: 64',
        chartOverride: 'funnel',
        span: 1,
      },
      {
        text: 'donut "Canais de Aquisição"\nOrgânico: 48%\nPago: 32%\nDireto: 20%',
        chartOverride: 'donut',
        span: 1,
      },
      {
        text: 'line "Evolução de Leads"\nJan: 320\nFev: 390\nMar: 450\nAbr: 510\nMai: 620',
        chartOverride: 'line',
        span: 2,
      },
    ],
  },
  {
    id: 'produto-saas',
    name: 'Produto & SaaS',
    category: 'Produto & SaaS',
    description: 'Uso por horário em Heatmap, crescimento por plano, radar de qualidade e adoção.',
    badge: '4 gráficos',
    chartTags: ['Heatmap', 'Área Empilhada', 'Radar', 'Anel'],
    widgets: [
      {
        text: 'heatmap "Acessos por Período"\nSeg / Manhã: 18\nSeg / Tarde: 42\nTer / Manhã: 25\nTer / Tarde: 51\nQua / Manhã: 31\nQua / Tarde: 39',
        chartOverride: 'heatmap',
        span: 2,
      },
      {
        text: 'area-stacked "MRR por Plano"\nseries: Starter, Pro, Enterprise\nJan: 30 | 20 | 10\nFev: 36 | 28 | 14\nMar: 42 | 35 | 21\nAbr: 49 | 44 | 28',
        chartOverride: 'area-stacked',
        span: 1,
      },
      {
        text: 'radar "Score do Produto"\nseries: Atual, Meta\nPerformance: 88 | 92\nEstabilidade: 94 | 95\nUX: 81 | 90\nAdoção: 76 | 85\nNPS: 84 | 88',
        chartOverride: 'radar',
        span: 1,
      },
      {
        text: 'progress-ring "Adoção da Nova Feature"\nAdoção: 74% (meta 85%)',
        chartOverride: 'progress-ring',
        span: 2,
      },
    ],
  },
  {
    id: 'financeiro-dre',
    name: 'Financeiro & DRE',
    category: 'Financeiro',
    description: 'Cascata de resultado, realizado vs meta, composição 100% e atingimento.',
    badge: '4 gráficos',
    chartTags: ['Waterfall', 'Combinado', 'Barras 100%', 'Bullet'],
    widgets: [
      {
        text: 'waterfall "DRE Simplificada"\nReceita Bruta: 500\nImpostos: -75\nCustos: -180\nDespesas: -95\nOutras Receitas: 35',
        chartOverride: 'waterfall',
        span: 2,
      },
      {
        text: 'combo "Realizado vs Orçado"\nseries: Realizado, Orçado\nQ1: 110 | 105\nQ2: 128 | 120\nQ3: 118 | 125\nQ4: 144 | 135',
        chartOverride: 'combo',
        span: 1,
      },
      {
        text: 'bar-stacked-100 "Estrutura de Custos (%)"\nseries: Fixo, Variável\nQ1: 60 | 40\nQ2: 55 | 45\nQ3: 52 | 48\nQ4: 49 | 51',
        chartOverride: 'bar-stacked-100',
        span: 1,
      },
      {
        text: 'bullet "Margem Líquida"\nMargem: 37 de 40',
        chartOverride: 'bullet',
        span: 2,
      },
    ],
  },
  {
    id: 'mercado-ativos',
    name: 'Mercado & Ativos',
    category: 'Financeiro',
    description: 'Velas OHLC (Candlestick), curva suave de liquidez e bolhas risco × retorno.',
    badge: '3 gráficos',
    chartTags: ['Candlestick', 'Spline', 'Bolhas'],
    widgets: [
      {
        text: 'candlestick "Ativo DEMO3 (OHLC)"\n01/03: 100, 108, 97, 112\n02/03: 108, 103, 101, 110\n03/03: 103, 115, 102, 118\n04/03: 115, 112, 109, 119\n05/03: 112, 121, 110, 124',
        chartOverride: 'candlestick',
        span: 2,
      },
      {
        text: 'spline "Volatilidade Mensal"\nJan: 14.2\nFev: 12.8\nMar: 16.5\nAbr: 13.1\nMai: 11.4',
        chartOverride: 'spline',
        span: 1,
      },
      {
        text: 'bubble "Risco x Retorno x Volume"\nAtivo A: (12, 34, 48)\nAtivo B: (26, 52, 95)\nAtivo C: (38, 28, 62)\nAtivo D: (45, 65, 76)',
        chartOverride: 'bubble',
        span: 1,
      },
    ],
  },
  {
    id: 'operacoes-sre',
    name: 'Operações & SRE',
    category: 'Operações & SRE',
    description: 'SLA em velocímetro, latência em degraus, incidentes por serviço e erros.',
    badge: '4 gráficos',
    chartTags: ['Gauge', 'Step-Line', 'Lollipop', 'Barras'],
    widgets: [
      {
        text: 'gauge "SLA Disponibilidade"\nSLA: 99.4% (meta 99.9%)',
        chartOverride: 'gauge',
        span: 1,
      },
      {
        text: 'step-line "Escala de Instâncias"\n00h: 4\n06h: 6\n12h: 12\n18h: 10\n22h: 5',
        chartOverride: 'step-line',
        span: 1,
      },
      {
        text: 'lollipop "Latência P95 por Serviço (ms)"\nAPI Gateway: 42\nAuth: 35\nOrders: 78\nBilling: 64\nSearch: 51',
        chartOverride: 'lollipop',
        span: 1,
      },
      {
        text: 'bar "Erros 5xx por Dia"\nSeg: 14\nTer: 9\nQua: 22\nQui: 6\nSex: 11',
        chartOverride: 'bar',
        span: 1,
      },
    ],
  },
  {
    id: 'rh-estrutura',
    name: 'RH & Estrutura',
    category: 'Negócios',
    description: 'Headcount em Treemap, hierarquia radial Sunburst e senioridade em meia-rosca.',
    badge: '3 gráficos',
    chartTags: ['Treemap', 'Sunburst', 'Meia-Rosca'],
    widgets: [
      {
        text: 'treemap "Headcount por Área"\nEmpresa > Tech > Backend: 18\nEmpresa > Tech > Frontend: 12\nEmpresa > Produto > Design: 8\nEmpresa > Vendas > Enterprise: 15',
        chartOverride: 'treemap',
        span: 1,
      },
      {
        text: 'sunburst "Distribuição Organizacional"\nEmpresa > Eng > Core: 14\nEmpresa > Eng > Dados: 10\nEmpresa > Growth > Mkt: 9\nEmpresa > Growth > CS: 12',
        chartOverride: 'sunburst',
        span: 1,
      },
      {
        text: 'semi-donut "Senioridade"\nSênior: 46%\nPleno: 34%\nJúnior: 20%',
        chartOverride: 'semi-donut',
        span: 2,
      },
    ],
  },
  {
    id: 'analytics-avancado',
    name: 'Analytics & Distribuição',
    category: 'Analytics',
    description: 'Correlação (Scatter), bolhas 3D, rosa de magnitude e histograma de frequência.',
    badge: '4 gráficos',
    chartTags: ['Scatter', 'Bolhas', 'Rosa', 'Histograma'],
    widgets: [
      {
        text: 'scatter "Correlação Engajamento x Conversão"\nC1: (12, 24)\nC2: (22, 41)\nC3: (35, 53)\nC4: (48, 69)\nC5: (61, 82)',
        chartOverride: 'scatter',
        span: 1,
      },
      {
        text: 'bubble "Segmentos (Ticket x Freq x Base)"\nSeg A: (18, 42, 65)\nSeg B: (34, 60, 92)\nSeg C: (46, 28, 54)\nSeg D: (62, 74, 78)',
        chartOverride: 'bubble',
        span: 1,
      },
      {
        text: 'rose "Peso por Dimensão"\nD1: 62\nD2: 85\nD3: 49\nD4: 73\nD5: 38',
        chartOverride: 'rose',
        span: 1,
      },
      {
        text: 'histogram "Distribuição de Valores"\n0-20: 14\n21-40: 32\n41-60: 48\n61-80: 27\n81-100: 11',
        chartOverride: 'histogram',
        span: 1,
      },
    ],
  },
  {
    id: 'executivo',
    name: 'Executivo & KPIs',
    category: 'Negócios',
    description: 'Visão de diretoria com metas, SLA, tendência trimestral e comparativo empilhado.',
    badge: '4 gráficos',
    chartTags: ['Bullet', 'Gauge', 'Área', 'Empilhadas'],
    widgets: [
      {
        text: 'bullet "Meta de Receita"\nReceita: 410 de 500',
        chartOverride: 'bullet',
        span: 1,
      },
      {
        text: 'gauge "Satisfação (CSAT)"\nCSAT: 94.5% (meta 96%)',
        chartOverride: 'gauge',
        span: 1,
      },
      {
        text: 'area "Receita Trimestral"\nQ1: 280\nQ2: 340\nQ3: 395\nQ4: 460',
        chartOverride: 'area',
        span: 1,
      },
      {
        text: 'bar-stacked "Receita por Linha"\nseries: Produto, Serviços\nQ1: 180 | 100\nQ2: 220 | 120\nQ3: 265 | 130\nQ4: 310 | 150',
        chartOverride: 'bar-stacked',
        span: 1,
      },
    ],
  },
  {
    id: 'blank',
    name: 'Em Branco',
    category: 'Geral',
    description: 'Comece com o canvas limpo e adicione seus gráficos ou fontes reais.',
    badge: '0 gráficos',
    chartTags: [],
    widgets: [],
  },
];

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createDashboardFromTemplate(
  templateId: string,
  customName?: string,
): DashboardRecord {
  const tpl = DASHBOARD_TEMPLATES.find((t) => t.id === templateId) ?? DASHBOARD_TEMPLATES[0];
  const now = new Date().toISOString();
  return {
    id: makeId('dash'),
    name: customName?.trim() || (templateId === 'blank' ? 'Novo Dashboard' : tpl.name),
    description: tpl.description,
    createdAt: now,
    updatedAt: now,
    widgets: tpl.widgets.map((w, idx) => ({
      ...w,
      id: `w-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    })),
  };
}

export function createCustomDashboard(
  name: string,
  widgets: DashboardWidget[],
  description?: string,
): DashboardRecord {
  const now = new Date().toISOString();
  return {
    id: makeId('dash'),
    name: name.trim() || 'Novo Dashboard',
    description,
    createdAt: now,
    updatedAt: now,
    widgets,
  };
}

export function duplicateDashboard(source: DashboardRecord): DashboardRecord {
  const now = new Date().toISOString();
  return {
    ...source,
    id: makeId('dash'),
    name: `${source.name} (cópia)`,
    createdAt: now,
    updatedAt: now,
    widgets: source.widgets.map((w, idx) => ({
      ...w,
      id: `w-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    })),
  };
}

export function loadDashboards(): DashboardRecord[] {
  try {
    const rawV2 = localStorage.getItem(DASHBOARDS_STORAGE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as unknown;
      if (Array.isArray(parsed)) {
        const valid = parsed.filter(
          (x): x is DashboardRecord =>
            Boolean(x) &&
            typeof x === 'object' &&
            typeof (x as DashboardRecord).id === 'string' &&
            typeof (x as DashboardRecord).name === 'string' &&
            Array.isArray((x as DashboardRecord).widgets),
        );
        if (!parsed.length || valid.length > 0) return valid;
      }
    }

    // Retrocompatible migration from legacy t2c_dashboard_v1
    const rawLegacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (rawLegacy) {
      const legacy = JSON.parse(rawLegacy) as unknown;
      if (Array.isArray(legacy) && legacy.length > 0) {
        const now = new Date().toISOString();
        return [
          {
            id: 'dash-migrated',
            name: 'Meu Dashboard',
            description: 'Migrado automaticamente da versão anterior.',
            createdAt: now,
            updatedAt: now,
            widgets: legacy as DashboardWidget[],
          },
        ];
      }
    }
  } catch {
    // ignore corrupt storage
  }

  const now = new Date().toISOString();
  return [
    {
      id: 'dash-demo-comercial',
      name: 'Comercial & Vendas (Demo)',
      description: 'Ranking de performance, share regional, meta do período e curva 80/20.',
      createdAt: now,
      updatedAt: now,
      widgets: DASHBOARD_TEMPLATES[0].widgets.map((w, idx) => ({
        ...w,
        id: `w-demo-${idx}`,
      })),
    },
  ];
}

export function saveDashboards(dashboards: DashboardRecord[]): void {
  try {
    localStorage.setItem(DASHBOARDS_STORAGE_KEY, JSON.stringify(dashboards));
  } catch {
    // ignore quota errors
  }
}

export function loadActiveDashboardId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_DASHBOARD_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveActiveDashboardId(id: string | null): void {
  try {
    if (id) {
      localStorage.setItem(ACTIVE_DASHBOARD_STORAGE_KEY, id);
    } else {
      localStorage.removeItem(ACTIVE_DASHBOARD_STORAGE_KEY);
    }
  } catch {
    // ignore quota errors
  }
}

export function parseImportedDashboardJson(raw: string, fallbackName: string): DashboardWidget[] {
  const parsed = JSON.parse(raw) as unknown;
  if (Array.isArray(parsed)) {
    return parsed as DashboardWidget[];
  }
  if (
    parsed &&
    typeof parsed === 'object' &&
    Array.isArray((parsed as DashboardRecord).widgets)
  ) {
    return (parsed as DashboardRecord).widgets;
  }
  throw new Error(`Formato inválido em "${fallbackName}". Esperado array de widgets ou objeto DashboardRecord.`);
}


/** Historical chat previews were persisted as manual widgets. Never relabel user-entered tables. */
export function isChatExample(widget: DashboardWidget): boolean {
  if (!widget.id?.startsWith('w-nl-') || widget.routeId || widget.source) return false;
  const rows = widget.text.split('\n').filter((line) => !/^(?:@title |series: )/.test(line));
  if (rows.length !== 4 && rows.length !== 5) return false;
  const values = rows.map((row) => Number(row.split(': ').pop()?.split(' | ')[0]));
  return [[420, 315, 240, 180, 125], [140, 98, 76, 54, 40]]
    .some((sample) => values.every((v, i) => v === sample[i]));
}
