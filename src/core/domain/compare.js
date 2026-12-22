/** Données des diagrammes de comparaison par paire (page Analyse). Fonctions pures. */
import { compareTrades, isCompleted, signedPips } from './trade.js';
import { effectivePnl } from './money.js';

/** Valeur d'un trade selon la mesure : 'pips' | 'money' | 'outcome' (+1 / −1). null si non renseignée. */
export function metricValue(t, metric, settings) {
  if (!isCompleted(t)) return null;
  if (metric === 'pips') return signedPips(t);
  if (metric === 'money') return effectivePnl(t, settings)?.value ?? null;
  return t.result === 'Gagnant' ? 1 : t.result === 'Perdant' ? -1 : 0;
}

export const COLOR_SLOTS = 8;
const FIXED = ['CHFJPY', 'EURNZD', 'GBPAUD', 'GBPJPY', 'USDJPY']; // les paires suivies gardent toujours la même couleur
/** Couleur (1 à 8) de chaque paire, d'après TOUS les trades : un filtre ne change jamais la couleur d'une paire. 0 = gris. */
export function pairSlots(trades) {
  const first = new Map();
  for (const t of [...trades].sort(compareTrades)) if (t.pair && !first.has(t.pair)) first.set(t.pair, first.size);
  const out = new Map(FIXED.map((p, i) => [p, i + 1]));
  const used = FIXED.filter((p) => first.has(p)).length;
  const free = [6, 7, 8, ...(used ? [] : [1, 2, 3, 4, 5])];
  for (const p of first.keys()) if (!out.has(p)) out.set(p, free.shift() ?? 0);
  return out;
}

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const utc = (s) => new Date(`${s}T00:00:00Z`);

/** Découpe la période des trades : par jour jusqu'à 62 jours, sinon par mois. */
export function timeBuckets(trades) {
  if (!trades.length) return { unit: 'day', keys: [] };
  const dates = trades.map((t) => t.date).sort();
  const from = utc(dates[0]); const to = utc(dates[dates.length - 1]);
  const keys = [];
  if ((to - from) / 86400000 <= 62) {
    const has = new Set(dates);
    for (let d = from; d <= to; d = new Date(d.getTime() + 86400000)) if (d.getUTCDay() % 6 !== 0 || has.has(iso(d))) keys.push(iso(d));
    return { unit: 'day', keys };
  }
  for (let d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1)); d <= to; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) keys.push(iso(d).slice(0, 7));
  return { unit: 'month', keys };
}

/** Courbes cumulées de toutes les paires sur le même axe de temps, du meilleur total au moins bon. */
export function comparedCurves(trades, metric, settings) {
  const list = trades.filter((t) => t.pair && metricValue(t, metric, settings) !== null);
  const { unit, keys } = timeBuckets(list);
  const at = new Map(keys.map((k, i) => [k, i]));
  const byPair = new Map();
  for (const t of list) {
    if (!byPair.has(t.pair)) byPair.set(t.pair, { pair: t.pair, count: 0, steps: new Array(keys.length).fill(0) });
    const g = byPair.get(t.pair); g.count += 1; g.steps[at.get(unit === 'day' ? t.date : t.date.slice(0, 7))] += metricValue(t, metric, settings);
  }
  const series = [...byPair.values()].map(({ pair, count, steps }) => { let v = 0; const values = steps.map((x) => (v = Math.round((v + x) * 1e6) / 1e6)); return { pair, count, values, total: v }; });
  return { unit, keys, series: series.sort((a, b) => b.total - a.total || a.pair.localeCompare(b.pair)) };
}

/** Graduations rondes contenant 0. */
export function niceTicks(min, max, n = 4) {
  const lo = Math.min(0, min); const hi = Math.max(0, max); const raw = ((hi - lo) || 1) / n;
  const p = 10 ** Math.floor(Math.log10(raw)); const step = [1, 2, 5, 10].map((x) => x * p).find((x) => x >= raw * 0.999);
  const a = Math.floor(lo / step + 1e-9) * step; let b = Math.ceil(hi / step - 1e-9) * step; if (b <= a) b = a + step;
  return Array.from({ length: Math.round((b - a) / step) + 1 }, (_, i) => Math.round((a + i * step) * 1e6) / 1e6);
}

/** Taux de réussite de chaque paire (égalités exclues, comme partout). */
export function pairRates(trades, settings) {
  const m = new Map();
  for (const t of trades) { if (!isCompleted(t) || !t.pair) continue; if (!m.has(t.pair)) m.set(t.pair, []); m.get(t.pair).push(t); }
  return [...m].map(([pair, l]) => {
    const wins = l.filter((t) => t.result === 'Gagnant').length; const losses = l.filter((t) => t.result === 'Perdant').length;
    const p = l.map((t) => metricValue(t, 'pips', settings)).filter((v) => v !== null);
    return { pair, count: l.length, wins, losses, rate: wins + losses ? wins / (wins + losses) : null, pips: p.length ? p.reduce((a, b) => a + b, 0) : null };
  }).sort((a, b) => a.pair.localeCompare(b.pair));
}

/** Tableau paire × jour de la semaine (1 = lundi … 7 = dimanche ; week-end seulement s'il y a des trades). */
export function heatmap(trades, metric, settings) {
  const cells = new Map(); let weekend = false; const pairs = new Set();
  for (const t of trades) {
    if (!isCompleted(t) || !t.pair) continue;
    const day = utc(t.date).getUTCDay() || 7; if (day > 5) weekend = true; pairs.add(t.pair);
    const k = `${t.pair}|${day}`; const c = cells.get(k) ?? { count: 0, wins: 0, losses: 0, value: null };
    c.count += 1; if (t.result === 'Gagnant') c.wins += 1; if (t.result === 'Perdant') c.losses += 1;
    const v = metricValue(t, metric, settings); if (v !== null) c.value = (c.value ?? 0) + v;
    cells.set(k, c);
  }
  const days = weekend ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5];
  const top = Math.max(0, ...[...cells.values()].map((c) => Math.abs(c.value ?? 0)));
  return { days, rows: [...pairs].sort().map((pair) => ({ pair, cells: days.map((d) => { const c = cells.get(`${pair}|${d}`); return c ? { ...c, strength: top && c.value ? c.value / top : 0 } : null; }) })) };
}
