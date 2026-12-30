// Library: read marks, bookmarks, notes, highlights, reading position, read aloud,
// diagram zoom, text size and width, contents sidebar on wide screens, continue reading,
// full-text search (search.js loads on first use).
(() => {
  const K = 'lw-lib-v1';
  const st = (() => { try { return JSON.parse(localStorage.getItem(K)) || {}; } catch (e) { return {}; } })();
  for (const f of ['read', 'marks', 'notes', 'pos', 'prefs', 'hl']) st[f] = st[f] || {};
  const save = () => { try { localStorage.setItem(K, JSON.stringify(st)); } catch (e) {} };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  window.LWLib = { st, save };   // learn.js (recall checks, blurts, reviews) shares this state
  const app = window.LoopwiseApp;
  // Read aloud: Android's text-to-speech in the app, the browser's own speech elsewhere.
  // Both report back through window.onLoopwiseSpeech(event, id).
  const tts = app ? { speak: (t, id, r) => app.speak(t, id, r), stop: () => app.stopSpeaking() }
    : window.speechSynthesis ? {
      speak(t, id, r) {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(t); u.rate = r; u.lang = 'en-US';
        u.onend = () => window.onLoopwiseSpeech && window.onLoopwiseSpeech('done', id);
        u.onerror = e => { if (!/interrupted|canceled/.test(e.error) && window.onLoopwiseSpeech) window.onLoopwiseSpeech('error', id); };
        speechSynthesis.speak(u);
      },
      stop: () => speechSynthesis.cancel() } : null;
  // Text size: the app's WebView zoom, or the page's own zoom in a browser.
  const zoomGet = () => app ? app.getTextZoom() : (st.prefs.zoom || 100);
  const zoomSet = v => { if (app) app.setTextZoom(v); else { st.prefs.zoom = v; save(); applyZoom(); } };
  const applyZoom = () => { const d = document.querySelector('main.doc'); if (d && !app) d.style.zoom = (st.prefs.zoom || 100) / 100; };
  applyZoom();
  document.documentElement.dataset.width = st.prefs.width || 'normal';
  const btn = document.getElementById('readbtn');
  if (btn) article(); else index();

  function article() {
    const key = btn.dataset.page, title = document.title, doc = document.querySelector('main.doc');
    const prev = st.pos[key];
    st.last = { page: key, title, at: Date.now(), anchor: (prev && prev.a) || '' }; save();
    const paint = () => { const r = !!st.read[key]; btn.textContent = r ? 'Read ✓  (tap to unmark)' : 'Mark as read'; btn.classList.toggle('on', r); };
    btn.onclick = () => {
      if (st.read[key]) delete st.read[key]; else st.read[key] = new Date().toISOString().slice(0, 10);
      save(); paint();
      dispatchEvent(new CustomEvent('lw-lib-read', { detail: { key, read: !!st.read[key] } }));
    };
    paint();

    // Tools under the title: bookmark, notes, text size and width.
    document.querySelector('header.band').insertAdjacentHTML('beforeend',
      `<div class="tools"><button type="button" id="markbtn"></button><button type="button" id="notesbtn">Notes</button><button type="button" id="aabtn" aria-expanded="false" aria-controls="aa">Aa</button>${tts ? '<button type="button" id="listen" aria-pressed="false">Listen</button>' : ''}</div>
      <div class="aa" id="aa" hidden><div>Text size <button type="button" data-z="-10" aria-label="Smaller text">A−</button><span id="zv"></span><button type="button" data-z="10" aria-label="Larger text">A+</button></div>
      <div>Width <button type="button" data-w="narrow">Narrow</button><button type="button" data-w="normal">Normal</button><button type="button" data-w="wide">Wide</button></div>
      ${tts ? '<div>Listening speed <button type="button" data-r="0.8">0.8×</button><button type="button" data-r="1">1×</button><button type="button" data-r="1.25">1.25×</button><button type="button" data-r="1.5">1.5×</button></div>' : ''}</div>`);
    const mark = document.getElementById('markbtn');
    const paintMark = () => { const m = !!st.marks[key]; mark.textContent = m ? '★ Bookmarked' : '☆ Bookmark'; mark.setAttribute('aria-pressed', m); };
    mark.onclick = () => { if (st.marks[key]) delete st.marks[key]; else st.marks[key] = { title, at: Date.now() }; save(); paintMark(); };
    paintMark();
    const aa = document.getElementById('aa'), aab = document.getElementById('aabtn');
    aab.onclick = () => { aa.hidden = !aa.hidden; aab.setAttribute('aria-expanded', !aa.hidden); };
    const paintAa = () => {
      aa.querySelectorAll('[data-w]').forEach(b => b.setAttribute('aria-pressed', b.dataset.w === (st.prefs.width || 'normal')));
      aa.querySelectorAll('[data-r]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.r === (st.prefs.rate || 1)));
      const zv = document.getElementById('zv'); if (zv) zv.textContent = zoomGet() + '%';
    };
    aa.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.w) { st.prefs.width = b.dataset.w; document.documentElement.dataset.width = b.dataset.w; save(); }
      if (b.dataset.r) { st.prefs.rate = +b.dataset.r; save(); }
      if (b.dataset.z) zoomSet(Math.max(70, Math.min(200, zoomGet() + +b.dataset.z)));
      setTimeout(paintAa, 50);
    });
    paintAa();

    // Notes on this page, saved as you type.
    document.querySelector('.readbar').insertAdjacentHTML('afterend',
      `<div class="band notes"><label for="note" class="note">Your notes on this page</label><textarea id="note" placeholder="Key points, questions, what to revisit"></textarea><span class="note" id="noteSaved"></span></div>`);
    const note = document.getElementById('note'), saved = document.getElementById('noteSaved');
    note.value = (st.notes[key] && st.notes[key].t) || '';
    let nt = null;
    note.addEventListener('input', () => { clearTimeout(nt); saved.textContent = ''; nt = setTimeout(() => {
      const t = note.value.trim();
      if (t) st.notes[key] = { t: note.value, title, at: Date.now() }; else delete st.notes[key];
      save(); saved.textContent = 'Saved';
    }, 600); });
    document.getElementById('notesbtn').onclick = () => { note.scrollIntoView({ behavior: 'smooth', block: 'center' }); note.focus({ preventScroll: true }); };

    // Reading position: the last heading above the top of the screen.
    const heads = [...doc.querySelectorAll('h1[id],h2[id],h3[id],h4[id]')];
    // Contents: beside the page on wide screens, a closed box above it otherwise.
    const tocHeads = heads.filter(h => /^H[23]$/.test(h.tagName));
    const toc = tocHeads.length >= 3 ? Object.assign(document.createElement('details'), { className: 'toc' }) : null;
    if (toc) {
      doc.before(toc); document.documentElement.classList.add('hastoc');
      const wide = matchMedia('(min-width:1280px)'), fit = () => { toc.open = wide.matches; };
      fit(); wide.addEventListener('change', fit);
      toc.addEventListener('click', e => { if (e.target.closest('a') && !wide.matches) toc.open = false; });
    }
    if (toc) toc.innerHTML = '<summary>On this page</summary>' + tocHeads.map(h => `<a href="#${esc(h.id)}" class="${h.tagName === 'H3' ? 'sub' : ''}">${esc(h.textContent.trim())}</a>`).join('');
    let pt = null;
    addEventListener('scroll', () => {
      if (pt) return;
      pt = setTimeout(() => {
        pt = null;
        const old = st.pos[key];
        if (scrollY < 300) { if (!old) return; delete st.pos[key]; st.last.anchor = ''; save(); return; }
        let h = null;
        for (const x of heads) { if (x.getBoundingClientRect().top <= 90) h = x; else break; }
        const a = h ? h.id : '';
        toc?.querySelectorAll('a').forEach(l => l.classList.toggle('on', l.hash === '#' + a));
        if (old && old.a === a && (a || Math.abs(old.y - scrollY) < 500)) return;
        st.pos[key] = { a, y: Math.round(scrollY), t: h ? h.textContent.trim().slice(0, 80) : '' };
        st.last.anchor = a; save();
      }, 800);
    }, { passive: true });
    if (prev && !location.hash) {
      const chip = Object.assign(document.createElement('button'), { type: 'button', className: 'resume' });
      chip.textContent = `Continue from “${prev.t || 'where you stopped'}” ↓`;
      chip.onclick = () => { const t = prev.a && document.getElementById(prev.a); if (t) t.scrollIntoView(); else scrollTo(0, prev.y); chip.remove(); };
      setTimeout(() => { if (scrollY > 300) return; document.body.append(chip); setTimeout(() => chip.remove(), 12000); }, 400);
    }

    // Diagrams: tap to view full screen; pinch, drag and double-tap to zoom; Back closes.
    doc.addEventListener('click', e => { const img = e.target.closest('img'); if (img && !img.closest('a')) zoom(img); });

    highlights(key, title, doc);
    if (tts) readAloud(doc);
  }

  // Highlights: select text, tap Highlight. Each is saved as its text with a little context
  // either side, and found again when the page opens; tap one to remove it.
  function highlights(key, title, doc) {
    const list = () => (st.hl[key] && st.hl[key].list) || [];
    const setList = l => { if (l.length) st.hl[key] = { title, at: Date.now(), list: l }; else delete st.hl[key]; save(); };
    const nodes = () => { const w = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT), out = []; let n, pos = 0; while ((n = w.nextNode())) { out.push([n, pos]); pos += n.data.length; } return out; };
    const textOf = ns => ns.map(([n]) => n.data).join('');
    function wrap(start, end, id) {
      for (const [n, pos] of nodes()) {
        const a = Math.max(start, pos), b = Math.min(end, pos + n.data.length);
        if (a >= b || !n.data.slice(a - pos, b - pos).trim()) continue;
        const r = document.createRange(); r.setStart(n, a - pos); r.setEnd(n, b - pos);
        const m = Object.assign(document.createElement('mark'), { className: 'hl' }); m.dataset.hl = id;
        r.surroundContents(m);
      }
    }
    function apply(h) {
      const text = textOf(nodes());
      let best = -1, i = text.indexOf(h.t);
      while (i >= 0) { if (best < 0 || text.slice(Math.max(0, i - h.p.length), i) === h.p) { best = i; if (text.slice(Math.max(0, i - h.p.length), i) === h.p) break; } i = text.indexOf(h.t, i + 1); }
      if (best >= 0) wrap(best, best + h.t.length, h.id);
    }
    list().forEach(apply);
    const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'hlbtn', hidden: true });
    document.body.append(btn);
    // Explain the selected passage with the AI (Claude, Gemini, …), when the user has added a key.
    const AI = window.LW && window.LW.AI, ai = () => AI && AI.configured(), who = () => (AI && AI.name ? AI.name() : 'Claude');
    const ex = Object.assign(document.createElement('button'), { type: 'button', className: 'hlbtn ex', hidden: true, textContent: 'Explain' });
    const panel = Object.assign(document.createElement('div'), { className: 'expanel', hidden: true });
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Explanation');
    panel.innerHTML = '<div class="exhead"><b></b><button type="button" class="exclose" aria-label="Close">✕</button></div><div class="exbody"></div>';
    document.body.append(ex, panel);
    panel.querySelector('.exclose').onclick = () => { panel.hidden = true; };
    ex.addEventListener('mousedown', e => e.preventDefault());
    ex.onclick = () => {
      const passage = getSelection().toString().trim().slice(0, 3000); if (!passage) return;
      ex.hidden = btn.hidden = true; panel.hidden = false; panel.querySelector('.exhead b').textContent = `${who()} explains`;
      AI.explain(panel.querySelector('.exbody'), { topic: title, passage, kind: 'passage' });
    };
    let pending = null;
    document.addEventListener('selectionchange', () => { clearTimeout(pending); pending = setTimeout(() => {
      const sel = getSelection(), r = sel.rangeCount && sel.getRangeAt(0);
      if (!r || r.collapsed || !doc.contains(r.commonAncestorContainer) || sel.toString().trim().length < 3) { if (btn.dataset.mode === 'add') btn.hidden = true; ex.hidden = true; return; }
      btn.dataset.mode = 'add'; btn.textContent = 'Highlight'; btn.hidden = false; ex.hidden = !ai(); ex.textContent = `Explain with ${who()}`;
    }, 250); });
    btn.addEventListener('mousedown', e => e.preventDefault());   // keep the selection
    btn.onclick = () => {
      if (btn.dataset.mode === 'remove') {
        const id = btn.dataset.id;
        doc.querySelectorAll(`mark.hl[data-hl="${id}"]`).forEach(m => m.replaceWith(...m.childNodes));
        doc.normalize(); setList(list().filter(h => h.id !== id)); btn.hidden = true; return;
      }
      const sel = getSelection(); if (!sel.rangeCount) return;
      const r = sel.getRangeAt(0), pre = document.createRange();
      pre.setStart(doc, 0); pre.setEnd(r.startContainer, r.startOffset);
      const text = textOf(nodes()), start = pre.toString().length, end = start + r.toString().length;
      const h = { id: 'h' + Date.now(), t: text.slice(start, end), p: text.slice(Math.max(0, start - 30), start), s: text.slice(end, end + 30), at: Date.now() };
      sel.removeAllRanges(); btn.hidden = true;
      if (!h.t.trim()) return;
      wrap(start, end, h.id); setList([...list(), h]);
    };
    doc.addEventListener('click', e => {
      const m = e.target.closest('mark.hl');
      if (!m) { if (btn.dataset.mode === 'remove') btn.hidden = true; return; }
      btn.dataset.mode = 'remove'; btn.dataset.id = m.dataset.hl; btn.textContent = 'Remove highlight'; btn.hidden = false;
    });
  }

  // Read aloud with Android's text-to-speech, a paragraph at a time from where you are.
  function readAloud(doc) {
    const btn = document.getElementById('listen');
    const blocks = [...doc.querySelectorAll('p,h1,h2,h3,h4,li,blockquote')].filter(el => !el.closest('pre,table') && !el.querySelector('p,li') && el.innerText.trim());
    let i = -1, on = false;
    const mark = () => blocks.forEach((b, k) => b.classList.toggle('speaking', on && k === i));
    const next = () => {
      i++;
      if (!on || i >= blocks.length) return stop();
      mark();
      const r = blocks[i].getBoundingClientRect();
      if (r.top < 0 || r.bottom > innerHeight) blocks[i].scrollIntoView({ block: 'center', behavior: 'smooth' });
      tts.speak(blocks[i].innerText.replace(/\s+/g, ' ').trim(), 'lib-' + i, st.prefs.rate || 1);
    };
    const stop = () => { on = false; tts.stop(); mark(); btn.textContent = 'Listen'; btn.setAttribute('aria-pressed', 'false'); };
    window.onLoopwiseSpeech = (ev, id) => { if (!on || id !== 'lib-' + i) return; if (ev === 'done') next(); if (ev === 'error') stop(); };
    btn.onclick = () => {
      if (on) return stop();
      on = true; btn.textContent = 'Stop'; btn.setAttribute('aria-pressed', 'true');
      const first = blocks.findIndex(b => b.getBoundingClientRect().bottom > 80);
      i = (first < 0 ? 0 : first) - 1; next();
    };
    addEventListener('pagehide', () => { if (on) tts.stop(); });
  }

  function zoom(src) {
    const z = document.createElement('div');
    z.className = 'zoom';
    z.innerHTML = '<img alt=""><button type="button" class="zx" aria-label="Close">✕</button><p class="zh">Pinch or double-tap to zoom · Back to close</p>';
    const im = z.querySelector('img');
    im.alt = src.alt; im.src = src.currentSrc || src.src;
    document.body.append(z); document.body.style.overflow = 'hidden';
    // Cover what is actually on screen: the visual viewport can sit below the layout one.
    const vv = window.visualViewport;
    const place = () => { if (vv) Object.assign(z.style, { inset: 'auto', top: vv.offsetTop + 'px', left: vv.offsetLeft + 'px', width: vv.width + 'px', height: vv.height + 'px' }); };
    place();
    history.pushState({ zoom: 1 }, '');
    let s = 1, x = 0, y = 0, fit = 1, base = null, lastTap = 0;
    const pts = new Map();
    const at = e => { const r = z.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const apply = () => { im.style.transform = `translate(${x}px,${y}px) scale(${s})`; };
    const reset = () => {
      const W = z.clientWidth, H = z.clientHeight, w = im.naturalWidth || 1, h = im.naturalHeight || 1;
      im.style.width = w + 'px'; fit = Math.min(W / w, H / h); s = fit; x = (W - w * s) / 2; y = (H - h * s) / 2; apply();
    };
    im.complete ? reset() : (im.onload = reset);
    const rebase = () => {
      const p = [...pts.values()];
      base = { s, x, y, p: p.map(q => ({ ...q })), d: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0,
        c: p.length > 1 ? { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 } : p[0] };
    };
    const scaleAt = (ns, cx, cy, from) => { ns = Math.max(fit * 0.8, Math.min(fit * 10, ns)); x = cx - (cx - from.x) * ns / from.s; y = cy - (cy - from.y) * ns / from.s; s = ns; };
    z.addEventListener('pointerdown', e => {
      if (e.target.closest('.zx')) return;
      z.setPointerCapture(e.pointerId); pts.set(e.pointerId, at(e)); rebase();
      if (pts.size === 1) {
        if (Date.now() - lastTap < 300) { const t = at(e); scaleAt(s > fit * 1.5 ? fit : fit * 2.5, t.x, t.y, { s, x, y }); if (s === fit) reset(); apply(); lastTap = 0; }
        else lastTap = Date.now();
      }
    });
    z.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId) || !base) return;
      pts.set(e.pointerId, at(e));
      const p = [...pts.values()];
      if (p.length > 1 && base.d) {
        const c = { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 };
        scaleAt(base.s * Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) / base.d, base.c.x, base.c.y, base);
        x += c.x - base.c.x; y += c.y - base.c.y;
      } else if (p.length === 1 && base.p.length === 1) {
        x = base.x + p[0].x - base.p[0].x; y = base.y + p[0].y - base.p[0].y;
      }
      apply();
    });
    const up = e => { pts.delete(e.pointerId); if (s < fit) reset(); rebase(); };
    z.addEventListener('pointerup', up); z.addEventListener('pointercancel', up);
    vv?.addEventListener('resize', place);
    const close = () => { vv?.removeEventListener('resize', place); removeEventListener('popstate', close); removeEventListener('keydown', key); z.remove(); document.body.style.overflow = ''; };
    const key = e => { if (e.key === 'Escape') history.back(); };
    addEventListener('popstate', close); addEventListener('keydown', key);
    z.querySelector('.zx').onclick = () => history.back();
  }

  function index() {
    const params = new URLSearchParams(location.search);
    // Launcher shortcut "Continue reading".
    if (params.has('continue') && st.last) { location.replace(st.last.page + (st.last.anchor ? '#' + st.last.anchor : '')); return; }
    document.querySelectorAll('#lib a[data-page]').forEach(a => { if (st.read[a.dataset.page]) a.classList.add('read'); });
    document.querySelectorAll('#lib details').forEach(d => {
      const all = d.querySelectorAll('a[data-page]').length, read = d.querySelectorAll('a.read').length;
      const c = d.querySelector('[data-count]');
      c.textContent = read === all ? '✓ all read' : `${read}/${all}`; c.title = `${read} of ${all} pages read`;
    });
    // The tree opens as you left it; the first time, at the page you read last, or at the first course.
    // The key has no lw- prefix, so it stays out of backups and sync.
    const dets = [...document.querySelectorAll('#lib details')], OPEN = 'lib-open';
    let open = null;
    try { open = JSON.parse(localStorage.getItem(OPEN)); } catch (e) {}
    const here = st.last && [...document.querySelectorAll('#lib a[data-page]')].find(a => a.dataset.page === st.last.page);
    if (here) here.classList.add('here');
    if (Array.isArray(open)) dets.forEach(d => { d.open = open.includes(d.dataset.k); });
    else if (here) for (let d = here.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
    else if (dets[0]) dets[0].open = true;
    const all = document.getElementById('liball');
    const label = () => { all.textContent = dets.some(d => d.open) ? 'Close all' : 'Open all'; };
    const keep = () => { label(); try { localStorage.setItem(OPEN, JSON.stringify(dets.filter(d => d.open).map(d => d.dataset.k))); } catch (e) {} };
    label();
    all.onclick = () => { const to = !dets.some(d => d.open); dets.forEach(d => { d.open = to; }); keep(); };
    // On click, not on toggle: opening them above fires toggle too.
    dets.forEach(d => d.firstElementChild.addEventListener('click', () => setTimeout(keep)));
    const total = document.querySelectorAll('#lib a[data-page]').length, read = document.querySelectorAll('#lib a.read').length;
    const marks = Object.entries(st.marks).sort((a, b) => b[1].at - a[1].at);
    const notes = Object.entries(st.notes).sort((a, b) => b[1].at - a[1].at);
    const hls = Object.entries(st.hl).filter(([, h]) => h.list && h.list.length).sort((a, b) => b[1].at - a[1].at);
    const cont = document.getElementById('cont');
    if (cont) cont.innerHTML = (st.last ? `<a class="cont" href="${esc(st.last.page + (st.last.anchor ? '#' + st.last.anchor : ''))}"><span class="note">Continue reading</span>${esc(st.last.title)}</a>` : '') +
      `<p class="note">${read} of ${total} pages read.</p>` +
      (marks.length || notes.length || hls.length ? `<div class="mine">` +
        (marks.length ? `<h2>Bookmarks</h2><ul>${marks.map(([k, m]) => `<li><a href="${esc(k)}">${esc(m.title)}</a></li>`).join('')}</ul>` : '') +
        (notes.length ? `<h2>Your notes</h2><ul>${notes.map(([k, n]) => `<li><a href="${esc(k)}">${esc(n.title)}<span class="note">${esc(n.t.trim().replace(/\s+/g, ' ').slice(0, 140))}${n.t.trim().length > 140 ? '…' : ''}</span></a></li>`).join('')}</ul>` : '') +
        (hls.length ? `<h2>Highlights</h2><ul>${hls.map(([k, h]) => `<li><a href="${esc(k)}">${esc(h.title)}${h.list.slice(0, 3).map(x => `<span class="note">“${esc(x.t.trim().slice(0, 160))}”</span>`).join('')}${h.list.length > 3 ? `<span class="note">and ${h.list.length - 3} more</span>` : ''}</a></li>`).join('')}</ul>` : '') +
        `</div>` : '');
    const q = document.getElementById('q'), hits = document.getElementById('hits');
    if (params.has('search')) { q.scrollIntoView({ block: 'center' }); q.focus(); }
    let loading = null;
    const load = () => loading || (loading = new Promise(r => { const s = document.createElement('script'); s.src = 'search.js'; s.onload = r; document.head.append(s); }));
    q.addEventListener('input', async () => {
      const s = q.value.trim().toLowerCase();
      if (s.length < 3) { hits.innerHTML = ''; document.getElementById('lib').hidden = false; return; }
      await load();
      const words = s.split(/\s+/).filter(Boolean);
      const res = [];
      for (const d of window.LIB_SEARCH) {
        const t = d.t.toLowerCase(), x = d.x.toLowerCase();
        if (!words.every(w => t.includes(w) || x.includes(w))) continue;
        const score = words.reduce((a, w) => a + (t.includes(w) ? 50 : 0) + Math.min(20, x.split(w).length - 1), 0);
        const i = x.indexOf(words[0]);
        const snip = d.x.slice(Math.max(0, i - 70), i + 130);
        res.push({ d, score, snip });
      }
      res.sort((a, b) => b.score - a.score);
      const mark = t => esc(t).replace(new RegExp('(' + words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi'), '<mark>$1</mark>');
      document.getElementById('lib').hidden = true;
      hits.innerHTML = `<p class="note">${res.length === 1 ? '1 page mentions' : res.length + ' pages mention'} “${esc(q.value.trim())}”.</p>` +
        res.slice(0, 40).map(r => `<a class="hit" href="${esc(r.d.u)}"><b>${esc(r.d.t)}</b><span class="note">${esc(r.d.s)}</span><span>…${mark(r.snip)}…</span></a>`).join('');
    });
  }
})();
