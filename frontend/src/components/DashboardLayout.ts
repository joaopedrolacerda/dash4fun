import type { DashboardWidget } from './DashboardsStore';

export const MIN_HEIGHT = 160;
export const MAX_HEIGHT = 800;

export function chartHeight(value?: number, presenting = false) {
  if (value === undefined || !Number.isFinite(value)) return presenting ? 300 : 265;
  return Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.round(value)));
}

export const GRID_COLUMNS = 12;
export const MIN_COLUMNS = 3;
type CardSize = Pick<DashboardWidget, 'span' | 'columns'>;

export function chartColumns({ span, columns }: CardSize) {
  return columns === undefined || !Number.isFinite(columns)
    ? (span === 2 ? GRID_COLUMNS : GRID_COLUMNS / 2)
    : Math.min(GRID_COLUMNS, Math.max(MIN_COLUMNS, Math.round(columns)));
}

export function widthPatch(value: number): Required<CardSize> {
  const columns = chartColumns({ span: 1, columns: value });
  return { columns, span: columns === GRID_COLUMNS ? 2 : 1 };
}

export function widthLabel(columns: number) {
  return Math.round(columns * 100 / GRID_COLUMNS) + '%';
}

// CSS grid fills each row in order, without backfilling earlier gaps.
export function layoutRows(widgets: CardSize[], compact: boolean) {
  const rows: number[][] = [];
  let used = GRID_COLUMNS;
  widgets.forEach((widget, index) => {
    const width = compact ? GRID_COLUMNS : chartColumns(widget);
    if (used + width > GRID_COLUMNS) {
      rows.push([]);
      used = 0;
    }
    rows[rows.length - 1].push(index);
    used += width;
  });
  return rows;
}

export function reorderCards<T>(widgets: T[], from: number, to: number) {
  if (from === to || !widgets[from] || !widgets[to]) return widgets;
  const next = [...widgets];
  next.splice(from, 1);
  next.splice(to, 0, widgets[from]);
  return next;
}

export type Move = 'top' | 'up' | 'down' | 'bottom';

export function moveCard(widgets: DashboardWidget[], index: number, move: Move, compact: boolean) {
  const next = [...widgets];
  if (!widgets[index]) return widgets;
  let target = move === 'top' ? 0 : widgets.length - 1;
  if (move === 'up' || move === 'down') {
    const rows = layoutRows(widgets, compact);
    const row = rows.findIndex((items) => items.includes(index));
    const adjacent = rows[row + (move === 'up' ? -1 : 1)];
    if (!adjacent) return widgets;
    const neighbor = adjacent[Math.min(rows[row].indexOf(index), adjacent.length - 1)];
    if (compact || chartColumns(widgets[index]) === chartColumns(widgets[neighbor])) {
      target = neighbor;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    }
    target = move === 'up' ? adjacent[0] : adjacent[adjacent.length - 1];
  }
  return reorderCards(widgets, index, target);
}
