// Loopwise app only, practice tools: loaded by extras.js on the flashcards, mock interview
// and behavioural pages.
// - flashcards: read aloud, "?start" from the Quick Settings tile, side-by-side on tablets
// - behavioural: record an answer against the timer, score each recording, "?practice"
// - mock interview: timer notification and screen on; record audio, write code, sketch the
//   design; everything is kept with the round
// - recordings are also copied to the backup folder when there is one
// - the focus company is preselected
(() => {
  const { app, page, params, $, esc, toast, css, info, focus } = window.LWApp;
  const fmt = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
  css(`.recs{margin-top:18px}.recs h3{font-size:20px;font-weight:500;margin:0 0 6px}
    .rec{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:start;border-top:1px solid var(--plane);padding:10px 0}
    .rec b{font-weight:500}.rec audio{width:100%;margin-top:6px;height:40px}
    .rec pre{background:var(--soft);padding:10px 12px;overflow-x:auto;font:13px/1.5 ui-monospace,monospace;margin:6px 0 0;max-height:320px}
    .rec img{display:block;max-width:100%;border:1px solid var(--plane);margin-top:6px;background:#fff}
    .rec details{margin-top:6px;font-size:14px}.rec details label{display:flex;gap:8px;align-items:flex-start;padding:3px 0}
    .score{display:inline-block;font-size:13px;padding:0 6px;border:1px solid var(--line);margin-left:6px}
    .btn.recording{background:var(--bad,#a3141c);color:#fff;border-color:transparent}
    .btn[aria-pressed=true]{background:var(--ink);color:var(--bg)}`);

  // ---- recordings: IndexedDB, plus a copy in the backup folder --------------------------
  const canRecord = !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder && window.indexedDB);
  const db = () => new Promise((res, rej) => {
    const r = indexedDB.open('loopwise-recordings', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('rec', { keyPath: 'id' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const store = async (mode, fn) => {
    const d = await db();
    return new Promise((res, rej) => { const t = d.transaction('rec', mode), req = fn(t.objectStore('rec')); t.oncomplete = () => res(req.result); t.onerror = () => rej(t.error); });
  };
  const putRec = r => store('readwrite', s => s.put(r));
  const getRec = id => store('readonly', s => s.get(id));
  const listRecs = kind => store('readonly', s => s.getAll()).then(a => a.filter(r => r.kind === kind).sort((x, y) => y.at - x.at));
  const b64 = blob => new Promise(res => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.readAsDataURL(blob); });
  async function saveRec(r) {
    if (r.blob && info().folder) {
      r.copy = `Loopwise recording ${stamp()} ${r.kind === 'beh' ? 'answer' : 'mock'} ${r.title.replace(/[^\w ,.-]+/g, '').slice(0, 50).trim()}.webm`;
      app.saveRecordingCopy(r.copy, await b64(r.blob));
    }
    await putRec(r);
  }
  async function delRec(id) { const r = await getRec(id); if (r?.copy) app.deleteRecordingCopy(r.copy); await store('readwrite', s => s.delete(id)); }

  async function record() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mr = new MediaRecorder(stream), chunks = [], t0 = Date.now();
    mr.ondataavailable = e => e.data.size && chunks.push(e.data);
    mr.start(1000);
    return {
      stop: () => new Promise(res => {
        mr.onstop = () => { stream.getTracks().forEach(t => t.stop()); res({ blob: new Blob(chunks, { type: mr.mimeType || 'audio/webm' }), secs: Math.round((Date.now() - t0) / 1000) }); };
        mr.state === 'inactive' ? mr.onstop() : mr.stop();
      }),
    };
  }
  const micError = e => toast(e && e.name === 'NotAllowedError' ? 'Microphone access is off. Allow it to record.' : 'Could not start the microphone', 3500);
  // Delete asks for a second tap, like the problem log.
  const wireDelete = (box, redraw) => box.addEventListener('click', async e => {
    const b = e.target.closest('[data-del]');
    if (!b) return;
    if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Confirm'; setTimeout(() => { if (b.isConnected) { b.dataset.armed = ''; b.textContent = 'Delete'; } }, 3000); return; }
    await delRec(b.dataset.del); redraw();
  });
  const url = (box, blob) => { const u = URL.createObjectURL(blob); box.urls.push(u); return u; };
  const recBody = (box, r) => (r.blob ? `<audio controls preload="metadata" src="${url(box, r.blob)}"></audio>` : '') +
    (r.code ? `<pre>${esc(r.code)}</pre>` : '') + (r.sketch ? `<img alt="Your design sketch" src="${url(box, r.sketch)}">` : '');

  // ---- read aloud (Android text-to-speech) ------------------------------------------------
  const plain = html => { const d = document.createElement('div'); d.innerHTML = html; return d.innerText.replace(/\s+/g, ' ').trim(); };
  let sayId = 0;
  const say = text => { if (text) app.speak(text, 'p' + (++sayId), 1); };

  // ---- flashcards ----------------------------------------------------------------------
  if (page === 'practice/' && $('study')) {
    // Tablets: today's session beside the deck list.
    css(`@media (min-width:1000px){main{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);align-items:start}main>section{min-height:100%}main .decks{grid-template-columns:1fr}}`);
    $('more').insertAdjacentHTML('afterend', '<button class="btn" type="button" id="aloud" aria-pressed="false">Read aloud</button>');
    let aloud = localStorage.getItem('lw-practice-aloud') === '1';
    const paint = () => $('aloud').setAttribute('aria-pressed', aloud);
    paint();
    $('aloud').onclick = () => { aloud = !aloud; localStorage.setItem('lw-practice-aloud', aloud ? '1' : '0'); paint(); if (!aloud) app.stopSpeaking(); else readCard(); };
    // The page replaces the card's text and toggles the answer; read whichever is showing.
    let lastQ = '', lastA = false;
    function readCard() {
      if (!aloud || $('study').hidden) return;
      const q = $('stQ'), a = $('stA');
      if (!q) return;
      const showing = a && !a.hidden;
      if (q.innerHTML !== lastQ) { lastQ = q.innerHTML; lastA = false; say(plain(q.innerHTML)); }
      else if (showing && !lastA) { lastA = true; say(plain(a.innerHTML)); }
    }
    new MutationObserver(() => readCard()).observe($('study'), { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
    addEventListener('pagehide', () => app.stopSpeaking());
    // Quick Settings tile: start today's cards straight away.
    if (params.has('start')) {
      history.replaceState(null, '', location.pathname);
      setTimeout(() => { if (!$('start').disabled) $('start').click(); else toast('All done for today'); }, 150);
    }
  }

  // ---- behavioural practice: record, score, tile ---------------------------------------
  if (page === 'behavioural/' && $('pstart')) {
    const f = focus();
    if (f) {
      const opt = [...$('pco').options].find(o => o.value === f || o.text === f);
      if (opt) $('pco').value = opt.value;
      [...document.querySelectorAll('#qco button')].find(b => b.dataset.c === f)?.click();
    }
    if (params.has('practice')) {
      history.replaceState(null, '', location.pathname);
      setTimeout(() => { $('practice').scrollIntoView({ block: 'start' }); $('pnext').click(); $('pstart').click(); }, 150);
    }
    if (canRecord) {
      $('pstop').insertAdjacentHTML('afterend', '<button class="btn" type="button" id="prec">Record answer</button>');
      $('pq').closest('.drill').querySelector('p.small')?.replaceChildren('Answer aloud. Record answer starts the timer and the microphone; play it back and score it below. Stop at 3:00; past that, interviewers stop listening.');
      $('practice').querySelector('.wrap').insertAdjacentHTML('afterend', '<div class="wrap recs"><h3>Your recorded answers</h3><p class="small mute" id="recTrend" style="margin:0 0 6px"></p><div id="recList"></div></div>');
      // The page's own rubric, so recordings are scored the same way.
      const RB = [...document.querySelectorAll('#rub label')].map(l => l.textContent.trim());
      const list = $('recList');
      async function redraw() {
        (list.urls || []).forEach(u => URL.revokeObjectURL(u)); list.urls = [];
        const recs = await listRecs('beh');
        list.innerHTML = recs.length ? recs.map(r => `<div class="rec"><div><b>${esc(r.title)}</b>${r.score ? `<span class="score">${r.score.length} of ${RB.length}</span>` : ''}
          <div class="small mute">${new Date(r.at).toLocaleString()} · ${fmt(r.secs)}${r.secs > 180 ? ' · over 3 minutes' : ''}</div>${recBody(list, r)}
          <details${r.score ? '' : ' open'}><summary>${r.score ? 'Your score' : 'Score this answer'}</summary>${RB.map((t, i) => `<label><input type="checkbox" data-rate="${esc(r.id)}" data-i="${i}"${r.score?.includes(i) ? ' checked' : ''}> ${esc(t)}</label>`).join('')}</details></div>
          <button class="btn" type="button" data-del="${esc(r.id)}">Delete</button></div>`).join('')
          : '<p class="small mute">No recordings yet. Press Record answer, answer the question aloud, then Stop.</p>';
        trend(recs);
      }
      // Is it getting better? The last five scored answers against the five before.
      function trend(recs) {
        const scored = recs.filter(r => r.score && r.score.length), avg = a => a.reduce((s, r) => s + r.score.length, 0) / a.length;
        const now = scored.slice(0, 5), before = scored.slice(5, 10);
        $('recTrend').textContent = !scored.length ? '' : `Average of your last ${now.length} scored: ${avg(now).toFixed(1)} of ${RB.length}` +
          (before.length ? `, ${avg(now) >= avg(before) ? 'up' : 'down'} from ${avg(before).toFixed(1)}` : '') + '.';
      }
      // Ticking a box updates that answer's score and the trend; the list stays as it is.
      list.addEventListener('change', async e => {
        const c = e.target.closest('[data-rate]'); if (!c) return;
        // The score is whatever is ticked now, so quick taps can't overwrite each other.
        const score = [...c.closest('details').querySelectorAll('[data-rate]')].filter(x => x.checked).map(x => +x.dataset.i);
        const r = await getRec(c.dataset.rate); if (!r) return;
        r.score = score; await putRec(r);
        const head = c.closest('.rec').querySelector('b');
        let badge = head.nextElementSibling?.classList.contains('score') ? head.nextElementSibling : null;
        if (!badge) { badge = Object.assign(document.createElement('span'), { className: 'score' }); head.after(badge); }
        badge.textContent = `${r.score.length} of ${RB.length}`;
        trend(await listRecs('beh'));
      });
      wireDelete(list, redraw); redraw();
      let rec = null;
      const stopSave = async () => {
        if (!rec) return;
        const r = rec, q = $('pq').textContent, meta = $('pmeta').textContent;
        rec = null; $('prec').textContent = 'Record answer'; $('prec').classList.remove('recording');
        const { blob, secs } = await r.stop();
        if (secs < 2) return;
        await saveRec({ id: 'r' + Date.now(), kind: 'beh', at: Date.now(), title: q, meta, secs, blob });
        redraw(); toast('Recording saved below: score it while it is fresh');
      };
      // Capture phase: save before the page swaps in the next question.
      document.addEventListener('click', e => { if (rec && e.target.closest('#pnext,#pstop')) stopSave(); }, true);
      $('prec').onclick = async () => {
        if (rec) { $('pstop').click(); return; }
        let r;
        try { r = await record(); } catch (e) { return micError(e); }
        $('pstart').click();   // starts the timer (and picks a question if none yet: that clicks Next)
        rec = r;
        $('prec').textContent = 'Stop and save'; $('prec').classList.add('recording');
      };
      addEventListener('pagehide', () => { if (rec) rec.stop(); });
    }
  }

  // ---- mock interview -----------------------------------------------------------------------
  if (page === 'practice/mock/' && $('runSec')) {
    const rs = $('runSec');
    const f = focus();
    if (f && [...$('co').options].some(o => o.text === f)) $('co').value = f;

    // Timer notification and screen kept on, from the page's own state.
    const state = () => {
      const now = document.querySelector('#phases .now span'), next = document.querySelector('#phases .now + div span');
      const [m, s] = ($('clock').textContent || '0:00').split(':').map(Number);
      return { running: !rs.hidden, paused: $('pause').textContent.trim() === 'Resume', title: 'Mock: ' + $('rTitle').textContent,
        phase: now?.firstChild?.textContent || '', next: next?.firstChild?.textContent || '', elapsed: (m || 0) * 60 + (s || 0) };
    };
    let sent = '';
    const report = () => {
      const s = state(), key = JSON.stringify({ ...s, elapsed: s.paused ? s.elapsed : 0 });
      if (key === sent) return;
      sent = key; app.mockState(JSON.stringify(s));
    };
    const mo = new MutationObserver(report);
    mo.observe(rs, { attributes: true, attributeFilter: ['hidden'] });
    mo.observe($('phases'), { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    mo.observe($('pause'), { childList: true, characterData: true, subtree: true });
    addEventListener('pagehide', () => app.mockState('{"running":false}'));

    // Code box (coding rounds) and whiteboard (design rounds), shown during the round.
    css(`.mtool{margin-top:16px}.mtool h3{font-size:18px;font-weight:500;margin:0 0 6px}
      .mtool textarea{width:100%;min-height:260px;font:14px/1.5 ui-monospace,"JetBrains Mono",monospace;padding:10px 12px;border:1px solid var(--line);background:var(--bg);color:var(--ink);tab-size:4;white-space:pre;overflow-x:auto}
      .wb{position:relative;border:1px solid var(--line);background:light-dark(#fff,#1a1a19);touch-action:none}.wb canvas{display:block;width:100%;height:380px}
      .wbtools{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px}.wbtools .btn{min-height:40px;padding:4px 12px}`);
    $('coach').insertAdjacentHTML('afterend', `<div class="mtool" id="codeTool" hidden><h3>Your code</h3><textarea id="code" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="// Write your solution here. It's saved with the round, next to the intended pattern."></textarea></div>
      <div class="mtool" id="wbTool" hidden><h3>Whiteboard</h3><div class="wbtools" role="toolbar" aria-label="Whiteboard tools">
        <button class="btn" type="button" data-tool="pen" aria-pressed="true">Pen</button><button class="btn" type="button" data-tool="box" aria-pressed="false">Box</button>
        <button class="btn" type="button" data-tool="arrow" aria-pressed="false">Arrow</button><button class="btn" type="button" data-act="undo">Undo</button><button class="btn" type="button" data-act="clear">Clear</button></div>
        <div class="wb"><canvas id="wb" aria-label="Whiteboard: draw your design"></canvas></div></div>`);
    // Tab inserts spaces instead of leaving the code box.
    $('code').addEventListener('keydown', e => { if (e.key !== 'Tab') return; e.preventDefault(); const t = e.target, s = t.selectionStart; t.setRangeText('    ', s, t.selectionEnd, 'end'); });

    const cv = $('wb'), ctx = cv.getContext('2d');
    let shapes = [], tool = 'pen', cur = null;
    const ink = () => getComputedStyle(document.body).color;
    const draw = (c, list, color, scale = 1) => {
      c.lineWidth = 2.5 * scale; c.lineCap = c.lineJoin = 'round'; c.strokeStyle = color;
      for (const s of list) {
        c.beginPath();
        if (s.t === 'pen') { s.p.forEach(([x, y], i) => (i ? c.lineTo(x * scale, y * scale) : c.moveTo(x * scale, y * scale))); }
        else if (s.t === 'box') { c.rect(Math.min(s.a[0], s.b[0]) * scale, Math.min(s.a[1], s.b[1]) * scale, Math.abs(s.b[0] - s.a[0]) * scale, Math.abs(s.b[1] - s.a[1]) * scale); }
        else {
          const [x1, y1] = s.a, [x2, y2] = s.b, ang = Math.atan2(y2 - y1, x2 - x1), h = 12;
          c.moveTo(x1 * scale, y1 * scale); c.lineTo(x2 * scale, y2 * scale);
          c.moveTo(x2 * scale, y2 * scale); c.lineTo((x2 - h * Math.cos(ang - 0.45)) * scale, (y2 - h * Math.sin(ang - 0.45)) * scale);
          c.moveTo(x2 * scale, y2 * scale); c.lineTo((x2 - h * Math.cos(ang + 0.45)) * scale, (y2 - h * Math.sin(ang + 0.45)) * scale);
        }
        c.stroke();
      }
    };
    const fit = () => { const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1; if (!r.width) return; cv.width = r.width * d; cv.height = r.height * d; ctx.setTransform(d, 0, 0, d, 0, 0); repaint(); };
    const repaint = () => { ctx.clearRect(0, 0, cv.width, cv.height); draw(ctx, cur ? [...shapes, cur] : shapes, ink()); };
    new ResizeObserver(fit).observe(cv);
    const at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); const p = at(e); cur = tool === 'pen' ? { t: 'pen', p: [p] } : { t: tool, a: p, b: p }; });
    cv.addEventListener('pointermove', e => { if (!cur) return; const p = at(e); if (cur.t === 'pen') cur.p.push(p); else cur.b = p; repaint(); });
    const end = () => { if (cur && (cur.t === 'pen' ? cur.p.length > 1 : Math.hypot(cur.b[0] - cur.a[0], cur.b[1] - cur.a[1]) > 6)) shapes.push(cur); cur = null; repaint(); };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    document.querySelector('.wbtools').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.tool) { tool = b.dataset.tool; document.querySelectorAll('[data-tool]').forEach(x => x.setAttribute('aria-pressed', x === b)); }
      if (b.dataset.act === 'undo') { shapes.pop(); repaint(); }
      if (b.dataset.act === 'clear' && shapes.length) { if (b.dataset.armed === '1') { shapes = []; repaint(); b.dataset.armed = ''; b.textContent = 'Clear'; } else { b.dataset.armed = '1'; b.textContent = 'Clear all?'; setTimeout(() => { b.dataset.armed = ''; b.textContent = 'Clear'; }, 3000); } }
    });
    // The saved sketch: black on white whatever the theme, so it reads anywhere.
    const sketch = () => new Promise(res => {
      if (!shapes.length) return res(null);
      const r = cv.getBoundingClientRect(), out = document.createElement('canvas'), k = 2;
      out.width = r.width * k; out.height = r.height * k;
      const c = out.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, out.width, out.height);
      draw(c, shapes, '#111', k); out.toBlob(res, 'image/png');
    });

    // Recording, and keeping code, sketch and audio with the round.
    $('modeNote').insertAdjacentHTML('afterend', canRecord ? `<label class="small" style="display:flex;gap:8px;align-items:center;margin-top:10px;cursor:pointer">
      <input type="checkbox" id="mrec" style="width:20px;height:20px"> Record audio of this round, to listen back while you score it</label>` : '');
    $('answer').insertAdjacentHTML('beforebegin', '<div id="mockNow"></div>');
    document.querySelector('#hist').closest('.wrap').insertAdjacentHTML('beforeend', '<div class="recs"><h3>Your rounds: recordings, code and sketches</h3><div id="recList"></div></div>');
    const list = $('recList');
    async function redraw() {
      (list.urls || []).forEach(u => URL.revokeObjectURL(u)); list.urls = [];
      const recs = await listRecs('mock');
      list.innerHTML = recs.length ? recs.map(r => `<div class="rec"><div><b>${esc(r.title)}</b><div class="small mute">${new Date(r.at).toLocaleString()}${r.secs ? ' · ' + fmt(r.secs) : ''}</div>${recBody(list, r)}</div>
        <button class="btn" type="button" data-del="${esc(r.id)}">Delete</button></div>`).join('')
        : '<p class="small mute">Code you write, sketches you draw and recordings you make during a round are kept here.</p>';
    }
    wireDelete(list, redraw); redraw();
    let rec = null;
    document.addEventListener('click', async e => {
      if (e.target.closest('#go')) {
        $('code').value = ''; shapes = []; $('mockNow').innerHTML = '';
        setTimeout(() => {
          const t = $('rTitle').textContent;
          $('codeTool').hidden = !/^(Coding|Full loop)/.test(t);
          $('wbTool').hidden = !/^(System design|Full loop)/.test(t);
          fit();
        }, 0);
        if ($('mrec')?.checked && !rec) { try { rec = await record(); toast('Recording this round'); } catch (err) { micError(err); } }
      } else if (e.target.closest('#end') && !rs.hidden) {
        const title = $('rTitle').textContent + ' · ' + ($('qText').textContent || '').slice(0, 80);
        const code = $('code').value.trim() ? $('code').value : '', pic = await sketch();
        let audio = null;
        if (rec) { const r = rec; rec = null; audio = await r.stop(); }
        if (!code && !pic && !audio) return;
        const r = { id: 'r' + Date.now(), kind: 'mock', at: Date.now(), title, code, sketch: pic, blob: audio?.blob || null, secs: audio?.secs || 0 };
        await saveRec(r);
        const box = $('mockNow'); (box.urls || []).forEach(u => URL.revokeObjectURL(u)); box.urls = [];
        box.innerHTML = `<div class="rec" style="grid-template-columns:1fr"><div><p class="small mute" style="margin:12px 0 0">From this round, also kept under “Your rounds”:</p>${recBody(box, r)}</div></div>`;
        redraw();
      } else if (e.target.closest('#saveR,#skipR')) {
        $('mockNow').innerHTML = '';
      }
    }, true);
    addEventListener('pagehide', () => { if (rec) rec.stop(); });
  }
})();
