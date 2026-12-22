import { useState } from 'react';
import { saveSettings } from '../store.js';
import { newId } from '../core/domain/trade.js';
import { periodRange, periodLabel, todayISO } from '../core/domain/period.js';
import { EMPTY_FILTER, LISTS, LIST_NAMES, activeChips, applyFilter, dateLabel, facets, monthGrid, normalizeFilter, sameCriteria, toggleValue, totalOf, withoutDate, yearList } from '../core/domain/filter.js';
import { formatNumber } from '../format.js';
import YearWheel from './YearWheel.jsx';
import { toast } from './toast.jsx';

const MONTHS = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.'];
const DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const QUICK = [['day', "Aujourd'hui"], ['week', 'Cette semaine'], ['month', 'Ce mois'], [null, 'Tout']];
const BUILT_IN = [
  { id: 'erreurs', name: 'Mes erreurs', title: 'Trades perdants avec règles non respectées', f: { result: ['Perdant'], rules: ['no'] } },
  { id: 'todo', name: 'À compléter', title: 'Trades terminés sans pips ou sans solde réel', f: { todo: true } },
];
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignoré */ } };
const pips = (n) => formatNumber(n, { digits: 1, sign: true });
const iso = (y, m, d = 1) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

export default function JournalFilters({ all, f, setF, settings }) {
  const today = todayISO();
  const [open, setOpen] = useState(() => read('easyjournal.jopen') === '1'); // mini par défaut : une seule ligne
  const [cal, setCal] = useState(() => read('easyjournal.jcal') !== '0');
  const [more, setMore] = useState(false);
  const [naming, setNaming] = useState(null); // null = fermé, sinon le nom en cours de saisie
  const [view, setView] = useState(() => { // mois affiché : celui du filtre, sinon celui du dernier trade
    const a = f.date?.anchor ?? f.date?.from ?? (all.reduce((x, t) => (t.date > x ? t.date : x), '') || today);
    return { y: Number(a.slice(0, 4)), m: Number(a.slice(5, 7)) };
  });
  const toggle = () => { // le focus suit le bouton, qui change de place
    write('easyjournal.jopen', open ? '0' : '1'); setOpen(!open);
    requestAnimationFrame(() => document.querySelector('[data-jtoggle]')?.focus({ preventScroll: true }));
  };
  const setDate = (date) => setF({ ...f, date });
  const isOn = (kind, anchor) => f.date?.kind === kind && periodRange(kind, f.date.anchor).from === periodRange(kind, anchor).from;
  /** Choisit une période, ou l'enlève si elle est déjà choisie. */
  const pick = (kind, anchor) => { setView({ y: Number(anchor.slice(0, 4)), m: Number(anchor.slice(5, 7)) }); setDate(isOn(kind, anchor) ? null : { kind, anchor }); };

  const chips = activeChips(f);
  const extra = chips.filter((c) => c.key !== 'date' && c.key !== 'q' && !c.key.startsWith('pair:')).length;
  const saved = settings.savedFilters.map((s) => ({ ...s, f: normalizeFilter(s.f) }));
  const canSave = !sameCriteria(f, EMPTY_FILTER) && ![...BUILT_IN, ...saved].some((s) => sameCriteria(f, s.f));
  const applySaved = (s) => setF({ ...(sameCriteria(f, s.f) ? EMPTY_FILTER : normalizeFilter(s.f)), date: f.date });
  const save = (e) => {
    e.preventDefault();
    const name = naming.trim().slice(0, 40);
    if (!name) return;
    saveSettings({ savedFilters: [...settings.savedFilters, { id: newId(), name, f: withoutDate(f) }] });
    setNaming(null); toast(`Filtre « ${name} » enregistré.`);
  };
  const remove = (s) => { saveSettings({ savedFilters: settings.savedFilters.filter((x) => x.id !== s.id) }); toast(`Filtre « ${s.name} » supprimé. Tes trades ne changent pas.`); };

  return (
    <section className="jf" aria-label="Filtres du journal">
      {open && <div className="jfall" id="jf-all">
      <div className="jfbar">
        <button type="button" className="btn fold" aria-expanded={cal} aria-controls="jf-cal" onClick={() => { write('easyjournal.jcal', cal ? '0' : '1'); setCal(!cal); }}><i aria-hidden="true">▾</i>Calendrier</button>
        <button type="button" className="btn fold" aria-expanded={more} aria-controls="jf-more" onClick={() => setMore(!more)}><i aria-hidden="true">▾</i>Plus de filtres{extra ? <b className="cnt">{extra}</b> : null}</button>
        <input type="search" placeholder="Rechercher (notes, paire, tag…)" aria-label="Rechercher" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <div className="seg sm" role="group" aria-label="Période rapide">{QUICK.map(([k, l]) => { const on = k ? isOn(k, today) : !f.date; return <button key={l} type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={() => (k ? pick(k, today) : setDate(null))}>{l}</button>; })}</div>
      </div>

      {cal && <Calendar {...{ all, f, setF, view, setView, pick, isOn, today }} />}
      {more && <More {...{ all, f, setF }} />}

      <div className="jfsaved" role="group" aria-label="Filtres enregistrés">
        <span className="muted">Mes filtres</span>
        {[...BUILT_IN, ...saved].map((s) => { const on = sameCriteria(f, s.f); const mine = !BUILT_IN.includes(s); return (
          <span key={s.id} className="svd"><button type="button" className={`fchip${on ? ' on' : ''}`} aria-pressed={on} title={s.title} onClick={() => applySaved(s)}>{s.name}</button>
            {mine && on && <button type="button" className="fdel" onClick={() => remove(s)}>Supprimer</button>}</span>); })}
        {canSave && naming === null && <button type="button" className="fchip add" onClick={() => setNaming('')}>+ Enregistrer ce filtre</button>}
        {canSave && naming !== null && <form className="fname" onSubmit={save}><input autoFocus maxLength={40} placeholder="Nom du filtre" aria-label="Nom du filtre" value={naming} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setNaming(null)} /><button className="btn primary" disabled={!naming.trim()}>Enregistrer</button><button type="button" className="btn" onClick={() => setNaming(null)}>Annuler</button></form>}
      </div>
      </div>}
      <div className="jfactive" role="group" aria-label="Filtres actifs">
        {!open && <button type="button" className="btn fold" data-jtoggle aria-expanded="false" onClick={toggle}><i aria-hidden="true">▾</i>Filtrer{chips.length ? <b className="cnt">{chips.length}</b> : null}</button>}
        {chips.map((c) => <button key={c.key} type="button" className="fchip act" aria-label={`Retirer le filtre ${c.label}`} onClick={() => setF(c.next)}>{c.label}<span aria-hidden="true">×</span></button>)}
        {chips.length > 0 && <button type="button" className="flink" onClick={() => setF(EMPTY_FILTER)}>Tout effacer</button>}
        {open && <button type="button" className="jfup" data-jtoggle aria-expanded="true" aria-controls="jf-all" aria-label="Replier les filtres" title="Replier les filtres" onClick={toggle}><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 12l6-6 6 6M6 19l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg></button>}
      </div>
    </section>
  );
}

function Calendar({ all, f, setF, view, setView, pick, isOn, today }) {
  const pool = applyFilter(all, f, 'date'); // le calendrier suit les autres filtres
  const years = yearList(all, Number(today.slice(0, 4)));
  const counts = new Map(); const months = Array.from({ length: 12 }, () => []);
  for (const t of pool) { const y = Number(t.date.slice(0, 4)); counts.set(y, (counts.get(y) ?? 0) + 1); if (y === view.y) months[Number(t.date.slice(5, 7)) - 1]?.push(t); }
  const grid = monthGrid(pool, view.y, view.m);
  const pairPool = applyFilter(all, f, 'pair');
  return (
    <div className="jcal" id="jf-cal">
      <YearWheel years={years} year={view.y} selected={f.date?.kind === 'year' ? view.y : null} counts={counts}
        onScrollTo={(y) => { setView({ y, m: view.m }); setF({ ...f, date: { kind: 'year', anchor: iso(y, 1) } }); }} onClick={(y) => pick('year', iso(y, y === view.y ? view.m : 1))} />
      <div className="jmonths" role="group" aria-label={`Mois de ${view.y}`}>
        {months.map((list, i) => { const s = totalOf(list); const on = isOn('month', iso(view.y, i + 1)); return (
          <button key={i} type="button" className={`cell ${s.tone}${on ? ' on' : ''}${view.m === i + 1 ? ' seen' : ''}`} aria-pressed={on} onClick={() => pick('month', iso(view.y, i + 1))}>
            <span>{MONTHS[i]}</span><b>{s.pips !== null ? pips(s.pips) : s.count ? `${s.count} tr.` : '·'}</b></button>); })}
      </div>
      <div className="jdays" style={{ '--c': grid.cols }} role="group" aria-label={periodLabel('month', iso(view.y, view.m))}>
        <h2>{periodLabel('month', iso(view.y, view.m))} <small>pips par jour</small></h2>
        <div className="dgrid">
          <span />{DAYS.slice(0, grid.cols).map((d) => <span key={d} className="dh">{d}</span>)}
          {grid.weeks.map((w) => [
            <button key={`w${w.anchor}`} type="button" className={`cell wk${isOn('week', w.anchor) ? ' on' : ''}`} aria-pressed={isOn('week', w.anchor)} aria-label={dateLabel({ kind: 'week', anchor: w.anchor })} disabled={!w.count && !isOn('week', w.anchor)} onClick={() => pick('week', w.anchor)}>Sem.</button>,
            ...w.days.map((d, i) => d ? <button key={d.iso} type="button" className={`cell ${d.tone}${isOn('day', d.iso) ? ' on' : ''}${d.iso === today ? ' today' : ''}`} aria-pressed={isOn('day', d.iso)} aria-label={`${periodLabel('day', d.iso)} : ${d.count} trade(s)${d.pips !== null ? `, ${pips(d.pips)} pips` : ''}`} disabled={!d.count && !isOn('day', d.iso)} onClick={() => pick('day', d.iso)}><span>{d.d}</span>{d.count > 0 && <b>{d.pips !== null ? pips(d.pips) : `${d.count} tr.`}</b>}</button> : <span key={`${w.anchor}-${i}`} />),
          ])}
        </div>
      </div>
      <div className="jpairs" role="group" aria-label="Paires">
        {facets(all, f, 'pair').map((o) => { const s = totalOf(pairPool.filter((t) => t.pair === o.value)); return (
          <button key={o.value} type="button" className={`cell pr${o.on ? ' on' : ''}`} aria-pressed={o.on} onClick={() => setF(toggleValue(f, 'pair', o.value))}>
            <strong>{o.label}</strong><b className={s.tone}>{s.pips !== null ? `${pips(s.pips)} pips` : '—'}</b><small>{o.count} trade{o.count > 1 ? 's' : ''}</small></button>); })}
      </div>
    </div>
  );
}

function More({ all, f, setF }) {
  const custom = f.date?.kind === 'custom' ? f.date : { from: '', to: '' };
  const setCustom = (p) => { const d = { kind: 'custom', from: custom.from, to: custom.to, ...p }; setF({ ...f, date: d.from || d.to ? d : null }); };
  const num = (k, label) => <label className="f">{label}<input inputMode="decimal" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} placeholder="—" /></label>;
  return (
    <div className="jmore" id="jf-more">
      {LISTS.map((k) => { const opts = facets(all, f, k); return opts.length > 0 && (
        <fieldset key={k}><legend>{LIST_NAMES[k]}</legend><div>{opts.map((o) => <button key={o.value} type="button" className={`fchip${o.on ? ' on' : ''}`} aria-pressed={o.on} onClick={() => setF(toggleValue(f, k, o.value))}>{o.label}<small>{o.count}</small></button>)}</div></fieldset>); })}
      <fieldset><legend>Capture d'écran</legend><div>{[['yes', 'Avec'], ['no', 'Sans']].map(([v, l]) => <button key={v} type="button" className={`fchip${f.shot === v ? ' on' : ''}`} aria-pressed={f.shot === v} onClick={() => setF({ ...f, shot: f.shot === v ? '' : v })}>{l}</button>)}</div></fieldset>
      <fieldset><legend>Pips et RR</legend><div className="nums">{num('pipsMin', 'Pips min')}{num('pipsMax', 'Pips max')}{num('rrMin', 'RR min (1:x)')}</div></fieldset>
      <fieldset><legend>Dates libres</legend><div className="nums"><label className="f">Du<input type="date" value={custom.from} onChange={(e) => setCustom({ from: e.target.value })} /></label><label className="f">Au<input type="date" value={custom.to} onChange={(e) => setCustom({ to: e.target.value })} /></label></div></fieldset>
    </div>
  );
}
