import { useState } from 'react';
import { pairCurves } from '../core/domain/stats.js';
import { formatPercent, signClass } from '../format.js';
import LineChart from './LineChart.jsx';

const KEY = 'easyjournal.pairCharts';
const wasOpen = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

/** Bouton dépliable sous le graphique général : un graphique par paire, du meilleur total au moins bon. */
export default function PairCharts({ trades, settings, kind, formatY, noDeposit, onSelect }) {
  const [open, setOpen] = useState(wasOpen);
  const [same, setSame] = useState(true); // même échelle verticale pour toutes : les courbes se comparent directement
  const toggle = () => { try { localStorage.setItem(KEY, open ? '0' : '1'); } catch { /* ignoré */ } setOpen(!open); };
  const hidden = kind === 'money' && noDeposit;
  const rows = open && !hidden ? pairCurves(trades, settings, kind) : [];
  const values = rows.flatMap((r) => r.points.map((p) => p.value));
  const domain = same && values.length ? [Math.min(...values), Math.max(...values)] : null;
  return (
    <div className="pairs">
      <div className="pairsbar">
        <button type="button" className="btn" aria-expanded={open} aria-controls="pair-charts" onClick={toggle}><i aria-hidden="true">▾</i>{open ? 'Masquer les graphiques par paire' : 'Comparer par paire'}</button>
        {open && rows.length > 1 && <label><input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} />Même échelle pour toutes</label>}
      </div>
      {open && <div id="pair-charts">
        {hidden ? <p className="muted">Écris ton dépôt pour voir l'argent par paire, ou choisis « Pips ».</p>
          : rows.length === 0 ? <p className="muted">Aucun trade terminé pour le moment.</p>
          : <div className="pairgrid">{rows.map((r) => (
            <article key={r.pair} className="paircard">
              <header><h3>{r.pair}</h3><b className={signClass(r.total)}>{r.total === null ? '—' : formatY(r.total)}</b></header>
              <div className="sub">{r.count} trade{r.count > 1 ? 's' : ''} · {r.wins} G / {r.losses} P{r.winRate === null ? '' : ` · ${formatPercent(r.winRate)} de réussite`}</div>
              <LineChart key={kind} points={r.points} formatY={formatY} label={`${r.pair} : évolution cumulée`} onSelect={onSelect} width={400} height={210} domain={domain} zero />
            </article>))}</div>}
      </div>}
    </div>
  );
}
