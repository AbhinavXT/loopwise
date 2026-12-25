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

  window.LW = { read, write, iso, day, addDays, esc, strip, hash, markActive, streak, lastDays, decks, schedule, queue, srsState,
    LOG, RESOLVE, logEntries, resolvesDue, KEYS: ['sd-course-v1', 'dsa-course-v1', 'beh-course-v1', ACT, SRS, LOG, 'lw-mock-v1'] };

  // Ticking anything on a course page counts as study for the streak.
  document.addEventListener('change', e => { if (e.target.matches?.('input[type=checkbox]') && e.target.checked) markActive(); }, true);
})();
