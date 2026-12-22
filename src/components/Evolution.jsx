import { useState } from 'react';
import { money, formatNumber } from '../format.js';
import LineChart from './LineChart.jsx';
import PairCharts from './PairCharts.jsx';

/** Le graphique général (argent, pips, +1/−1) avec ses graphiques par paire dépliables. */
export default function Evolution({ trades, curves, settings, noDeposit, onSelect, moneyLabel = 'Capital', i = 5 }) {
  const [chosen, setChosen] = useState(null);
  // Courbe par défaut : la première qui a assez de points (argent, puis pips, puis +1/−1).
  const tab = chosen ?? ['money', 'pips', 'outcome'].find((k) => curves[k === 'money' ? 'equity' : k].length > 1) ?? 'outcome';
  const count = (v) => formatNumber(v, { digits: 0, sign: true });
  const series = {
    money: { pts: curves.equity, fy: (v) => money(v, settings, { digits: 0 }), label: moneyLabel },
    pips: { pts: curves.pips, fy: count, label: 'Pips cumulés' },
    outcome: { pts: curves.outcome, fy: count, label: 'Gagnants moins perdants' },
  }[tab];
  return (
    <section className="feature" style={{ '--i': i }}>
      <div className="card flat">
        <div className="card-head"><h2>Évolution</h2>
          <div className="seg sm" role="group" aria-label="Type de courbe">
            {[['money', 'Argent'], ['pips', 'Pips'], ['outcome', '+1 / −1']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} aria-pressed={tab === k} onClick={() => setChosen(k)}>{l}</button>)}
          </div></div>
        <LineChart key={tab} points={series.pts} formatY={series.fy} label={series.label} onSelect={onSelect} />
        <p className="chart-hint">Clique sur un point pour ouvrir le trade correspondant.</p>
        <PairCharts trades={trades} settings={settings} kind={tab} formatY={tab === 'money' ? (v) => money(v, settings, { digits: 2, sign: true }) : series.fy} noDeposit={noDeposit} onSelect={onSelect} />
      </div>
    </section>
  );
}
