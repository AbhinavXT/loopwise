// Shared helpers for the Loopwise pages: storage, study streak, flashcard scheduling.
// Load after data/bank.js and data/cards.js where flashcards are needed.
(() => {
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const day = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  const iso = (d = new Date()) => { const x = day(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  const addDays = (d, n) => { const x = day(d); x.setDate(x.getDate() + n); return x; };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const strip = s => String(s ?? '').replace(/<[^>]+>/g, '');
  const hash = s => { let h = 5381; for (const c of String(s)) h = (h * 33 + c.charCodeAt(0)) >>> 0; return h.toString(36); };

  // ---- study streak: a day counts once anything is ticked, reviewed or logged ----
  const ACT = 'lw-activity-v1';
  function markActive(n = 1) { const a = read(ACT, {}); const k = iso(); a[k] = (a[k] || 0) + n; write(ACT, a); }
  function streak() {
    const a = read(ACT, {}); let s = 0, d = day();
    if (!a[iso(d)]) d = addDays(d, -1);          // today not started yet: count up to yesterday
    while (a[iso(d)]) { s++; d = addDays(d, -1); }
    return { days: s, today: !!a[iso()], total: Object.keys(a).length };
  }
  function lastDays(n = 28) { const a = read(ACT, {}); return Array.from({ length: n }, (_, i) => { const k = iso(addDays(new Date(), i - n + 1)); return [k, a[k] || 0]; }); }

  // ---- flashcards: decks from data/cards.js plus decks built from the course bank ----
  function decks() {
    const out = (window.LW_CARDS || []).map(d => ({ ...d, cards: d.cards.map(([f, b]) => ({ f, b })) }));
    const B = window.LW_BANK;
    if (B) {
      out.push({ id: 'cues', name: 'DSA: from cue to pattern', area: 'dsa', cards: [
        ...B.dsa.triggers.map(t => ({ f: `Words in the problem: ${t.cue}. What should you reach for?`, b: `${t.use}<br><span class="trap">Trap: ${t.trap}</span>` })),
        ...B.dsa.bottlenecks.map(t => ({ f: `Your brute force ${t.sign.toLowerCase()}. What removes that bottleneck?`, b: t.cure })),
      ] });
      out.push({ id: 'patterns', name: 'DSA: name the pattern', area: 'dsa', cards: B.dsa.patterns.map(p => ({ f: `Which pattern fits? ${p.when}`, b: `<b>${p.name}</b>` + (p.problems.length ? `<br>Practice: ${p.problems.slice(0, 3).map(x => `LC ${x.n}`).join(', ')}` : '') })) });
      out.push({ id: 'estimation', name: 'Estimation drills', area: 'design', cards: B.design.estimation.map(([q, a]) => ({ f: q, b: a })) });
      out.push({ id: 'deepdives', name: 'Design deep dives', area: 'design', cards: B.design.deepDives.map(([q, a]) => ({ f: q, b: a })) });
    }
    out.forEach(d => d.cards.forEach(c => { c.id = d.id + ':' + hash(strip(c.f)); c.deck = d.id; }));
    return out;
  }

  // Simplified SM-2. Grades: 0 again, 1 hard, 2 good, 3 easy. Intervals in days.
  const SRS = 'lw-cards-v1', NEW_PER_DAY = 12;
  function srsState() { return read(SRS, { cards: {}, newOn: {} }); }
  function schedule(card, grade, now = new Date()) {
    const st = srsState(); const s = st.cards[card.id] || { ease: 2.5, ivl: 0, reps: 0, lapses: 0 };
    if (!st.cards[card.id]) { const k = iso(now); st.newOn[k] = (st.newOn[k] || 0) + 1; }
    if (grade === 0) { s.reps = 0; s.lapses++; s.ivl = 0; s.ease = Math.max(1.3, s.ease - 0.2); }
    else {
      s.reps++;
      s.ivl = s.reps === 1 ? (grade === 3 ? 3 : 1) : s.reps === 2 ? (grade === 1 ? 3 : 6) : Math.round(s.ivl * (grade === 1 ? 1.2 : s.ease * (grade === 3 ? 1.3 : 1)));
      s.ease = Math.max(1.3, s.ease + [0, -0.15, 0, 0.15][grade]);
    }
    s.due = iso(addDays(now, s.ivl)); s.last = iso(now);
    st.cards[card.id] = s; write(SRS, st); markActive();
    return s;
  }
  // Cards to study now: due reviews first, then up to NEW_PER_DAY new cards.
  function queue(deckIds, { extraNew = 0 } = {}) {
    const st = srsState(), today = iso(), all = decks().filter(d => !deckIds || deckIds.includes(d.id)).flatMap(d => d.cards);
    const due = all.filter(c => st.cards[c.id] && st.cards[c.id].due <= today);
    const newLeft = Math.max(0, NEW_PER_DAY + extraNew - (st.newOn[today] || 0));
    const fresh = all.filter(c => !st.cards[c.id]).slice(0, newLeft);
    return { due, fresh, list: [...due, ...fresh], total: all.length, seen: all.filter(c => st.cards[c.id]).length };
  }

  // ---- problem log (re-solve schedule) ----
  const LOG = 'lw-log-v1';
  const RESOLVE = { clean: [7, 21, 60], hint: [3, 7, 21], failed: [1, 3, 7] };
  function logEntries() { return read(LOG, []); }
  function resolvesDue() { const t = iso(); return logEntries().filter(e => e.next && e.next <= t); }

  // ---- all progress: the courses (sd-course-v1, …) and everything Loopwise keeps (lw-…) ----
  const isProgress = k => /^lw-/.test(k) || /-course-v\d+$/.test(k);
  const progressKeys = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter(isProgress).sort();
  const snapshot = () => Object.fromEntries(progressKeys().map(k => [k, localStorage.getItem(k)]));
  // A backup file: {app:'interview-prep', saved, <key>: <parsed value>, …}.
  const backupData = () => { const d = { app: 'interview-prep', saved: new Date().toISOString() }; Object.entries(snapshot()).forEach(([k, v]) => { try { d[k] = JSON.parse(v); } catch (e) {} }); return d; };
  const restoreData = d => { let n = 0; Object.entries(d || {}).forEach(([k, v]) => { if (isProgress(k) && v != null) { localStorage.setItem(k, JSON.stringify(v)); n++; } }); return n; };

  // ---- interviews, focus company, weak patterns ----
  const daysTo = d => Math.round((new Date(d + 'T00:00') - new Date(iso() + 'T00:00')) / 864e5);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const interviews = () => (read('lw-interviews-v1', []) || []).filter(x => x.date >= iso()).sort((a, b) => (a.date > b.date ? 1 : -1));
  const focus = () => read('lw-focus-v1', '') || '';
  // Patterns by clean rate across attempts and re-solves, weakest first.
  function weakPatterns() {
    const by = {};
    logEntries().forEach(e => e.history.forEach(h => { const s = by[e.pattern] ??= { n: 0, c: 0 }; s.n++; if (h.result === 'clean') s.c++; }));
    return Object.entries(by).map(([id, s]) => ({ id, rate: s.c / s.n, n: s.n })).sort((a, b) => a.rate - b.rate || b.n - a.n);
  }

  // ---- small UI helpers ----
  const toast = (m, ms = 2400) => {
    let t = document.getElementById('toast');
    if (!t) { t = Object.assign(document.createElement('div'), { id: 'toast', className: 'toast', role: 'status' }); t.style.cssText = 'position:fixed;left:50%;bottom:20px;transform:translateX(-50%);background:light-dark(#111,#ececea);color:light-dark(#fff,#1a1a19);padding:10px 16px;display:none;z-index:99;max-width:90vw'; document.body.append(t); }
    t.textContent = m; t.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => (t.style.display = 'none'), ms);
  };
  const ROOT = new URL('../', document.currentScript.src).href;   // the site's root, whatever page loaded this
  const inApp = !!window.LoopwiseApp;
  const loadScript = src => new Promise((res, rej) => { if (document.querySelector(`script[src="${ROOT + src}"]`)) return res(); document.head.append(Object.assign(document.createElement('script'), { src: ROOT + src, onload: res, onerror: rej })); });
  const download = (name, blob) => { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };

  // ---- platform: what differs between a browser and the Android app ----
  // The app defines window.LW_PLATFORM before this file loads; its functions replace these.
  const blobOf = (data, type) => data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' });
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const P = {
    name: 'web',
    saveFile(name, data, type = 'application/json') { download(name, blobOf(data, type)); toast('Saved to your downloads'); },
    saveImage(name, blob) { download(name, blob); toast('Image saved to your downloads'); },
    // The share sheet where the browser has one for files (phones), else a download.
    async shareImage(name, blob, text) {
      const f = new File([blob], name, { type: blob.type || 'image/png' });
      if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
      download(name, blob); toast('Image saved to your downloads: attach it to a message');
    },
    canSpeak: !!window.speechSynthesis,
    // Read text aloud; onend runs when it finishes (not when it is stopped).
    speak(text, { rate = 1, onend } = {}) {
      if (!window.speechSynthesis) return onend?.();
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text); u.rate = rate; u.lang = 'en-US';
      u.onend = () => onend?.(); u.onerror = e => { if (!/interrupted|canceled/.test(e.error)) onend?.(); };
      speechSynthesis.speak(u);
    },
    stopSpeaking() { window.speechSynthesis?.cancel(); },
    // Live transcript while you speak. Chrome and Edge send the audio to their own speech
    // service; Safari and Firefox have none. stream: the microphone, if the caller has one
    // (the app listens to that; a browser opens its own). onText({final, partial}).
    canLive: !!SR,
    liveNote: 'Live transcripts use your browser\'s speech recognition: Chrome and Edge send the audio to Google or Microsoft to turn it into text.',
    async liveStart(stream, onText) {
      if (!SR) throw new Error('This browser has no speech recognition. Use Chrome or Edge.');
      const r = new SR(); r.continuous = true; r.interimResults = true; r.lang = 'en-US';
      let on = true;
      r.onresult = e => {
        let fin = '', part = '';
        for (let i = e.resultIndex; i < e.results.length; i++) (e.results[i].isFinal ? (fin += e.results[i][0].transcript + ' ') : (part += e.results[i][0].transcript));
        onText({ final: fin.trim(), partial: part.trim() });
      };
      // Some browsers (Brave, for one) offer speech recognition but its service never answers:
      // stop and say so, rather than restarting it for the whole round.
      const why = { 'not-allowed': 'Microphone access is off for speech recognition.', 'service-not-allowed': 'This browser does not allow speech recognition. Use Chrome or Edge for a live transcript.',
        network: 'The live transcript could not reach the browser\'s speech service. The recording carries on without it.', 'language-not-supported': 'This browser cannot transcribe English here.' };
      let quick = 0, began = Date.now();
      r.onstart = () => { began = Date.now(); };
      r.onerror = e => { if (why[e.error]) { on = false; onText({ error: why[e.error] }); } };
      r.onend = () => {   // it stops after a pause: start it again, unless it keeps ending at once
        if (!on) return;
        quick = Date.now() - began < 1500 ? quick + 1 : 0;
        if (quick >= 3) { on = false; onText({ error: why.network }); return; }
        try { r.start(); } catch (e) {}
      };
      r.start();
      return { stop() { on = false; try { r.stop(); } catch (e) {} } };
    },
    // Making a transcript from a finished recording needs the app; a browser measures only.
    // An event in the user's calendar: a .ics file the calendar app opens. {title, start: Date, mins, details, allDay}
    addToCalendar({ title, start, mins = 60, details = '', allDay = false }) {
      const f = d => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
      const day = d => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
      const e = s => String(s).replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
      const end = new Date(start.getTime() + (allDay ? 864e5 : mins * 6e4));
      const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Loopwise//Interview prep//EN', 'BEGIN:VEVENT', `UID:${Date.now()}-${Math.random().toString(36).slice(2)}@loopwise`,
        `DTSTAMP:${f(new Date())}`, allDay ? `DTSTART;VALUE=DATE:${day(start)}` : `DTSTART:${f(start)}`, allDay ? `DTEND;VALUE=DATE:${day(end)}` : `DTEND:${f(end)}`,
        `SUMMARY:${e(title)}`, `DESCRIPTION:${e(details)}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
      download(title.replace(/[^\w -]+/g, '').slice(0, 40).trim() + '.ics', new Blob([ics], { type: 'text/calendar' }));
      toast('Open the downloaded file to add it to your calendar');
    },
    transcribeFile: null,
    keepRecording: null, dropRecording: null,
  };
  Object.assign(P, window.LW_PLATFORM || {});

  window.LW = { read, write, iso, day, addDays, esc, strip, hash, markActive, streak, lastDays, decks, schedule, queue, srsState,
    LOG, RESOLVE, logEntries, resolvesDue, isProgress, progressKeys, snapshot, backupData, restoreData,
    daysTo, plural, interviews, focus, weakPatterns, toast, ROOT, inApp, loadScript, download, P,
    get KEYS() { return progressKeys(); } };

  // Installable and usable offline in a browser. The Android app has its own copy of the
  // pages, so it never registers the service worker.
  if (!inApp && 'serviceWorker' in navigator && (location.protocol === 'https:' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname))) {
    addEventListener('load', () => navigator.serviceWorker.register(ROOT + 'sw.js').catch(() => {}));
  }

  // Ticking anything on a course page counts as study for the streak.
  document.addEventListener('change', e => { if (e.target.matches?.('input[type=checkbox]') && e.target.checked) markActive(); }, true);
})();
