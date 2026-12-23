import { useEffect, useState, useCallback } from 'react';
import { useStore, init, saveSettings } from './store.js';
import Logo from './components/Logo.jsx';
import TradeForm from './components/TradeForm.jsx';
import { Toasts } from './components/toast.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Journal from './pages/Journal.jsx';
import Analysis from './pages/Analysis.jsx';
import Ideas from './pages/Ideas.jsx';
import Profile from './pages/Profile.jsx';
import Settings from './pages/Settings.jsx';
import TradeDetail from './components/TradeDetail.jsx';
import AuthPage from './components/AuthPage.jsx';
import DepositGate from './components/DepositGate.jsx';
import ProfileMenu from './components/ProfileMenu.jsx';
import { startAutoSync, syncNow, useSyncStatus, signOut } from './sync.js';
import { parseRecoveryHash } from './core/sync/client.js';
import { MODE_LABELS } from './core/domain/trade.js';
import { applyTheme } from './theme.js';
import { backupDue, downloadBackup } from './components/backup.js';

const ROUTES = [
  { path: '/', title: 'Tableau de bord', short: 'Accueil', icon: '▦', Page: Dashboard },
  { path: '/trades', title: 'Journal', icon: '☰', Page: Journal, wide: true },
  { path: '/analysis', title: 'Analyse', icon: '▥', Page: Analysis, wide: true },
  { path: '/ideas', title: 'Idées', icon: '✦', Page: Ideas },
  { path: '/settings', title: 'Paramètres', short: 'Réglages', icon: '⚙', Page: Settings },
  { path: '/profile', title: 'Profil', icon: '◉', Page: Profile, hidden: true },
];

const useHashRoute = () => {
  const get = () => location.hash.replace(/^#/, '') || '/';
  const [path, setPath] = useState(get);
  useEffect(() => { const f = () => { setPath(get()); window.scrollTo(0, 0); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return path;
};

export default function App() {
  const state = useStore();
  const sync = useSyncStatus();
  const path = useHashRoute();
  const [form, setForm] = useState(null); // { trade } ; trade = null → nouveau
  const [err, setErr] = useState(null);
  // Lien « mot de passe oublié » reçu par e-mail : on lit les jetons puis on les retire de l'adresse.
  const [recovery, setRecovery] = useState(() => {
    const r = parseRecoveryHash(window.location.hash);
    if (r) { try { window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/`); } catch { /* ignoré */ } }
    return r;
  });
  const [navOpen, setNavOpen] = useState(() => { try { return localStorage.getItem('easyjournal.nav') !== '0'; } catch { return true; } });
  const toggleNav = () => setNavOpen((o) => { try { localStorage.setItem('easyjournal.nav', o ? '0' : '1'); } catch { /* ignoré */ } return !o; });
  const [guest, setGuest] = useState(() => { try { return localStorage.getItem('easyjournal.guest') === '1'; } catch { return false; } });
  const [skipDeposit, setSkipDeposit] = useState(() => { try { return localStorage.getItem('easyjournal.skipDeposit') === '1'; } catch { return false; } });
  const leaveGuest = () => { try { localStorage.removeItem('easyjournal.guest'); } catch { /* ignoré */ } setGuest(false); };
  const logout = async () => { try { await signOut(); } catch (e) { console.error(e); } leaveGuest(); window.location.hash = '#/'; };
  const continueAsGuest = () => { try { localStorage.setItem('easyjournal.guest', '1'); } catch { /* ignoré */ } setGuest(true); };

  useEffect(() => { init().then(() => startAutoSync()).catch((e) => { console.error(e); setErr(e.message); }); }, []);
  // Connecté : le mode invité est oublié. Si la session expire, l'écran de connexion revient au lieu de vieilles données.
  useEffect(() => { if (sync.signedIn && guest) leaveGuest(); }, [sync.signedIn, guest]);
  const openNew = useCallback(() => setForm({ trade: null }), []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'n' && !e.ctrlKey && !e.metaKey && !e.altKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) && !document.querySelector('dialog[open]')) { e.preventDefault(); openNew(); } };
    addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey);
  }, [openNew]);

  useEffect(() => { if (state.ready) applyTheme(state.settings.theme); }, [state.ready, state.settings.theme]);

  const route = ROUTES.find((r) => r.path === path) ?? ROUTES[0];
  const { Page } = route;
  const snoozed = (() => { try { return Date.now() < Number(localStorage.getItem('easyjournal.backupSnooze') || 0); } catch { return false; } })();
  const [, bump] = useState(0);
  const showBackup = backupDue(state.settings, state.trades.length) && !snoozed && (state.settings.initialCapital[state.settings.mode] || 0) > 0; // un seul rappel à la fois
  const snooze = () => { try { localStorage.setItem('easyjournal.backupSnooze', String(Date.now() + 86400000)); } catch { /* ignoré */ } bump((n) => n + 1); };
  if (err) return <main style={{ padding: 24 }}><h1>Erreur de chargement</h1><p>{err}</p></main>;
  if (!state.ready) return null;
  if (sync.configured && (recovery || (!sync.signedIn && !guest))) return <><div className="bg" aria-hidden="true"><i /><i /><i /></div><AuthPage onGuest={continueAsGuest} recovery={recovery} onRecovered={() => setRecovery(null)} /><Toasts /></>;
  const mode = state.settings.mode;
  const needsDeposit = !((state.settings.initialCapital[mode] || 0) > 0) && !skipDeposit; // dépôt demandé, mais on peut passer
  if (needsDeposit) return <><div className="bg" aria-hidden="true"><i /><i /><i /></div><DepositGate settings={state.settings} onSkip={() => { try { localStorage.setItem('easyjournal.skipDeposit', '1'); } catch { /* ignoré */ } setSkipDeposit(true); }} onGuestLogout={sync.signedIn ? logout : null} /><Toasts /></>;

  return (
    <>
      <div className="bg" aria-hidden="true"><i /><i /><i /></div>
      <a className="skip" href="#main">Aller au contenu</a>
      <div className={`app${navOpen ? '' : ' navclosed'}`}>
        <aside>
          <a className="brand" href="#/" aria-label="EasyJournal : retour au tableau de bord" title="Tableau de bord"><Logo size={32} /><span className="lbl">Easy<b>Journal</b></span></a>
          <nav className="side" id="main-nav" aria-label="Navigation principale">{ROUTES.filter((r) => !r.hidden).map((r) => <a key={r.path} href={`#${r.path}`} className={r === route ? 'on' : ''} aria-current={r === route ? 'page' : undefined}><span aria-hidden="true">{r.icon}</span><span className="lbl">{r.title}</span></a>)}</nav>
          <div className="hint lbl">Raccourci : <kbd>n</kbd> = nouveau trade</div>
          <div className="sideuser"><ProfileMenu variant="side" name={state.settings.displayName} email={sync.email} signedIn={sync.signedIn} onSignOut={logout} onSignIn={leaveGuest} /></div>
        </aside>
        <main id="main" tabIndex={-1} className={route.wide ? 'wide' : undefined}>
          <div className="mobilebrand"><ProfileMenu variant="mobile" name={state.settings.displayName} email={sync.email} signedIn={sync.signedIn} onSignOut={logout} onSignIn={leaveGuest} /><a href="#/" className="mbrand" aria-label="EasyJournal : retour au tableau de bord"><Logo size={26} /><span>EasyJournal</span></a></div>
          {!((state.settings.initialCapital[mode] || 0) > 0) && <div className="remind" role="status"><span><b>Dépôt manquant.</b> Écris l'argent mis sur ton compte : sans lui, ton argent actuel et tes gains ne s'affichent pas.</span><button type="button" className="btn primary" onClick={() => { try { localStorage.removeItem('easyjournal.skipDeposit'); } catch { /* ignoré */ } setSkipDeposit(false); }}>Écrire mon dépôt</button></div>}
          {sync.signedIn && sync.status === 'error' && <div className="remind" role="alert"><span><b>Synchronisation en échec.</b> {sync.error} Tes trades restent enregistrés sur cet appareil.</span><button type="button" className="btn primary" onClick={() => syncNow()}>Réessayer</button></div>}
          {showBackup && <div className="remind" role="status"><span><b>Pense à sauvegarder.</b> Ta dernière sauvegarde date de plus d'une semaine (ou n'existe pas encore). Un fichier JSON garde tes trades et tes captures en lieu sûr.</span><span className="remact"><button type="button" className="btn primary" onClick={() => downloadBackup(state).then(() => bump((n) => n + 1))}>Sauvegarder maintenant</button><button type="button" className="btn" onClick={snooze}>Plus tard</button></span></div>}
          <header className="top">
            <div className="tl"><button type="button" className="navtoggle" onClick={toggleNav} aria-expanded={navOpen} aria-controls="main-nav" aria-label={navOpen ? 'Fermer le menu' : 'Ouvrir le menu'} title={navOpen ? 'Fermer le menu' : 'Ouvrir le menu'}>{navOpen ? '«' : '»'}</button><h1><small>{state.settings.backtest ? `Mode ${MODE_LABELS[mode]} · ` : ''}{state.settings.currency}</small>{route.title}</h1></div>
            <div className="actions">
              {state.settings.backtest && <div className="seg" role="group" aria-label="Mode">{['reel', 'backtest'].map((m) => <button key={m} className={mode === m ? 'on' : ''} aria-pressed={mode === m} onClick={() => saveSettings({ mode: m })}>{MODE_LABELS[m]}</button>)}</div>}
              <button className="btn primary" onClick={openNew}>+ Nouveau trade</button>
            </div>
          </header>
          <Page key={route.path + mode} state={state} onNew={openNew} onEdit={(trade) => setForm({ trade, view: true })} />
        </main>
      </div>
      <nav className="tabbar" aria-label="Navigation mobile">{ROUTES.filter((r) => !r.hidden).map((r) => <a key={r.path} href={`#${r.path}`} className={r === route ? 'on' : ''}><b aria-hidden="true">{r.icon}</b>{r.short ?? r.title}</a>)}</nav>
      {form && form.view && <TradeDetail key={`d${form.trade.id}`} trade={state.trades.find((x) => x.id === form.trade.id) ?? form.trade} settings={state.settings} onEdit={() => setForm({ trade: form.trade })} onClose={() => setForm(null)} />}
      {form && !form.view && <TradeForm key={form.trade?.id ?? 'new'} trade={form.trade ? (state.trades.find((x) => x.id === form.trade.id) ?? form.trade) : null} settings={state.settings} onClose={() => setForm(null)} />}
      <Toasts />
    </>
  );
}
