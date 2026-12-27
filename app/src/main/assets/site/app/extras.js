// Loopwise app only: features that need the Android app around the pages.
// sync-site.sh copies scripts/app-site/ to assets/site/app/ and loads this on every page.
//
// The website's shared code does most of the work through platform.js (recording,
// transcripts, read aloud, Claude, the calendar...). This file: automatic backup and
// restore, sync between devices, the numbers for the reminder, widgets and weekly
// summary, grades made on the card widget, "Share to Loopwise", and the page modules:
//   home.js   home page: backup and sync settings, weekly summary, interviews from the calendar
//   log.js    problem log: import from LeetCode
//   mock.js   mock interview: Do Not Disturb during rounds
// Shared helpers are on window.LWApp for those modules.
(() => {
  const app = window.LoopwiseApp;
  if (!app) return;
  const ROOT = new URL('../', document.currentScript.src).href;   // …/site/
  const page = location.href.slice(ROOT.length).split(/[?#]/)[0];
  const params = new URLSearchParams(location.search);
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, ms = 2400) => {
    let t = $('toast');
    if (!t) {
      t = Object.assign(document.createElement('div'), { id: 'toast', role: 'status' });
      t.style.cssText = 'position:fixed;left:50%;bottom:20px;transform:translateX(-50%);background:light-dark(#111,#ececea);color:light-dark(#fff,#1a1a19);padding:10px 16px;display:none;z-index:99;max-width:90vw';
      document.body.append(t);
    }
    t.textContent = m; t.style.display = 'block';
    clearTimeout(toast.h); toast.h = setTimeout(() => (t.style.display = 'none'), ms);
  };
  const css = text => document.head.append(Object.assign(document.createElement('style'), { textContent: text }));
  const script = src => new Promise((res, rej) => document.head.append(Object.assign(document.createElement('script'), { src: ROOT + src, onload: res, onerror: rej })));
  const readJSON = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const iso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const info = () => { try { return JSON.parse(app.autoBackupInfo()); } catch (e) { return {}; } };

  // ---- automatic backup ------------------------------------------------------------
  // Progress keys: the courses (sd-course-v1, …) and everything of Loopwise's (lw-…).
  const isProgress = k => /^lw-/.test(k) || /-course-v\d+$/.test(k);
  const keys = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter(isProgress).sort();
  // Something worth keeping: more than a practice preference or a "last page opened".
  function hasProgress() {
    return keys().some(k => {
      if (k === 'lw-practice-prefs') return false;
      if (k !== 'lw-lib-v1') return true;
      const l = readJSON(k, {}) || {};
      return ['read', 'marks', 'notes', 'hl'].some(f => Object.keys(l[f] || {}).length);
    });
  }
  // When each key last changed on this device, for sync. Not itself a progress key.
  const META = 'lwapp-meta';
  const { setItem, removeItem } = Storage.prototype;
  const meta = () => readJSON(META, {}) || {};
  const touch = (k, t = Date.now()) => { const m = meta(); m[k] = t; setItem.call(localStorage, META, JSON.stringify(m)); };
  const snapshot = () => Object.fromEntries(keys().map(k => [k, localStorage.getItem(k)]));
  const snapshotJSON = () => { const m = meta(); return JSON.stringify({ app: 'loopwise-auto', v: 2, saved: new Date().toISOString(),
    device: info().device || '', deviceName: info().deviceName || '', data: snapshot(), meta: Object.fromEntries(keys().map(k => [k, m[k] || 0])) }); };

  let backup = null;
  try { backup = JSON.parse(app.getAutoBackup() || 'null'); } catch (e) {}
  if (!(backup && backup.app === 'loopwise-auto' && backup.data)) backup = null;

  // Empty storage (cleared data, a reinstall restored from Google backup): bring it back.
  const restoreFrom = (d, note) => {
    Object.entries(d.data).forEach(([k, v]) => { if (isProgress(k) && typeof v === 'string') setItem.call(localStorage, k, v); });
    if (d.meta) setItem.call(localStorage, META, JSON.stringify(d.meta));
    sessionStorage.setItem('lw-restored', note);
    location.reload();
  };
  if (!hasProgress() && backup && Object.keys(backup.data).length) {
    restoreFrom(backup, `Progress restored from the automatic backup${backup.saved ? ' of ' + new Date(backup.saved).toLocaleString() : ''}`);
    return;
  }
  if (sessionStorage.getItem('lw-restored') !== null) {
    const note = sessionStorage.getItem('lw-restored');
    sessionStorage.removeItem('lw-restored');
    setTimeout(() => toast(note, 5000), 300);
  }

  let last = backup ? JSON.stringify(backup.data) : '', timer = null;
  function backupNow() {
    clearTimeout(timer); timer = null;
    if (!hasProgress()) return;      // never replace a backup with nothing
    const body = JSON.stringify(snapshot());
    if (body === last) return;
    last = body;
    app.autoBackup(snapshotJSON());
    setTimeout(() => window.onLoopwiseBackup?.(), 1000);   // the app writes it in the background
  }
  const changed = () => { clearTimeout(timer); timer = setTimeout(() => { backupNow(); sendStats(); }, 4000); };
  Storage.prototype.setItem = function (k, v) { setItem.call(this, k, v); if (this === localStorage && isProgress(k)) { touch(k); changed(); } };
  Storage.prototype.removeItem = function (k) { removeItem.call(this, k); if (this === localStorage && isProgress(k)) { touch(k); changed(); } };
  const flush = () => { if (timer) { backupNow(); sendStats(); } };
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); else sendStats(); });
  setTimeout(backupNow, 1500);       // also covers changes made before this script ran

  // ---- sync between devices ------------------------------------------------------------
  // Each device writes its snapshot to the sync folder; here the others' are merged in.
  // Lists and sets are combined (an entry deleted on one device can come back from
  // another); anything else takes the side that changed it last.
  const P = s => { try { return JSON.parse(s); } catch (e) { return undefined; } };
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
  const byId = (a, b, key, pick) => { const m = new Map(); [...a, ...b].forEach(x => { const k = key(x); m.set(k, m.has(k) ? pick(m.get(k), x) : x); }); return [...m.values()]; };
  const unionTicks = (a, b) => { const o = { ...a }; Object.entries(b).forEach(([k, v]) => { if (v && !o[k]) o[k] = v; else if (isObj(v) && isObj(o[k])) o[k] = unionTicks(o[k], v); }); return o; };
  const later = (x, y, f) => ((y?.[f] || 0) > (x?.[f] || 0) ? y : x);
  const MERGE = {
    'lw-activity-v1': (a, b) => { const o = { ...a }; Object.entries(b).forEach(([d, n]) => (o[d] = Math.max(o[d] || 0, n))); return o; },
    'lw-log-v1': (a, b) => byId(a, b, e => e.id, (x, y) => ((y.history?.length || 0) > (x.history?.length || 0) ? y : x)).sort((x, y) => (y.id > x.id ? 1 : -1)),
    'lw-cards-v1': (a, b) => {
      const cards = { ...a.cards };
      Object.entries(b.cards || {}).forEach(([id, s]) => { const t = cards[id]; if (!t || (s.last || '') > (t.last || '') || ((s.last || '') === (t.last || '') && (s.reps || 0) > (t.reps || 0))) cards[id] = s; });
      const newOn = { ...a.newOn }; Object.entries(b.newOn || {}).forEach(([d, n]) => (newOn[d] = Math.max(newOn[d] || 0, n)));
      return { ...a, cards, newOn };
    },
    'lw-mock-v1': (a, b) => byId(a, b, x => [x.date, x.mode, x.q, x.score, x.mins].join('|'), x => x).sort((x, y) => (y.date > x.date ? 1 : y.date < x.date ? -1 : 0)),
    'lw-interviews-v1': (a, b) => byId(a, b, x => x.id, (x, y) => later(x, y, 'at')),
    'lw-lib-v1': (a, b, newer) => {
      const o = { ...(newer ? b : a) };
      o.read = { ...b.read, ...a.read };
      o.marks = { ...b.marks, ...a.marks };
      // Recall grades, blurts, quiz cards, recall gaps and review dates: the later change of each.
      for (const f of ['notes', 'hl', 'pos', 'rc', 'blurt', 'qc', 'gaps', 'rv']) { o[f] = { ...a[f] }; Object.entries(b[f] || {}).forEach(([k, v]) => (o[f][k] = later(o[f][k], v, 'at'))); }
      o.last = later(a.last, b.last, 'at');
      o.prefs = a.prefs;
      return o;
    },
    'beh-course-v1': (a, b, newer) => ({ ...(newer ? b : a), ...unionTicks({ qdone: a.qdone || {}, plan: a.plan || {} }, { qdone: b.qdone || {}, plan: b.plan || {} }),
      stories: byId(a.stories || [], b.stories || [], s => s.id, (x, y) => (newer ? y : x)) }),
  };
  function mergeValue(k, lv, rv, newer) {
    const a = P(lv), b = P(rv);
    if (a === undefined) return rv;
    if (b === undefined) return lv;
    if (MERGE[k]) return JSON.stringify(MERGE[k](a, b, newer));
    if (/-course-v\d+$/.test(k) && isObj(a) && isObj(b)) return JSON.stringify(unionTicks(a, b));   // ticks: a tick on either device counts
    return newer ? rv : lv;
  }
  function syncNow() {
    let others = [];
    try { others = JSON.parse(app.otherDevices()).map(P).filter(d => d && d.app === 'loopwise-auto' && d.data); } catch (e) { return; }
    if (!others.length) return;
    const m = meta(), from = new Set();
    for (const d of others) {
      for (const [k, rv] of Object.entries(d.data)) {
        if (!isProgress(k) || typeof rv !== 'string') continue;
        const lv = localStorage.getItem(k);
        if (lv === rv) continue;
        const rt = d.meta?.[k] || 0, lt = m[k] || 0;
        const merged = lv === null ? rv : mergeValue(k, lv, rv, rt > lt);
        if (merged !== lv) { setItem.call(localStorage, k, merged); m[k] = Math.max(lt, rt, 1); from.add(d.deviceName || 'another device'); }
      }
    }
    if (!from.size) return;
    setItem.call(localStorage, META, JSON.stringify(m));
    backupNow();
    sessionStorage.setItem('lw-restored', `Synced progress from ${[...from].join(', ')}`);
    location.reload();
  }
  // Back from another app (the widget, say): pick up other devices' progress and widget grades.
  window.onLoopwiseResume = () => { if (!timer) syncNow(); takeWidgetGrades().then(sendStats); };
  syncNow();

  // ---- grades made on the card widget ---------------------------------------------------
  // Applied as if made in the app, on the day they were made, once the decks are loaded.
  async function takeWidgetGrades() {
    const LW = window.LW;
    if (!LW || !app.takeCardGrades) return;
    let grades = [];
    try { grades = JSON.parse(app.takeCardGrades()); } catch (e) {}
    if (!grades.length) return;
    await ensureDecks();
    const byId = new Map(LW.decks().flatMap(d => d.cards).map(c => [c.id, c]));
    let n = 0;
    grades.forEach(g => { const c = byId.get(g.id); if (c) { LW.schedule(c, g.g, g.at ? new Date(g.at + 'T12:00') : new Date()); n++; } });
    if (n) toast(`${n} card${n === 1 ? '' : 's'} reviewed on the widget`);
  }

  // ---- numbers for the reminder, widgets and weekly summary -------------------------------
  // For each of the next 8 days: cards and re-solves due if nothing is done before then.
  // Course pages load lw.js without the flashcard data: fetch it first, or every deck
  // would look empty and the widget would show 0 cards.
  let decksReady = null;
  const ensureDecks = () => decksReady || (decksReady = (async () => {
    if (!window.LW_BANK) await script('data/bank.js');
    if (!window.LW_CARDS) { await script('data/cards.js'); await script('library/cards.js'); }
  })());
  // Patterns by clean rate across attempts and re-solves, weakest first.
  function weakPatterns(LW) {
    const by = {};
    LW.logEntries().forEach(e => e.history.forEach(h => { const s = by[e.pattern] ??= { n: 0, c: 0 }; s.n++; if (h.result === 'clean') s.c++; }));
    return Object.entries(by).map(([id, s]) => ({ id, rate: s.c / s.n, n: s.n })).sort((a, b) => a.rate - b.rate || b.n - a.n);
  }
  const interviews = () => (readJSON('lw-interviews-v1', []) || []).filter(x => x.date >= iso()).sort((a, b) => (a.date > b.date ? 1 : -1));
  async function sendStats() {
    const LW = window.LW;
    if (!LW) return;
    try {
      await ensureDecks();
      const q = LW.queue(null), st = LW.srsState(), all = LW.decks().flatMap(d => d.cards);
      const newLater = Math.min(12, Math.max(0, q.total - q.seen - q.fresh.length));
      const log = LW.logEntries(), act = LW.read('lw-activity-v1', {});
      const lastActive = Object.keys(act).filter(k => act[k]).sort().pop() || '';
      const days = Array.from({ length: 8 }, (_, i) => {
        const d = LW.iso(LW.addDays(new Date(), i));
        const cards = i === 0 ? q.list.length : all.filter(c => st.cards[c.id] && st.cards[c.id].due <= d).length + newLater;
        return { d, cards, resolves: log.filter(e => e.next && e.next <= d).length };
      });
      // The last 7 days, for the Sunday summary.
      const since = LW.iso(LW.addDays(new Date(), -6));
      const weakest = weakPatterns(LW)[0], PAT = Object.fromEntries((window.LW_BANK?.dsa.patterns || []).map(p => [p.id, p.name]));
      const next = interviews()[0];
      const stretch = next && (new Date(next.date) - new Date(LW.iso())) / 864e5 <= 14;
      const week = {
        at: LW.iso(), days: Object.keys(act).filter(d => d >= since && act[d]).length,
        reviews: Object.values(st.cards).filter(c => c.last >= since).length,
        logged: log.filter(e => e.history.some(h => h.date >= since)).length,
        mocks: LW.read('lw-mock-v1', []).filter(m => m.date >= since).length,
        weakest: weakest ? PAT[weakest.id] || weakest.id : '',
        next: stretch ? 'final stretch. Re-solves and mock rounds, no new topics.' : weakest ? `more ${PAT[weakest.id] || weakest.id} problems, and a mock round.` : 'log every problem you try, so the plan can find your weak spots.',
      };
      // The card widget: the next cards to review, as plain text.
      const deckName = Object.fromEntries(LW.decks().map(d => [d.id, d.name]));
      const plain = (h, max) => { const t = LW.strip(String(h).replace(/<br\s*\/?>|<\/(p|li|div)>/gi, '\n')).replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/[ \t]+/g, ' ').replace(/\n\s*/g, '\n').trim(); return t.length > max ? t.slice(0, max - 1) + '…' : t; };
      const cards = q.list.slice(0, 15).map(c => ({ id: c.id, deck: (deckName[c.deck] || '').replace(/\s*\(.*\)$/, ''), f: plain(c.f, 220), b: plain(c.b, 420) }));
      const lastMock = LW.read('lw-mock-v1', []).map(m => m.date).sort().pop() || '';
      app.updateStats(JSON.stringify({ v: 3, streak: LW.streak().days, lastActive, lastMock, days, week, cards, next: next ? { name: next.name, date: next.date } : null }));
    } catch (e) {}
  }
  takeWidgetGrades().then(sendStats);
  addEventListener('pageshow', () => takeWidgetGrades().then(sendStats));

  // ---- problem log: "Share to Loopwise" (and "Log it" from today's plan) ---------------
  if (page === 'practice/log/' && params.get('add')) {
    const shared = params.get('add').trim();
    history.replaceState(null, '', location.pathname);   // a reload shouldn't fill it in again
    const p = $('p');
    if (p) {
      p.value = shared;
      // A LeetCode link: pick the pattern the course files it under.
      const slug = (shared.match(/leetcode\.(?:com|cn)\/problems\/([^/?#]+)/) || [])[1];
      const pat = slug && window.LW_BANK?.dsa.patterns.find(x => x.problems.some(pr => pr.slug === slug));
      if (pat && $('pat')) $('pat').value = pat.id;
      // Not on the load event: offline, the web font request holds it back until it times out.
      setTimeout(() => {
        p.closest('section')?.scrollIntoView({ block: 'start' });
        $('mins')?.focus();
        toast(pat ? `Pattern set to ${pat.name}. Add how it went, then Save.` : 'Pick the pattern and how it went, then Save.', 3500);
      }, 200);
    }
  }

  window.LWApp = { app, ROOT, page, params, $, esc, toast, css, script, readJSON, iso, info, isProgress, hasProgress,
    snapshot, restoreFrom, backupNow, ensureDecks, weakPatterns, interviews, focus: () => readJSON('lw-focus-v1', '') || '' };

  // ---- page modules ------------------------------------------------------------------
  if (page === '') script('app/home.js');
  if (page === 'practice/log/') script('app/log.js');
  if (page === 'practice/mock/') script('app/mock.js');
})();
