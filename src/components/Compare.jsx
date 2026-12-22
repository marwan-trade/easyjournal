import { useState } from 'react';
import { comparedCurves, heatmap, niceTicks, pairRates } from '../core/domain/compare.js';
import { formatNumber, formatPercent, money } from '../format.js';

const DAYS = ['', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const plural = (n) => `${n} trade${n > 1 ? 's' : ''}`;
const colorOf = (slots, pair) => (slots.get(pair) ? `var(--s${slots.get(pair)})` : 'var(--muted)');
const formatter = (metric, settings) => (v) => (metric === 'money' ? money(v, settings, { sign: true, digits: 2 }) : formatNumber(v, { sign: true, digits: metric === 'pips' ? 1 : 0 }));

function Metric({ value, onChange, noDeposit }) {
  return <div className="seg sm" role="group" aria-label="Mesure">{[['pips', 'Pips'], ...(noDeposit ? [] : [['money', 'Argent']]), ['outcome', '+1 / −1']].map(([k, l]) => <button key={k} type="button" className={value === k ? 'on' : ''} aria-pressed={value === k} onClick={() => onChange(k)}>{l}</button>)}</div>;
}
const startMetric = (trades) => (trades.some((t) => t.pips !== null) ? 'pips' : 'outcome');

/** 1 · Toutes les paires sur le même graphique. */
export function CurvesCard({ trades, settings, slots, noDeposit, i }) {
  const [metric, setMetric] = useState(() => startMetric(trades));
  const [hover, setHover] = useState(null);
  const { unit, keys, series } = comparedCurves(trades, metric, settings);
  const fmt = formatter(metric, settings); const n = keys.length;
  const all = series.flatMap((s) => s.values);
  const ticks = niceTicks(Math.min(0, ...all), Math.max(0, ...all)); const lo = ticks[0]; const hi = ticks[ticks.length - 1];
  const y = (v) => ((hi - v) / (hi - lo)) * 100; const x = (k) => ((k + 1) / n) * 100; // chaque courbe part de 0, à gauche
  const name = (k) => { const [yy, m, d] = k.split('-'); return unit === 'day' ? `${Number(d)} ${MONTHS[m - 1]}` : `${MONTHS[m - 1]} ${yy.slice(2)}`; };
  const every = Math.ceil(n / 7); const h = hover !== null && hover < n ? hover : null;
  const labels = series.map((s) => ({ ...s, y: y(s.total) }));
  // Étiquettes de fin : on les écarte pour qu'elles ne se chevauchent pas.
  labels.forEach((l, k) => { l.at = k ? Math.max(l.y, labels[k - 1].at + 7) : l.y; });
  const over = labels.length ? Math.max(0, labels[labels.length - 1].at - 100) : 0;
  const move = (e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * n) - 1))); };
  return (
    <section className="card flat" style={{ '--i': i }}>
      <div className="card-head"><div><h2>Courbes comparées</h2><div className="sub">Total cumulé de chaque paire, {unit === 'day' ? 'jour par jour' : 'mois par mois'}</div></div><Metric value={metric} onChange={setMetric} noDeposit={noDeposit} /></div>
      {!series.length ? <p className="muted">Pas encore de valeur à tracer pour cette mesure.</p> : <>
        <div className="cmp">
          <div className="cmpplot" onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)}>
            {ticks.map((t) => <div key={t} className={`cmptick${t === 0 ? ' z' : ''}`} style={{ top: `${y(t)}%` }}><span>{metric === 'money' ? money(t, settings, { sign: true, digits: Number.isInteger(t) ? 0 : 2 }) : fmt(t)}</span></div>)}
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`Courbes comparées. ${series.map((s) => `${s.pair} ${fmt(s.total)}`).join(', ')}`}>
              {series.map((s) => <path key={s.pair} d={`M0 ${y(0)}${s.values.map((v, k) => `L${x(k)} ${y(v)}`).join('')}`} fill="none" stroke={colorOf(slots, s.pair)} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />)}
            </svg>
            {h !== null && <><div className="cmpcross" style={{ left: `${x(h)}%` }} />{series.map((s) => <i key={s.pair} className="cmpdot" style={{ left: `${x(h)}%`, top: `${y(s.values[h])}%`, background: colorOf(slots, s.pair) }} />)}
              <div className="cmptip" style={x(h) > 50 ? { right: `calc(${100 - x(h)}% + 14px)` } : { left: `calc(${x(h)}% + 14px)` }}><b>{name(keys[h])}</b>{[...series].sort((a, b) => b.values[h] - a.values[h]).map((s) => <div key={s.pair}><i style={{ background: colorOf(slots, s.pair) }} />{s.pair}<b>{fmt(s.values[h])}</b></div>)}</div></>}
          </div>
          <div className="cmpends" aria-hidden="true">{labels.map((l) => <div key={l.pair} style={{ top: `${l.at - over}%` }}><i style={{ background: colorOf(slots, l.pair) }} />{l.pair} <b>{fmt(l.total)}</b></div>)}</div>
          <div className="cmpx" aria-hidden="true">{keys.map((k, q) => (n - 1 - q) % every === 0 && <span key={k} style={{ left: `${x(q)}%` }}>{name(k)}</span>)}</div>
        </div>
        <ul className="cmplegend">{series.map((s) => <li key={s.pair}><i style={{ background: colorOf(slots, s.pair) }} />{s.pair} <b>{fmt(s.total)}</b></li>)}</ul>
      </>}
    </section>
  );
}

/** 4 · Un anneau de réussite par paire. */
export function RingsCard({ trades, settings, slots, i }) {
  const rows = pairRates(trades, settings);
  const C = 2 * Math.PI * 50;
  return (
    <section className="card flat" style={{ '--i': i }}>
      <h2>Taux de réussite</h2><div className="sub">Part de trades gagnants pour chaque paire</div>
      <div className="rings">{rows.map((r) => (
        <div key={r.pair}>
          <div className="ring"><svg viewBox="0 0 120 120" role="img" aria-label={`${r.pair} : ${r.rate === null ? 'pas de résultat' : `${formatPercent(r.rate)} de réussite`}`}>
            <circle cx="60" cy="60" r="50" fill="none" stroke="var(--line)" strokeWidth="10" />
            {r.rate > 0 && <circle cx="60" cy="60" r="50" fill="none" stroke={colorOf(slots, r.pair)} strokeWidth="10" strokeDasharray={`${r.rate * C} ${C}`} transform="rotate(-90 60 60)" />}</svg>
            <b>{r.rate === null ? '—' : formatPercent(r.rate)}</b></div>
          <strong>{r.pair}</strong><small>{r.wins} G / {r.losses} P</small><small>{r.pips === null ? plural(r.count) : `${formatNumber(r.pips, { sign: true })} pips`}</small>
        </div>))}</div>
    </section>
  );
}

/** 5 · Carte de chaleur : paire × jour de la semaine. */
export function HeatCard({ trades, settings, noDeposit, i }) {
  const [metric, setMetric] = useState(() => startMetric(trades));
  const { days, rows } = heatmap(trades, metric, settings); const fmt = formatter(metric, settings);
  const bg = (s) => (s ? { background: `color-mix(in srgb,var(${s > 0 ? '--win' : '--loss'}) ${Math.round(10 + Math.abs(s) * 42)}%,transparent)` } : undefined);
  return (
    <section className="card flat" style={{ '--i': i }}>
      <div className="card-head"><div><h2>Paire et jour de la semaine</h2><div className="sub">Plus la case est colorée, plus le total est fort. Moins de 5 trades : trop peu pour conclure.</div></div><Metric value={metric} onChange={setMetric} noDeposit={noDeposit} /></div>
      <div className="heatwrap"><table className="heat"><thead><tr><th scope="col">Paire</th>{days.map((d) => <th key={d} scope="col">{DAYS[d]}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.pair}><th scope="row">{r.pair}</th>{r.cells.map((c, k) => <td key={days[k]}>{c ? <div style={bg(c.strength)}><b>{c.value === null ? '—' : fmt(c.value)}</b><small>{c.wins + c.losses ? `${formatPercent(c.wins / (c.wins + c.losses))} · ` : ''}{plural(c.count)}</small></div> : <div className="none">·</div>}</td>)}</tr>)}</tbody></table></div>
    </section>
  );
}
