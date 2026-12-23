import test from 'node:test';
import assert from 'node:assert/strict';
import { planMerge, runSync } from '../src/core/sync/engine.js';
import { shotKey } from '../src/core/sync/shots.js';
import { SupabaseClient, SyncError } from '../src/core/sync/client.js';

/* --- faux serveur : même interface que SupabaseClient, en mémoire --- */
function fakeServer() {
  const tables = { trades: new Map(), ideas: new Map() }; let settings = null;
  return {
    tables,
    pull: async (t, since) => [...tables[t].values()].filter((r) => r.updated_at >= since),
    pullSettings: async () => settings,
    user: { id: 'u1' }, shots: new Map(), failShots: false,
    uploadShot: async function (id, bytes, mime) { if (this.failShots) throw new SyncError('http', 'stockage KO'); this.shots.set(id, { bytes, mime }); },
    downloadShot: async function (id) { if (this.failShots) throw new SyncError('http', 'stockage KO'); return this.shots.get(id) ?? null; },
    deleteShot: async function (id) { this.shots.delete(id); },
    upsert: async (t, rows, onConflict) => {
      // Mêmes refus que le vrai serveur (PostgREST / Postgres) pour un envoi groupé.
      if (new Set(rows.map((r) => Object.keys(r).sort().join())).size > 1) throw new SyncError('http', 'All object keys must match');
      if (t !== 'user_settings' && new Set(rows.map((r) => r.id)).size < rows.length) throw new SyncError('http', 'ON CONFLICT DO UPDATE command cannot affect row a second time');
      if (rows.some((r) => !Number.isInteger(r.updated_at))) throw new SyncError('http', 'invalid input syntax for type bigint');
      for (const r of rows) { if (t === 'user_settings') settings = { data: r.data, updated_at: r.updated_at }; else tables[t].set(r.id, { ...r }); } },
  };
}
/* --- faux appareil : même interface que syncAdapter() --- */
function fakeDevice() {
  const d = { trades: [], ideas: [], set: { data: {}, at: 0 }, tomb: { trades: {}, ideas: {} }, meta: {} };
  d.adapter = {
    trades: () => d.trades, ideas: () => d.ideas, settings: () => d.set, tombstones: async () => d.tomb,
    setShot: async (id, url) => { const i = d.trades.findIndex((x) => x.id === id); d.trades[i] = { ...d.trades[i], screenshot: url }; },
    getMeta: async (k) => d.meta[k] ?? null, setMeta: async (k, v) => { d.meta[k] = v; },
    async applyRemote({ trades, ideas, settings }) {
      for (const t of trades.upsert) { const i = d.trades.findIndex((x) => x.id === t.id); i >= 0 ? (d.trades[i] = t) : d.trades.push(t); }
      d.trades = d.trades.filter((t) => !trades.remove.includes(t.id));
      for (const t of trades.upsert) { const rk = t.shotKey; const i = d.trades.findIndex((x) => x.id === t.id); delete d.trades[i].shotKey; const mine = d.shotsBefore?.[t.id]; if (mine && (rk === undefined || rk === shotKey(mine))) d.trades[i].screenshot = mine; }
      for (const t of ideas.upsert) { const i = d.ideas.findIndex((x) => x.id === t.id); i >= 0 ? (d.ideas[i] = t) : d.ideas.push(t); }
      d.ideas = d.ideas.filter((t) => !ideas.remove.includes(t.id));
      if (settings) d.set = settings;
    },
  };
  d.edit = (id, patch, at) => { const i = d.trades.findIndex((t) => t.id === id); const t = { ...(i >= 0 ? d.trades[i] : { id }), ...patch, updatedAt: at }; i >= 0 ? (d.trades[i] = t) : d.trades.push(t); };
  d.remove = (id, at) => { d.trades = d.trades.filter((t) => t.id !== id); d.tomb.trades[id] = at; };
  return d;
}
let clock = 1000;
const sync = (server, dev) => runSync({ client: server, adapter: dev.adapter, now: () => (clock += 100) });

test('synchro : un appareil envoie, un autre reçoit', async () => {
  const srv = fakeServer(), a = fakeDevice(), b = fakeDevice();
  a.edit('t1', { pair: 'EURUSD' }, 1100); a.edit('t2', { pair: 'GBPUSD' }, 1150);
  const r = await sync(srv, a); assert.equal(r.pushed, 2);
  await sync(srv, b);
  assert.deepEqual(b.trades.map((t) => t.id).sort(), ['t1', 't2']);
});

test('synchro : la modification la plus récente gagne, dans les deux sens', async () => {
  const srv = fakeServer(), a = fakeDevice(), b = fakeDevice();
  a.edit('t1', { pair: 'EURUSD', notes: 'v1' }, 1100); await sync(srv, a); await sync(srv, b);
  b.edit('t1', { notes: 'v2 depuis B' }, clock + 10); await sync(srv, b);
  await sync(srv, a);
  assert.equal(a.trades[0].notes, 'v2 depuis B');
  a.edit('t1', { notes: 'v3 depuis A' }, clock + 500); await sync(srv, a); await sync(srv, b);
  assert.equal(b.trades[0].notes, 'v3 depuis A');
});

test('synchro : une modification locale plus récente que le cloud n\'est pas écrasée', async () => {
  const srv = fakeServer(), a = fakeDevice(), b = fakeDevice();
  a.edit('t1', { notes: 'cloud' }, 1100); await sync(srv, a);
  b.edit('t1', { notes: 'hors ligne, plus récent' }, 9_000_000); // éditée hors ligne, horloge plus récente
  await sync(srv, b);
  assert.equal(b.trades[0].notes, 'hors ligne, plus récent');
  assert.equal(srv.tables.trades.get('t1').data.notes, 'hors ligne, plus récent');
});

test('synchro : une suppression se propage, et rien ne ressuscite', async () => {
  const srv = fakeServer(), a = fakeDevice(), b = fakeDevice();
  a.edit('t1', { pair: 'EURUSD' }, 1100); a.edit('t2', { pair: 'USDJPY' }, 1100); await sync(srv, a); await sync(srv, b);
  a.remove('t1', clock + 50); await sync(srv, a);
  assert.equal(srv.tables.trades.get('t1').deleted, true);
  await sync(srv, b);
  assert.deepEqual(b.trades.map((t) => t.id), ['t2']);
  await sync(srv, a); assert.deepEqual(a.trades.map((t) => t.id), ['t2']); // pas de résurrection
});

test('synchro : les données de démonstration ne partent jamais dans le cloud', async () => {
  const srv = fakeServer(), a = fakeDevice();
  a.edit('demo-reel-1', { pair: 'EURUSD' }, 1100); a.edit('vrai', { pair: 'GBPUSD' }, 1100); a.tomb.trades['demo-x'] = 1200;
  await sync(srv, a);
  assert.deepEqual([...srv.tables.trades.keys()], ['vrai']);
});

test('planMerge : réglages les plus récents appliqués, idées fusionnées', () => {
  const plan = planMerge({ local: { trades: [], ideas: [{ id: 'i1', createdAt: 5 }], settings: { data: {}, at: 10 } }, tombstones: { trades: {}, ideas: {} },
    remote: { trades: [], ideas: [{ id: 'i1', data: { title: 'x' }, updated_at: 20, deleted: false }], settings: { data: { mode: 'backtest' }, updated_at: 50 } } });
  assert.equal(plan.apply.ideas.upsert.length, 1);
  assert.equal(plan.apply.settings.data.mode, 'backtest');
});

/* --- client : authentification et accès aux données --- */
const memStore = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const resp = (status, body) => ({ status, ok: status < 400, json: async () => body });

test('client : connexion, en-têtes, rafraîchissement du jeton sur 401', async () => {
  const calls = []; let n401 = 0;
  const fetchImpl = async (url, o) => {
    calls.push({ url, o });
    if (url.includes('grant_type=password')) return resp(200, { access_token: 'A1', refresh_token: 'R1', expires_in: 3600, user: { id: 'u1', email: 'a@b.c' } });
    if (url.includes('grant_type=refresh_token')) return resp(200, { access_token: 'A2', refresh_token: 'R2', expires_in: 3600, user: { id: 'u1', email: 'a@b.c' } });
    if (url.includes('/rest/v1/trades') && o.headers.Authorization === 'Bearer A1' && n401++ === 0) return resp(401, { message: 'JWT expired' });
    return resp(200, [{ id: 't1' }]);
  };
  const c = new SupabaseClient({ url: 'https://x.supabase.co/', key: 'PUB', storage: memStore(), fetchImpl });
  await c.signIn('a@b.c', 'secret1');
  assert.equal(c.signedIn, true);
  const rows = await c.rest('trades?select=id');
  assert.deepEqual(rows, [{ id: 't1' }]);
  const rest = calls.filter((x) => x.url.includes('/rest/v1/'));
  assert.equal(rest[0].o.headers.apikey, 'PUB'); assert.equal(rest[0].o.headers.Authorization, 'Bearer A1');
  assert.equal(rest[1].o.headers.Authorization, 'Bearer A2'); // rejoué avec le nouveau jeton
});

test('client : messages d\'erreur lisibles en français', async () => {
  const bad = (status, body) => new SupabaseClient({ url: 'https://x.co', key: 'k', storage: memStore(), fetchImpl: async () => resp(status, body) });
  await assert.rejects(bad(400, { error_description: 'Invalid login credentials' }).signIn('a', 'b'), /incorrect/);
  await assert.rejects(bad(422, { msg: 'User already registered' }).signUp('a', 'b'), /existe déjà/);
  const c = new SupabaseClient({ url: 'https://x.co', key: 'k', storage: memStore(), fetchImpl: async (u) => (u.includes('/auth/') ? resp(200, { access_token: 'a', refresh_token: 'r', expires_in: 3600, user: { id: 'u' } }) : resp(404, { message: 'relation "public.trades" does not exist' })) });
  await c.signIn('a', 'b');
  await assert.rejects(c.rest('trades'), (e) => e instanceof SyncError && e.code === 'schema');
  const net = new SupabaseClient({ url: 'https://x.co', key: 'k', storage: memStore(), fetchImpl: async () => { throw new TypeError('x'); } });
  await assert.rejects(net.signIn('a', 'b'), (e) => e.code === 'network');
});

test('client : inscription avec confirmation par e-mail', async () => {
  const c = new SupabaseClient({ url: 'https://x.co', key: 'k', storage: memStore(), fetchImpl: async () => resp(200, { id: 'u', email: 'a@b.c' }) });
  assert.deepEqual(await c.signUp('a@b.c', 'secret1'), { needsConfirmation: true });
  assert.equal(c.signedIn, false);
});

const IMG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ=='; const IMG2 = 'data:image/jpeg;base64,/9j/AAAA';
const remember = (d) => { d.shotsBefore = Object.fromEntries(d.trades.filter((t) => t.screenshot).map((t) => [t.id, t.screenshot])); };

test('captures : envoyées par A, reçues par B (même image)', async () => {
  const srv = fakeServer(), a = fakeDevice(), b = fakeDevice();
  a.edit('t1', { pair: 'EURUSD', screenshot: IMG }, 1100);
  await sync(srv, a); assert.equal(srv.shots.size, 1);
  assert.ok(srv.tables.trades.get('t1').data.shotKey);
  assert.equal('screenshot' in srv.tables.trades.get('t1').data, false);
  const r = await sync(srv, b);
  assert.equal(b.trades[0].screenshot, IMG); assert.equal(r.shotsError, '');
});

test('captures : retirer l\'image sur A la retire aussi sur B', async () => {
  const srv = fakeServer(), a = fakeDevice(), b = fakeDevice();
  a.edit('t1', { pair: 'EURUSD', screenshot: IMG }, 1100); await sync(srv, a); await sync(srv, b);
  a.edit('t1', { screenshot: '' }, clock + 10); await sync(srv, a);
  assert.equal(srv.shots.size, 0);
  remember(b); await sync(srv, b);
  assert.equal(b.trades[0].screenshot ?? '', '');
});

test('captures : image remplacée sur A, B la récupère', async () => {
  const srv = fakeServer(), a = fakeDevice(), b = fakeDevice();
  a.edit('t1', { pair: 'EURUSD', screenshot: IMG }, 1100); await sync(srv, a); await sync(srv, b);
  a.edit('t1', { screenshot: IMG2 }, clock + 10); await sync(srv, a);
  remember(b); await sync(srv, b);
  assert.equal(b.trades[0].screenshot, IMG2);
});

test('captures : panne du stockage = les données passent quand même, erreur signalée, repris ensuite', async () => {
  const srv = fakeServer(), a = fakeDevice();
  a.edit('t1', { pair: 'EURUSD', screenshot: IMG }, 1100);
  srv.failShots = true; const r = await sync(srv, a);
  assert.match(r.shotsError, /stockage KO/); assert.equal(srv.tables.trades.size, 1);
  srv.failShots = false; const r2 = await sync(srv, a);
  assert.equal(r2.shotsError, ''); assert.equal(srv.shots.size, 1);
  assert.ok(srv.tables.trades.get('t1').data.shotKey);
});

test('captures : une modification faite sur B avant le téléchargement n\'efface pas la capture du cloud', async () => {
  const srv = fakeServer(), a = fakeDevice(), b = fakeDevice();
  a.edit('t1', { pair: 'EURUSD', screenshot: IMG }, 1100); await sync(srv, a);
  srv.failShots = true; await sync(srv, b); // B reçoit le trade mais pas l'image
  b.edit('t1', { notes: 'modifié sur B' }, clock + 10); await sync(srv, b);
  assert.ok(srv.tables.trades.get('t1').data.shotKey);
  srv.failShots = false; await sync(srv, b);
  assert.equal(b.trades[0].screenshot, IMG);
});

test('captures : trade supprimé = capture supprimée du stockage', async () => {
  const srv = fakeServer(), a = fakeDevice();
  a.edit('t1', { pair: 'EURUSD', screenshot: IMG }, 1100); await sync(srv, a);
  a.remove('t1', clock + 10); await sync(srv, a);
  assert.equal(srv.shots.size, 0);
});

test('client : requêtes Storage (envoi, lecture, suppression) bien formées', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => { calls.push({ url, ...opts }); return { ok: true, status: 200, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer, json: async () => ({}) }; };
  const store = new Map(); const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const c = new SupabaseClient({ url: 'https://x.supabase.co', key: 'pub', storage, fetchImpl, now: () => 1e12 });
  c._save({ access_token: 'tok', refresh_token: 'r', expires_at: 2e9, user: { id: 'U1', email: 'a@b.c' } });
  await c.uploadShot('t 1', new Uint8Array([9]), 'image/jpeg');
  assert.equal(calls[0].url, 'https://x.supabase.co/storage/v1/object/screenshots/U1/t%201.jpg');
  assert.equal(calls[0].method, 'POST'); assert.equal(calls[0].headers['x-upsert'], 'true'); assert.equal(calls[0].headers.Authorization, 'Bearer tok');
  const got = await c.downloadShot('t 1');
  assert.equal(calls[1].url, 'https://x.supabase.co/storage/v1/object/authenticated/screenshots/U1/t%201.jpg');
  assert.deepEqual([...got.bytes], [1, 2, 3]);
  await c.deleteShot('t 1'); assert.equal(calls[2].method, 'DELETE');
});

test('client : bucket absent = message clair, image absente = null', async () => {
  let status = 400, body = { message: 'Bucket not found' };
  const fetchImpl = async () => ({ ok: false, status, headers: { get: () => '' }, json: async () => body });
  const store = new Map(); const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const c = new SupabaseClient({ url: 'https://x.supabase.co', key: 'pub', storage, fetchImpl, now: () => 1e12 });
  c._save({ access_token: 'tok', refresh_token: 'r', expires_at: 2e9, user: { id: 'U1' } });
  await assert.rejects(() => c.downloadShot('a'), (e) => e.code === 'schema' && /screenshots/.test(e.message));
  status = 404; body = { message: 'Object not found' };
  assert.equal(await c.downloadShot('a'), null);
});

import { parseRecoveryHash } from '../src/core/sync/client.js';
test('mot de passe oublié : lecture du lien reçu par e-mail', () => {
  assert.deepEqual(parseRecoveryHash('#access_token=AT&refresh_token=RT&expires_in=3600&token_type=bearer&type=recovery'), { access_token: 'AT', refresh_token: 'RT', expires_in: 3600 });
  assert.equal(parseRecoveryHash('#/'), null);
  assert.equal(parseRecoveryHash('#access_token=AT&type=signup'), null);
  assert.match(parseRecoveryHash('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired').error, /expiré/);
});
test('mot de passe oublié : requêtes Supabase (envoi du lien, nouveau mot de passe)', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => { calls.push({ url, ...opts }); return { ok: true, status: 200, json: async () => ({ id: 'U9', email: 'a@b.c' }) }; };
  const store = new Map(); const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const c = new SupabaseClient({ url: 'https://x.supabase.co', key: 'pub', storage, fetchImpl, now: () => 1e12 });
  await c.recover('a@b.c', 'https://site.test/easyjournal/');
  assert.equal(calls[0].url, 'https://x.supabase.co/auth/v1/recover?redirect_to=https%3A%2F%2Fsite.test%2Feasyjournal%2F');
  assert.deepEqual(JSON.parse(calls[0].body), { email: 'a@b.c' });
  assert.equal(c.signedIn, false);
  const u = await c.finishRecovery({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600 }, 'nouveau1');
  assert.equal(calls[1].method, 'PUT'); assert.equal(calls[1].headers.Authorization, 'Bearer AT');
  assert.deepEqual(JSON.parse(calls[1].body), { password: 'nouveau1' });
  assert.equal(u.email, 'a@b.c'); assert.equal(c.signedIn, true);
});

import { init, syncAdapter, state as appState } from '../src/core/store/state.js';
import { MemoryBackend } from '../src/core/store/db.js';
test('synchro : des trades de backtest reçus ouvrent l\'interface Backtesting (sinon invisibles)', async () => {
  await init(new MemoryBackend());
  assert.equal(appState.settings.backtest, false);
  const noop = { trades: { upsert: [], remove: [] }, ideas: { upsert: [], remove: [] }, settings: null };
  await syncAdapter().applyRemote({ ...noop, trades: { upsert: [{ id: 'bt1', pair: 'EURUSD', mode: 'backtest', date: '2026-11-10', result: 'gagnant', updatedAt: 5 }], remove: [] } });
  assert.equal(appState.trades.some((t) => t.id === 'bt1' && t.mode === 'backtest'), true);
  assert.equal(appState.settings.backtest, true);
});

import { mergeSettingSets } from '../src/core/store/settings.js';
test('réglages : le dépôt saisi sur un appareil n\'est pas écrasé par les réglages par défaut d\'un autre', () => {
  const cloud = { data: { initialCapital: { reel: 50, backtest: 200 }, theme: 'auto' }, at: 100, keyAt: { 'initialCapital.reel': 100, 'initialCapital.backtest': 100 } };
  // téléphone neuf : aucun dépôt, mais il vient de changer le thème (date plus récente)
  const phone = { data: { initialCapital: { reel: 0, backtest: 0 }, theme: 'dark' }, at: 500, keyAt: { theme: 500 } };
  const m = mergeSettingSets(phone, cloud);
  assert.deepEqual(m.data.initialCapital, { reel: 50, backtest: 200 });
  assert.equal(m.data.theme, 'dark');
  // même résultat dans l'autre sens
  const m2 = mergeSettingSets(cloud, phone);
  assert.deepEqual(m2.data.initialCapital, { reel: 50, backtest: 200 }); assert.equal(m2.data.theme, 'dark');
});
test('réglages : deux appareils modifient chacun un dépôt différent, les deux sont gardés', () => {
  const a = { data: { initialCapital: { reel: 80, backtest: 0 } }, at: 300, keyAt: { 'initialCapital.reel': 300 } };
  const b = { data: { initialCapital: { reel: 0, backtest: 150 } }, at: 400, keyAt: { 'initialCapital.backtest': 400 } };
  assert.deepEqual(mergeSettingSets(a, b).data.initialCapital, { reel: 80, backtest: 150 });
});
test('réglages : la modification la plus récente d\'une même clé gagne', () => {
  const a = { data: { initialCapital: { reel: 80 } }, at: 300, keyAt: { 'initialCapital.reel': 300 } };
  const b = { data: { initialCapital: { reel: 120 } }, at: 400, keyAt: { 'initialCapital.reel': 400 } };
  assert.equal(mergeSettingSets(a, b).data.initialCapital.reel, 120);
  assert.equal(mergeSettingSets(b, a).data.initialCapital.reel, 120);
});
test('synchro de bout en bout : un téléphone neuf récupère les dépôts du PC', async () => {
  const server = fakeServer(); const pc = fakeDevice(); const phone = fakeDevice();
  pc.set = { data: { initialCapital: { reel: 50, backtest: 200 } }, at: 900, keyAt: { 'initialCapital.reel': 900, 'initialCapital.backtest': 900 } };
  await sync(server, pc);
  phone.set = { data: { theme: 'dark' }, at: 5000, keyAt: { theme: 5000 } }; // réglage local plus récent
  await sync(server, phone);
  assert.deepEqual(phone.set.data.initialCapital, { reel: 50, backtest: 200 });
  await sync(server, pc);
  assert.equal(pc.set.data.theme, 'dark'); assert.deepEqual(pc.set.data.initialCapital, { reel: 50, backtest: 200 });
});

/* --- vérification complète : rien ne doit rester bloqué sur un seul appareil --- */
const DAY = 86400000;
const syncAt = (server, dev, t, full) => runSync({ client: server, adapter: dev.adapter, now: () => t, full });
test('synchro complète : des trades envoyés longtemps après leur saisie arrivent quand même sur le téléphone', async () => {
  const srv = fakeServer(), pc = fakeDevice(), tel = fakeDevice();
  await syncAt(srv, tel, 10 * DAY, true);              // le téléphone est à jour au jour 10
  pc.edit('t1', { pair: 'USDJPY' }, 5 * DAY);          // saisi au jour 5 sur le PC, pas connecté
  await syncAt(srv, pc, 11 * DAY, true);               // envoyé seulement au jour 11
  await syncAt(srv, tel, 12 * DAY, false);
  assert.equal(tel.trades.length, 0, 'défaut d\'origine : la synchro rapide ne le voit pas');
  await syncAt(srv, tel, 12 * DAY, true);
  assert.deepEqual(tel.trades.map((t) => t.id), ['t1']);
});
test('synchro complète : renvoie ce qui manque dans le cloud, sans ressusciter un trade supprimé', async () => {
  const srv = fakeServer(), a = fakeDevice(), b = fakeDevice();
  a.edit('gone', { pair: 'GBPJPY' }, DAY); await syncAt(srv, a, 2 * DAY, true); await syncAt(srv, b, 2 * DAY, true);
  a.edit('old', { pair: 'CHFJPY' }, DAY);              // ancien trade jamais envoyé (date < dernier envoi)
  await syncAt(srv, a, 3 * DAY, false); assert.equal(srv.tables.trades.has('old'), false);
  b.remove('gone', 4 * DAY); await syncAt(srv, b, 4 * DAY, true);
  await syncAt(srv, a, 5 * DAY, true); await syncAt(srv, b, 6 * DAY, true);
  assert.deepEqual(a.trades.map((t) => t.id), ['old']); assert.deepEqual(b.trades.map((t) => t.id), ['old']);
});
test('changement de compte : tout est relu, et les trades de l\'autre compte ne sont pas envoyés', async () => {
  const s1 = fakeServer(), s2 = fakeServer(), d = fakeDevice(), other = fakeDevice(); s2.user = { id: 'u2' };
  d.edit('a1', { pair: 'USDJPY' }, DAY); await syncAt(s1, d, 10 * DAY, true);
  other.edit('b1', { pair: 'GBPAUD' }, DAY); await syncAt(s2, other, 2 * DAY, true);
  await syncAt(s2, d, 11 * DAY, false);
  assert.ok(d.trades.some((t) => t.id === 'b1')); assert.equal(s2.tables.trades.has('a1'), false);
});

test('envoi : trades et suppressions en même temps (ex. import Excel « remplacer »)', async () => {
  const srv = fakeServer(), pc = fakeDevice(), tel = fakeDevice();
  pc.edit('n1', { mode: 'backtest', date: '2026-12-01', pair: 'USDJPY' }, 2 * DAY); pc.tomb.trades.old1 = 2 * DAY;
  await syncAt(srv, pc, 3 * DAY, true); await syncAt(srv, tel, 4 * DAY, true);
  assert.deepEqual(tel.trades.map((t) => t.id), ['n1']);
});
test('envoi : un trade supprimé puis restauré reste vivant partout', async () => {
  const srv = fakeServer(), pc = fakeDevice(), tel = fakeDevice();
  pc.edit('r1', { pair: 'USDJPY' }, 3 * DAY); pc.tomb.trades.r1 = 2 * DAY;
  await syncAt(srv, pc, 4 * DAY, true); await syncAt(srv, tel, 5 * DAY, true);
  assert.equal(srv.tables.trades.get('r1').deleted, false); assert.equal(tel.trades.length, 1);
});
test('envoi : une date à virgule (ancien import) ne bloque pas tout', async () => {
  const srv = fakeServer(), pc = fakeDevice(), tel = fakeDevice();
  pc.edit('f1', { pair: 'CHFJPY' }, 2 * DAY + 0.5);
  await syncAt(srv, pc, 3 * DAY, true); await syncAt(srv, tel, 4 * DAY, true);
  assert.equal(tel.trades.length, 1);
});
