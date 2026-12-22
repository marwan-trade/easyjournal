/** Filtres du Journal : fonctions pures (aucun accès DOM ni stockage). Filtrer ne modifie jamais les trades. */
import { isCompleted, signedPips, parseNum, isValidISODate } from './trade.js';
import { periodRange, periodLabel, inPeriod } from './period.js';

export const LISTS = ['pair', 'result', 'scenario', 'timeframe', 'side', 'rules'];
export const OPEN = '__open'; // résultat « En cours »
export const LIST_NAMES = { pair: 'Paire', result: 'Résultat', scenario: 'Scénario', timeframe: 'Timeframe', side: 'Sens', rules: 'Règles' };
const RULES = { yes: 'Respectées', no: 'Non respectées', none: 'Non renseignées' };

export const EMPTY_FILTER = {
  q: '', pair: [], result: [], scenario: [], timeframe: [], side: [], rules: [],
  shot: '', // '' | 'yes' | 'no'
  todo: false, // trades terminés sans pips ou sans solde réel
  pipsMin: '', pipsMax: '', rrMin: '',
  date: null, // null | { kind: 'day'|'week'|'month'|'year', anchor } | { kind: 'custom', from, to }
};

const okDate = (d) => {
  if (!d || typeof d !== 'object') return null;
  if (d.kind === 'custom') {
    const from = isValidISODate(d.from) ? d.from : ''; const to = isValidISODate(d.to) ? d.to : '';
    return from || to ? { kind: 'custom', from, to } : null;
  }
  return ['day', 'week', 'month', 'year'].includes(d.kind) && isValidISODate(d.anchor) ? { kind: d.kind, anchor: d.anchor } : null;
};

/** Remet en forme un filtre lu dans le stockage (clés inconnues ignorées, valeurs invalides retirées). */
export function normalizeFilter(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out = { ...EMPTY_FILTER };
  for (const k of LISTS) out[k] = Array.isArray(r[k]) ? [...new Set(r[k].filter((x) => typeof x === 'string' && x))].sort() : [];
  for (const k of ['q', 'pipsMin', 'pipsMax', 'rrMin']) out[k] = typeof r[k] === 'string' ? r[k] : '';
  out.shot = ['yes', 'no'].includes(r.shot) ? r.shot : '';
  out.todo = r.todo === true;
  out.date = okDate(r.date);
  return out;
}

export const valueOf = (t, k) => (k === 'result' ? t.result || OPEN : k === 'rules' ? (t.rulesFollowed === true ? 'yes' : t.rulesFollowed === false ? 'no' : 'none') : t[k]);
export const labelOf = (k, v) => (k === 'result' && v === OPEN ? 'En cours' : k === 'rules' ? RULES[v] ?? v : v);
const plain = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const dateRange = (d) => (!d ? { from: null, to: null } : d.kind === 'custom' ? { from: d.from || null, to: d.to || null } : periodRange(d.kind, d.anchor));

/** Trades qui passent le filtre. `skip` ignore un critère (pour compter ses choix possibles). */
export function applyFilter(trades, f, skip = '') {
  const range = dateRange(skip === 'date' ? null : f.date);
  const words = plain(f.q).split(/\s+/).filter(Boolean);
  const [min, max, rr] = [parseNum(f.pipsMin), parseNum(f.pipsMax), parseNum(f.rrMin)];
  return trades.filter((t) => {
    if (!inPeriod(t.date, range)) return false;
    for (const k of LISTS) if (k !== skip && f[k].length && !f[k].includes(valueOf(t, k))) return false;
    if (f.shot && (f.shot === 'yes') !== Boolean(t.screenshot)) return false;
    if (f.todo && !(isCompleted(t) && (t.pips === null || t.balance === null))) return false;
    if (min !== null || max !== null) {
      const p = signedPips(t);
      if (p === null || (min !== null && p < min) || (max !== null && p > max)) return false;
    }
    if (rr !== null && !(t.rr >= rr)) return false;
    if (words.length) {
      const text = plain([t.pair, t.scenario, t.side, t.timeframe, t.result || 'en cours', t.notes, ...t.tags].join(' '));
      if (!words.every((w) => text.includes(w))) return false;
    }
    return true;
  });
}

/** Choix possibles d'un critère avec le nombre de trades de chacun, en tenant compte des autres filtres. */
export function facets(trades, f, k) {
  const counts = new Map();
  for (const t of trades) { const v = valueOf(t, k); if (v) counts.set(v, 0); }
  for (const v of f[k]) if (!counts.has(v)) counts.set(v, 0); // un choix actif reste visible, même à 0
  for (const t of applyFilter(trades, f, k)) { const v = valueOf(t, k); if (v) counts.set(v, counts.get(v) + 1); }
  const order = { result: ['Gagnant', 'Perdant', 'À égalité', OPEN], rules: ['yes', 'no', 'none'] }[k];
  return [...counts].map(([value, count]) => ({ value, count, label: labelOf(k, value), on: f[k].includes(value) }))
    .sort((a, b) => (order ? order.indexOf(a.value) - order.indexOf(b.value) : a.label.localeCompare(b.label, 'fr', { numeric: true })));
}

export const toggleValue = (f, k, v) => ({ ...f, [k]: f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v].sort() });

const shortISO = (iso) => iso.split('-').reverse().join('/');
export function dateLabel(d) {
  if (!d) return '';
  if (d.kind !== 'custom') return (d.kind === 'week' ? 'Semaine du ' : '') + periodLabel(d.kind, d.anchor);
  return d.from && d.to ? `${shortISO(d.from)} → ${shortISO(d.to)}` : d.from ? `Depuis le ${shortISO(d.from)}` : `Jusqu'au ${shortISO(d.to)}`;
}

/** Filtres actifs sous forme de pastilles : { key, label, next } où `next` est le filtre sans cette pastille. */
export function activeChips(f) {
  const out = [];
  if (f.date) out.push({ key: 'date', label: dateLabel(f.date), next: { ...f, date: null } });
  for (const k of LISTS) for (const v of f[k]) out.push({ key: `${k}:${v}`, label: k === 'rules' ? `Règles ${labelOf(k, v).toLowerCase()}` : labelOf(k, v), next: toggleValue(f, k, v) });
  if (f.shot) out.push({ key: 'shot', label: f.shot === 'yes' ? 'Avec capture' : 'Sans capture', next: { ...f, shot: '' } });
  if (f.todo) out.push({ key: 'todo', label: 'À compléter', next: { ...f, todo: false } });
  for (const [k, l] of [['pipsMin', 'Pips ≥'], ['pipsMax', 'Pips ≤'], ['rrMin', 'RR ≥ 1:']]) if (parseNum(f[k]) !== null) out.push({ key: k, label: `${l}${k === 'rrMin' ? '' : ' '}${f[k]}`, next: { ...f, [k]: '' } });
  if (f.q.trim()) out.push({ key: 'q', label: `« ${f.q.trim()} »`, next: { ...f, q: '' } });
  return out;
}

/** Partie enregistrable d'un filtre : tout sauf la date, qui se choisit toujours dans le calendrier. */
export const withoutDate = (f) => ({ ...normalizeFilter(f), date: null });
export const sameCriteria = (a, b) => JSON.stringify(withoutDate(a)) === JSON.stringify(withoutDate(b));

/** Total d'un groupe : pips si saisis, sinon gagnants − perdants pour la couleur. */
export function totalOf(list) {
  const pips = list.map(signedPips).filter((p) => p !== null);
  const sum = pips.length ? Math.round(pips.reduce((a, b) => a + b, 0) * 10) / 10 : null;
  const score = sum ?? list.filter((t) => t.result === 'Gagnant').length - list.filter((t) => t.result === 'Perdant').length;
  return { count: list.length, pips: sum, tone: !list.length ? '' : score > 0 ? 'pos' : score < 0 ? 'neg' : 'nul' };
}

/** Années proposées : celles des trades, et toujours au moins les 3 dernières et la prochaine. */
export function yearList(trades, thisYear) {
  const ys = trades.map((t) => Number(t.date.slice(0, 4))).filter((y) => y > 1970);
  const from = Math.min(thisYear - 3, ...ys); const to = Math.max(thisYear + 1, ...ys);
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

const pad = (n) => String(n).padStart(2, '0');
/** Semaines (lundi d'abord) d'un mois ; samedi et dimanche seulement s'il y a des trades ces jours-là. */
export function monthGrid(trades, year, month) {
  const byDay = new Map();
  const prefix = `${year}-${pad(month)}-`;
  for (const t of trades) if (t.date.startsWith(prefix)) { if (!byDay.has(t.date)) byDay.set(t.date, []); byDay.get(t.date).push(t); }
  const lead = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const weeks = [];
  for (let start = 1 - lead; start <= last; start += 7) {
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = start + i;
      if (d < 1 || d > last) return null;
      const iso = prefix + pad(d);
      return { iso, d, ...totalOf(byDay.get(iso) ?? []) };
    });
    weeks.push({ anchor: days.find(Boolean).iso, days });
  }
  const weekend = weeks.some((w) => w.days[5]?.count || w.days[6]?.count);
  const cols = weekend ? 7 : 5;
  return { cols, weeks: weeks.map((w) => ({ ...w, days: w.days.slice(0, cols) })).filter((w) => w.days.some(Boolean)).map((w) => ({ ...w, anchor: w.days.find(Boolean).iso, count: w.days.reduce((a, d) => a + (d?.count ?? 0), 0) })) };
}
