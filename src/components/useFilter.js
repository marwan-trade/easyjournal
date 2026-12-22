import { useState } from 'react';
import { EMPTY_FILTER, normalizeFilter } from '../core/domain/filter.js';

/** Filtre d'une page : gardé quand on change de page (jusqu'à la fermeture de l'onglet), à part pour Réel et Backtest. */
export function useFilter(page, mode) {
  const key = `easyjournal.${page}.${mode}`;
  const [f, set] = useState(() => { try { return normalizeFilter(JSON.parse(sessionStorage.getItem(key))); } catch { return EMPTY_FILTER; } });
  return [f, (next) => { try { sessionStorage.setItem(key, JSON.stringify(next)); } catch { /* ignoré */ } set(next); }];
}
