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
}

export const STARTER_WIDGETS: DashboardWidget[] = [
  {
    id: 'w-ranking',
    text: 'ranking de vendedores: Ana 45 mil, Bruno 62 mil, Carla 38 mil, Diego 54 mil',
    span: 1,
  },
  {
    id: 'w-share',
    text: 'participação por região: SP 45% RJ 30% MG 25%',
    span: 1,
  },
  {
    id: 'w-meta',
    text: 'meta de vendas: atingimos 82 mil de 100 mil',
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
  description: string;
  badge: string;
  widgets: Omit<DashboardWidget, 'id'>[];
}

export interface QuickBlockPreset {
  id: string;
  label: string;
  desc: string;
  chartOverride: string;
  text: string;
  span: 1 | 2;
}

export const DASHBOARDS_STORAGE_KEY = 't2c_dashboards_v2';
export const ACTIVE_DASHBOARD_STORAGE_KEY = 't2c_active_dashboard_v2';
const LEGACY_STORAGE_KEY = 't2c_dashboard_v1';

export const QUICK_BLOCK_PRESETS: QuickBlockPreset[] = [
  {
    id: 'ranking',
    label: 'Ranking',
    desc: 'Comparar valores com barras horizontais',
    chartOverride: 'bar-horizontal',
    text: 'bar-horizontal "Ranking de Vendedores"\n@sort desc\nAna 45 mil, Bruno 62 mil, Carla 38 mil, Diego 54 mil',
    span: 1,
  },
  {
    id: 'evolution',
    label: 'Evolução',
    desc: 'Série temporal em linha suave',
    chartOverride: 'line',
    text: 'line "Evolução da Receita"\nJan 120, Fev 150, Mar 142, Abr 195, Mai 220',
    span: 1,
  },
  {
    id: 'share',
    label: 'Pizza / Rosca',
    desc: 'Participação percentual por categoria',
    chartOverride: 'donut',
    text: 'donut "Participação por Região"\nSP 45% RJ 30% MG 25%',
    span: 1,
  },
  {
    id: 'kpi',
    label: 'Meta / KPI',
    desc: 'Barra de atingimento de meta (Bullet)',
    chartOverride: 'bullet',
    text: 'bullet "Meta de Vendas"\natingimos 82 mil de 100 mil',
    span: 1,
  },
  {
    id: 'flow',
    label: 'Funil / Fluxo',
    desc: 'Conversão entre etapas (Sankey)',
    chartOverride: 'sankey',
    text: 'sankey "Funil de Conversão"\nTráfego -> Site: 1000\nSite -> Carrinho: 320\nCarrinho -> Compra: 140',
    span: 2,
  },
  {
    id: 'hierarchy',
    label: 'Hierarquia',
    desc: 'Blocos e subgrupos (Treemap)',
    chartOverride: 'treemap',
    text: 'treemap "Headcount por Área"\nEmpresa > Tech > Backend: 18\nEmpresa > Tech > Frontend: 12\nEmpresa > Vendas > Enterprise: 15',
    span: 1,
  },
];

export const DASHBOARD_TEMPLATES: DashboardTemplate[] = [
  {
    id: 'comercial',
    name: 'Comercial & Vendas',
    description: 'Ranking de vendedores, share regional e meta do período.',
    badge: '3 gráficos',
    widgets: [
      {
        text: 'ranking de vendedores: Ana 45 mil, Bruno 62 mil, Carla 38 mil, Diego 54 mil',
        chartOverride: 'bar-horizontal',
        span: 1,
      },
      {
        text: 'participação por região: SP 45% RJ 30% MG 25%',
        chartOverride: 'donut',
        span: 1,
      },
      {
        text: 'meta de vendas: atingimos 82 mil de 100 mil',
        chartOverride: 'bullet',
        span: 2,
      },
    ],
  },
  {
    id: 'marketing',
    name: 'Marketing & Funil',
    description: 'Fluxo de conversão, canais de aquisição e evolução de leads.',
    badge: '3 gráficos',
    widgets: [
      {
        text: 'sankey "Funil de Conversão"\nTráfego -> Site: 1200\nSite -> Lead: 420\nLead -> Oportunidade: 180\nOportunidade -> Fechado: 64',
        chartOverride: 'sankey',
        span: 2,
      },
      {
        text: 'donut "Canais de Aquisição"\nOrgânico 48% Pago 32% Direto 20%',
        chartOverride: 'donut',
        span: 1,
      },
      {
        text: 'line "Evolução de Leads"\nJan 320, Fev 390, Mar 450, Abr 510, Mai 620',
        chartOverride: 'line',
        span: 1,
      },
    ],
  },
  {
    id: 'executivo',
    name: 'Executivo & KPIs',
    description: 'Atingimento de receita, SLA operacional e tendência trimestral.',
    badge: '3 gráficos',
    widgets: [
      {
        text: 'bullet "Meta de Receita"\natingimos 410 mil de 500 mil',
        chartOverride: 'bullet',
        span: 1,
      },
      {
        text: 'gauge "SLA Mensal"\natingimos 94,5% de 100%',
        chartOverride: 'gauge',
        span: 1,
      },
      {
        text: 'area "Receita Trimestral"\nQ1 280, Q2 340, Q3 395, Q4 460',
        chartOverride: 'area',
        span: 2,
      },
    ],
  },
  {
    id: 'blank',
    name: 'Em Branco',
    description: 'Comece com o canvas limpo e adicione seus blocos ou rotas.',
    badge: '0 gráficos',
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
        if (valid.length > 0) return valid;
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
      description: 'Ranking de vendedores, share regional e meta do período.',
      createdAt: now,
      updatedAt: now,
      widgets: STARTER_WIDGETS,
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
    const val = localStorage.getItem(ACTIVE_DASHBOARD_STORAGE_KEY);
    return val && val.trim() ? val : null;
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

export function parseImportedDashboardJson(
  raw: string,
  fallbackName: string,
): DashboardWidget[] {
  const parsed = JSON.parse(raw) as unknown;
  const candidateWidgets = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as DashboardRecord).widgets)
      ? (parsed as DashboardRecord).widgets
      : null;

  if (!candidateWidgets) {
    throw new Error(`O JSON de "${fallbackName}" deve conter um dashboard ou array de widgets.`);
  }

  const valid = candidateWidgets.filter(
    (x): x is DashboardWidget =>
      Boolean(x) &&
      typeof x === 'object' &&
      typeof (x as DashboardWidget).id === 'string' &&
      typeof (x as DashboardWidget).text === 'string',
  );

  if (valid.length === 0) {
    throw new Error('Nenhum widget válido encontrado no arquivo JSON.');
  }

  return valid;
}
