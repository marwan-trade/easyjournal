import test from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_FILTER, activeChips, applyFilter, facets, monthGrid, normalizeFilter, sameCriteria, toggleValue, withoutDate, yearList } from '../src/core/domain/filter.js';
import { normalizeTrade } from '../src/core/domain/trade.js';
import { mergeSettings, mergeSettingSets } from '../src/core/store/settings.js';

const T = (id, date, pair, result, pips, more = {}) => normalizeTrade({ id, mode: 'reel', date, pair, result, pips, balance: 1, createdAt: 1, ...more });
const L = [
  T('a', '2025-06-10', 'USDJPY', 'Gagnant', 40, { rulesFollowed: true }),
  T('b', '2026-12-21', 'GBPJPY', 'Perdant', 24, { rulesFollowed: false, notes: 'Entrée trop tôt' }),
  T('c', '2026-12-22', 'USDJPY', 'Perdant', 10, { rulesFollowed: true, screenshot: 'data:x' }),
  T('d', '2026-12-22', 'CHFJPY', '', null),
  T('e', '2026-11-30', 'CHFJPY', 'Gagnant', null),
];
const ids = (f) => applyFilter(L, { ...EMPTY_FILTER, ...f }).map((t) => t.id).join('');

test('filtre vide : tout passe, et les trades ne sont pas modifiés', () => { const before = JSON.stringify(L); assert.equal(ids({}), 'abcde'); assert.equal(JSON.stringify(L), before); });
test('plusieurs valeurs = OU, plusieurs critères = ET', () => {
  assert.equal(ids({ pair: ['GBPJPY', 'USDJPY'] }), 'abc');
  assert.equal(ids({ pair: ['GBPJPY', 'USDJPY'], result: ['Perdant'] }), 'bc');
  assert.equal(ids({ result: ['Perdant'], rules: ['no'] }), 'b');
  assert.equal(ids({ result: ['__open'] }), 'd');
});
test('dates : jour, semaine, mois, année, libres', () => {
  assert.equal(ids({ date: { kind: 'day', anchor: '2026-12-22' } }), 'cd');
  assert.equal(ids({ date: { kind: 'week', anchor: '2026-12-24' } }), 'bcd');
  assert.equal(ids({ date: { kind: 'month', anchor: '2026-11-01' } }), 'e');
  assert.equal(ids({ date: { kind: 'year', anchor: '2025-01-01' } }), 'a');
  assert.equal(ids({ date: { kind: 'custom', from: '2026-12-22', to: '' } }), 'cd');
});
test('pips signés, capture, à compléter, recherche sans accents', () => {
  assert.equal(ids({ pipsMin: '20' }), 'a'); assert.equal(ids({ pipsMax: '-20' }), 'b');
  assert.equal(ids({ shot: 'yes' }), 'c'); assert.equal(ids({ todo: true }), 'e');
  assert.equal(ids({ q: 'ENTREE gbp' }), 'b');
});
test('facettes : comptes selon les autres filtres, choix actif gardé à 0', () => {
  const f = { ...EMPTY_FILTER, result: ['Perdant'], pair: ['EURNZD'] };
  assert.deepEqual(facets(L, f, 'pair').map((o) => [o.value, o.count]), [['CHFJPY', 0], ['EURNZD', 0], ['GBPJPY', 1], ['USDJPY', 1]]);
});
test('pastilles : retirer une pastille retire ce critère', () => {
  const f = { ...EMPTY_FILTER, pair: ['USDJPY'], date: { kind: 'year', anchor: '2026-01-01' } };
  const c = activeChips(f); assert.deepEqual(c.map((x) => x.label), ['2026', 'USDJPY']);
  assert.deepEqual(c[1].next.pair, []); assert.ok(c[1].next.date);
});
test('filtre enregistré : sans date, ordre indifférent, valeurs abîmées nettoyées', () => {
  const f = toggleValue(toggleValue(EMPTY_FILTER, 'pair', 'USDJPY'), 'pair', 'CHFJPY');
  assert.equal(withoutDate({ ...f, date: { kind: 'day', anchor: '2026-12-22' } }).date, null);
  assert.ok(sameCriteria(f, { pair: ['USDJPY', 'CHFJPY'] }));
  assert.deepEqual(normalizeFilter({ pair: 'x', result: [3], date: { kind: 'day', anchor: 'zz' } }), normalizeFilter(null));
});
test('filtres enregistrés gardés par les réglages et par la synchro avec un appareil ancien', () => {
  const s = mergeSettings({ savedFilters: [{ id: '1', name: 'GBPJPY', f: { pair: ['GBPJPY'] } }] });
  assert.equal(s.savedFilters.length, 1);
  const old = { data: { theme: 'dark' }, at: 99, keyAt: { theme: 99 } };
  assert.equal(mergeSettingSets({ data: s, at: 5, keyAt: { savedFilters: 5 } }, old).data.savedFilters.length, 1);
});
test('calendrier : lundi d’abord, week-end seulement si utile ; années', () => {
  const g = monthGrid(L, 2026, 12);
  assert.equal(g.cols, 5); assert.equal(g.weeks[0].days[0], null); assert.equal(g.weeks[0].days[1].d, 1);
  assert.deepEqual([g.weeks[3].days[0].pips, g.weeks[3].days[0].tone], [-24, 'neg']);
  assert.equal(monthGrid([T('w', '2026-12-20', 'USDJPY', 'Gagnant', 5)], 2026, 12).cols, 7);
  assert.equal(monthGrid([], 2026, 8).weeks.length, 5); // le 1er août 2026 est un samedi
  assert.deepEqual(yearList(L, 2026), [2023, 2024, 2025, 2026, 2027]);
});
