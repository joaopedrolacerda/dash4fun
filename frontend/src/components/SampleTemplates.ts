export interface SampleTemplate {
  id: string;
  label: string;
  shape: string;
  text: string;
}

export const SAMPLE_TEMPLATES: SampleTemplate[] = [
  {
    id: 'natural-line',
    label: 'Texto Natural',
    shape: 'Series',
    text: 'Gráfico de linha de receita: em janeiro foi R$ 10 mil, fevereiro 14,5k e março chegou a 22 mil.',
  },
  {
    id: 'big-number',
    label: 'Big Number',
    shape: 'Metric',
    text: 'big-number "Pedidos"\nPedidos: 12840',
  },
  {
    id: 'dsl-bars',
    label: 'Vendas (DSL)',
    shape: 'Series',
    text: `barras "Vendas por Trimestre"\nQ1: R$ 120 mil\nQ2: R$ 185 mil\nQ3: R$ 152 mil\nQ4: R$ 240 mil`,
  },
  {
    id: 'pct-donut',
    label: 'Market Share',
    shape: 'Series',
    text: `@title Participação de Navegadores\nChrome: 64%\nSafari: 19%\nFirefox: 9%\nOutros: 8%`,
  },
  {
    id: 'markdown-multi',
    label: 'Tabela MD',
    shape: 'Series',
    text: `@title Receita vs Custo\n| Mês | Receita | Custo |\n| --- | ---: | ---: |\n| Jan | 100 | 60 |\n| Fev | 135 | 72 |\n| Mar | 160 | 80 |\n| Abr | 192 | 94 |`,
  },
  {
    id: 'sankey-flow',
    label: 'Sankey (Fluxo)',
    shape: 'Flow',
    text: `sankey "Funil de Conversão"\nTráfego -> Site: 1000\nSite -> Carrinho: 320\nSite -> Saída: 680\nCarrinho -> Compra: 140\nCarrinho -> Abandono: 180`,
  },
  {
    id: 'treemap-hier',
    label: 'Treemap',
    shape: 'Hierarchy',
    text: `treemap "Headcount por Área"\nEmpresa > Tech > Backend: 18\nEmpresa > Tech > Frontend: 12\nEmpresa > Produto > Design: 8\nEmpresa > Vendas > Enterprise: 15`,
  },
  {
    id: 'bullet-kpi',
    label: 'KPI / Meta',
    shape: 'Metric',
    text: `bullet "SLA Mensal"\nSLA Mensal: 94,5% (meta 98%)`,
  },
  {
    id: 'heatmap-grid',
    label: 'Heatmap',
    shape: 'Matrix',
    text: `heatmap "Acessos por Período"\nSeg / Manhã: 18\nSeg / Tarde: 42\nTer / Manhã: 25\nTer / Tarde: 51\nQua / Manhã: 31\nQua / Tarde: 39`,
  },
  {
    id: 'bubble-coords',
    label: 'Bolhas',
    shape: 'Matrix',
    text: `bubble "Produtos (ROI x Margem x Volume)"\nAlpha: (12, 34, 48)\nBeta: (26, 52, 95)\nGamma: (38, 28, 62)\nDelta: (45, 65, 76)`,
  },
  {
    id: 'candlestick',
    label: 'Candlestick',
    shape: 'Matrix',
    text: `candlestick "Ação DEMO3"\n01/03: 100, 108, 97, 112\n02/03: 108, 103, 101, 110\n03/03: 103, 115, 102, 118\n04/03: 115, 112, 109, 119`,
  },
];
