import assert from 'node:assert/strict';
import test from 'node:test';
import { chartColumns, chartHeight, layoutRows, moveCard, reorderCards, widthPatch } from '../DashboardLayout.ts';
import type { DashboardWidget } from '../DashboardsStore.ts';

function cards(...spans: (1 | 2)[]): DashboardWidget[] {
  return spans.map((span, id) => ({ id: String(id), text: '', span }));
}
const order = (items: DashboardWidget[]) => items.map((item) => item.id).join('');

test('moves vertically in the same column and preserves the original list', () => {
  const items = cards(1, 1, 1, 1);
  assert.equal(order(moveCard(items, 1, 'down', false)), '0321');
  assert.equal(order(moveCard(items, 2, 'up', false)), '2103');
  assert.equal(order(items), '0123');
  assert.equal(moveCard(items, 1, 'up', false), items);
  assert.equal(moveCard(items, 2, 'down', false), items);
});

test('full width and incomplete rows follow grid order', () => {
  const items = cards(1, 2, 1, 1, 1);
  assert.deepEqual(layoutRows(items, false), [[0], [1], [2, 3], [4]]);
  assert.equal(order(moveCard(items, 1, 'down', false)), '02314');
  assert.equal(order(moveCard(items, 3, 'up', false)), '03124');
  assert.equal(order(moveCard(items, 3, 'down', false)), '01243');
  assert.equal(order(moveCard(items, 2, 'top', false)), '20134');
  assert.equal(order(moveCard(items, 2, 'bottom', false)), '01342');
});

test('single column mode moves one card and retains the saved height', () => {
  const items = cards(1, 1, 2);
  items[0].height = 375;
  const moved = moveCard(items, 0, 'down', true);
  assert.equal(order(moved), '102');
  assert.equal(moved[1].height, 375);
});

test('height is bounded for imported layouts and respects presentation mode', () => {
  assert.equal(chartHeight(), 265);
  assert.equal(chartHeight(undefined, true), 300);
  assert.equal(chartHeight(375, true), 375);
  assert.equal(chartHeight(-1), 160);
  assert.equal(chartHeight(2000), 800);
  assert.equal(chartHeight(NaN), 265);
});

test('width is bounded and legacy half and full cards keep their size', () => {
  assert.equal(chartColumns({ span: 1 }), 6);
  assert.equal(chartColumns({ span: 2 }), 12);
  assert.equal(widthPatch(0).columns, 3);
  assert.deepEqual(widthPatch(15), { columns: 12, span: 2 });
  assert.equal(widthPatch(7.7).columns, 8);
});

test('custom widths wrap at twelve tracks and collapse on mobile', () => {
  const sizes = [4, 8, 3, 3, 3, 3, 9, 6].map(widthPatch);
  assert.deepEqual(layoutRows(sizes, false), [[0, 1], [2, 3, 4, 5], [6], [7]]);
  assert.equal(layoutRows(sizes, true).length, sizes.length);
});

test('repeated dragging preserves sizes, order and boundaries', () => {
  const items = [3, 4, 5, 12].map(widthPatch);
  const moved = reorderCards(reorderCards(items, 0, 3), 3, 1);
  assert.deepEqual(moved.map(chartColumns), [4, 3, 5, 12]);
  assert.equal(reorderCards(items, 1, -1), items);
  assert.equal(reorderCards(items, 2, 4), items);
  assert.deepEqual(items.map(chartColumns), [3, 4, 5, 12]);
});
