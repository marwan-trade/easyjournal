import test from 'node:test';
import assert from 'node:assert/strict';
import { comparedCurves, heatmap, niceTicks, pairRates, pairSlots, timeBuckets } from '../src/core/domain/compare.js';
import { normalizeTrade } from '../src/core/domain/trade.js';
import { DEFAULT_SETTINGS as S } from '../src/core/store/settings.js';

const T = (id, date, pair, result, pips) => normalizeTrade({ id, mode: 'reel', date, pair, result, pips, lots: 0.01, createdAt: 1 });
const L = [T('a', '2026-10-05', 'USDJPY', 'Gagnant', 40), T('b', '2026-12-07', 'USDJPY', 'Perdant', 10), T('c', '2026-12-08', 'GBPJPY', 'Perdant', 20), T('d', '2026-12-08', 'GBPJPY', 'À égalité', 0), T('e', '2026-12-09', 'CHFJPY', '', null)];

test('courbes comparées : même axe, cumul exact, triées, trades en cours ignorés', () => {
  const r = comparedCurves(L, 'pips', S);
  assert.deepEqual(r.keys, ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(r.series.map((s) => [s.pair, s.values]), [['USDJPY', [40, 40, 30]], ['GBPJPY', [0, 0, -20]]]);
  assert.equal(comparedCurves([], 'pips', S).series.length, 0);
});
test('période courte : par jour, sans les week-ends vides', () => { assert.deepEqual(timeBuckets([L[1], T('z', '2026-12-14', 'USDJPY', 'Gagnant', 1)]).keys, ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14']); });
test('couleurs : stables, et uniques jusqu’à 8 paires', () => {
  const c = pairSlots([...L, T('x', '2026-01-01', 'EURUSD', 'Gagnant', 1)]);
  assert.equal(c.get('USDJPY'), 5); assert.equal(c.get('EURUSD'), 6); assert.equal(pairSlots(L).get('USDJPY'), 5);
  const none = pairSlots([T('x', '2026-01-01', 'EURUSD', 'Gagnant', 1), T('y', '2026-01-02', 'GBPUSD', 'Gagnant', 1)]);
  assert.notEqual(none.get('EURUSD'), none.get('GBPUSD'));
});
test('réussite : égalités exclues', () => { const g = pairRates(L, S).find((r) => r.pair === 'GBPJPY'); assert.equal(g.rate, 0); assert.equal(g.count, 2); });
test('carte de chaleur : bon jour, bonne valeur', () => {
  const h = heatmap(L, 'pips', S); assert.deepEqual(h.days, [1, 2, 3, 4, 5]);
  const u = h.rows.find((r) => r.pair === 'USDJPY'); assert.equal(u.cells[0].value, 30); assert.equal(u.cells[0].count, 2); assert.equal(u.cells[1], null);
});
test('graduations rondes contenant 0', () => { assert.deepEqual(niceTicks(-147, 256), [-200, 0, 200, 400]); assert.ok(niceTicks(0, 0).includes(0)); assert.ok(niceTicks(-0.4, 1.7).includes(0)); });
