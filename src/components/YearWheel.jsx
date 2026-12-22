import { useEffect, useRef } from 'react';

const ROW = 44;

/** Roue des années : molette, doigt ou flèches du clavier pour changer d'année ; clic pour la choisir. */
export default function YearWheel({ years, year, selected, counts, onScrollTo, onClick }) {
  const ref = useRef(null);
  const live = useRef({}); live.current = { years, year, onScrollTo };
  const index = years.indexOf(year);

  useEffect(() => { ref.current?.scrollTo({ top: index * ROW }); }, [index, years.length]);

  useEffect(() => {
    const el = ref.current; let last = 0; let timer = 0;
    const go = (i) => { const { years: ys, year: y, onScrollTo: f } = live.current; const n = ys[Math.max(0, Math.min(ys.length - 1, i))]; if (n !== y) f(n); };
    // Molette : une année par cran, sans faire défiler la page.
    const wheel = (e) => { e.preventDefault(); if (e.timeStamp - last < 140 || Math.abs(e.deltaY) < 4) return; last = e.timeStamp; go(live.current.years.indexOf(live.current.year) + Math.sign(e.deltaY)); };
    // Doigt : on attend l'arrêt du défilement, puis on prend l'année au centre.
    const scroll = () => { clearTimeout(timer); timer = setTimeout(() => go(Math.round(el.scrollTop / ROW)), 130); };
    const key = (e) => { const d = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (d) { e.preventDefault(); go(live.current.years.indexOf(live.current.year) + d); } };
    el.addEventListener('wheel', wheel, { passive: false }); el.addEventListener('scroll', scroll); el.addEventListener('keydown', key);
    return () => { clearTimeout(timer); el.removeEventListener('wheel', wheel); el.removeEventListener('scroll', scroll); el.removeEventListener('keydown', key); };
  }, []);

  return (
    <div className="ywheel" role="group" aria-label="Année : fais défiler pour changer">
      <div className="ywscroll" ref={ref}>
        {years.map((y) => (
          <button key={y} type="button" tabIndex={y === year ? 0 : -1} className={y === year ? 'cur' : ''} aria-pressed={selected === y} aria-label={`${y}, ${counts.get(y) ?? 0} trade(s)`} onClick={() => onClick(y)}>
            {y}<small>{counts.get(y) ? counts.get(y) : '·'}</small>
          </button>))}
      </div>
    </div>
  );
}
