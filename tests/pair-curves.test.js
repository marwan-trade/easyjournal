import test from 'node:test';
import assert from 'node:assert/strict';
import { pairCurves } from '../src/core/domain/stats.js';
import { normalizeTrade } from '../src/core/domain/trade.js';
import { DEFAULT_SETTINGS } from '../src/core/store/settings.js';

const T = (id, date, pair, result, pips) => normalizeTrade({ id, mode: 'reel', date, pair, result, pips, lots: 0.01, createdAt: 1 });
const list = [T('a', '2026-12-01', 'USDJPY', 'Gagnant', 30), T('b', '2026-12-02', 'GBPJPY', 'Perdant', 20), T('c', '2026-12-03', 'USDJPY', 'Perdant', 10), T('d', '2026-12-04', 'CHFJPY', '', null)];

test('une courbe par paire, depuis 0, triée du meilleur au moins bon ; trades en cours ignorés', () => {
  const r = pairCurves(list, DEFAULT_SETTINGS, 'pips');
  assert.deepEqual(r.map((x) => [x.pair, x.total, x.count, x.wins, x.losses]), [['USDJPY', 20, 2, 1, 1], ['GBPJPY', -20, 1, 0, 1]]);
  assert.deepEqual(r[0].points.map((p) => p.value), [0, 30, 20]);
});
test('la somme des paires égale le total général', () => {
  const sum = pairCurves(list, DEFAULT_SETTINGS, 'outcome').reduce((a, r) => a + r.total, 0);
  assert.equal(sum, -1);
});
