// Loopwise app only, the mock interview page (loaded by practice.js, which owns the recordings):
// - timer notification and screen kept on during a round
// - whiteboard for design rounds: pen, boxes, arrows, text, ready-made components, move,
//   save as an image
// - recording with markers: phase changes, follow-ups and hints become chips on the recording
// - AI interviewer: Claude asks the follow-ups during the round and gives feedback after it,
//   with the user's own API key, which only the app side ever sees
(() => {
  const { app, $, esc, toast, css, focus } = window.LWApp;
  const R = window.LWApp.rec;
  const rs = $('runSec');
  const f = focus();
  if (f && [...$('co').options].some(o => o.text === f)) $('co').value = f;

  // ---- timer notification and screen on, from the page's own state ------------------------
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

  css(`.wbwrap{padding:14px 16px;border-top:1px solid var(--plane)}.wbwrap h3{font-size:18px;font-weight:500;margin:0 0 6px}
    .wb{position:relative;border:1px solid var(--line);background:light-dark(#fff,#1a1a19);touch-action:none}.wb canvas{display:block;width:100%;height:420px}
    .wb input{position:absolute;font:16px "Hanken Grotesk",system-ui,sans-serif;padding:2px 4px;border:1px solid var(--line);background:var(--bg);color:var(--ink);width:180px;min-height:0}
    .wbtools{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px;align-items:center}.wbtools .btn{min-height:40px;padding:4px 12px}.wbtools select{width:auto;min-height:40px;padding:4px 8px;font-size:15px}
    .ai{margin-top:14px;border:1px solid var(--line);background:var(--bg);padding:10px 14px}.ai summary{cursor:pointer;font-weight:500}
    .ai input[type=password]{margin-top:6px}.ai .row{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
    .aifb{margin-top:10px;padding:12px 14px;border-left:4px solid var(--y);background:var(--soft)}.aifb h4{font-size:16px;font-weight:500;margin:10px 0 2px}.aifb h4:first-child{margin-top:0}
    .aifb p,.aifb li{font-size:15px;max-width:none}.aifb ul{margin:4px 0;padding-left:20px}
    @media (min-width:1000px){.wb canvas{height:520px}}`);

  // ---- whiteboard -----------------------------------------------------------------------------
  const STAMPS = { client: 'Client', lb: 'Load balancer', service: 'Service', cache: 'Cache', db: 'Database', queue: 'Queue', cdn: 'CDN', store: 'Object storage' };
  $('codeBox').insertAdjacentHTML('afterend', `<div class="wbwrap" id="wbTool" hidden><h3>Whiteboard</h3>
    <div class="wbtools" role="toolbar" aria-label="Whiteboard tools">
      <button class="btn" type="button" data-tool="pen" aria-pressed="true">Pen</button><button class="btn" type="button" data-tool="box" aria-pressed="false">Box</button>
      <button class="btn" type="button" data-tool="arrow" aria-pressed="false">Arrow</button><button class="btn" type="button" data-tool="text" aria-pressed="false">Text</button>
      <select id="wbStamp" aria-label="Add a component"><option value="">Add a component…</option>${Object.entries(STAMPS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      <button class="btn" type="button" data-tool="move" aria-pressed="false">Move</button>
      <button class="btn" type="button" data-act="undo">Undo</button><button class="btn" type="button" data-act="clear">Clear</button><button class="btn" type="button" data-act="save">Save image</button></div>
    <div class="wb"><canvas id="wb" aria-label="Whiteboard: draw your design"></canvas></div>
    <p class="small mute" style="margin:6px 0 0">Text: tap where it goes. Move: drag anything; tap a label to rename it.</p></div>`);
  const cv = $('wb'), ctx = cv.getContext('2d'), wbox = cv.parentElement;
  const FONT = '"Hanken Grotesk", system-ui, sans-serif';
  let shapes = [], tool = 'pen', stampKind = '', cur = null, drag = null, undo = [];
  const snap = () => { undo.push(JSON.stringify(shapes)); if (undo.length > 60) undo.shift(); };
  const ink = () => getComputedStyle(document.body).color;
  const stampSize = (c, s) => { c.font = `500 14px ${FONT}`; return [Math.max(96, c.measureText(s.s).width + 28), 48]; };
  const textSize = (c, s) => { c.font = `16px ${FONT}`; return [c.measureText(s.s).width, 20]; };
  function drawStamp(c, s, k) {
    const [w, h] = stampSize(c, s), x = (s.a[0] - w / 2) * k, y = (s.a[1] - h / 2) * k, W = w * k, H = h * k;
    c.beginPath();
    if (s.k === 'db' || s.k === 'store') {
      const ry = 7 * k;
      c.ellipse(x + W / 2, y + ry, W / 2, ry, 0, 0, Math.PI * 2);
      c.moveTo(x, y + ry); c.lineTo(x, y + H - ry); c.ellipse(x + W / 2, y + H - ry, W / 2, ry, 0, Math.PI, 0, true); c.lineTo(x + W, y + ry);
    } else if (s.k === 'lb') {
      const d = 12 * k; c.moveTo(x + d, y); c.lineTo(x + W - d, y); c.lineTo(x + W, y + H / 2); c.lineTo(x + W - d, y + H); c.lineTo(x + d, y + H); c.lineTo(x, y + H / 2); c.closePath();
    } else if (s.k === 'client' || s.k === 'cdn') {
      c.roundRect(x, y, W, H, 14 * k);
    } else {
      c.rect(x, y, W, H);
      if (s.k === 'cache') c.rect(x + 4 * k, y + 4 * k, W - 8 * k, H - 8 * k);
      if (s.k === 'queue') for (let i = 1; i <= 3; i++) { c.moveTo(x + W - i * 7 * k, y + 8 * k); c.lineTo(x + W - i * 7 * k, y + H - 8 * k); }
    }
    c.stroke();
    c.font = `500 ${14 * k}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(s.s, x + (s.k === 'queue' ? W / 2 - 10 * k : W / 2), y + H / 2 + (s.k === 'db' || s.k === 'store' ? 3 * k : 0));
    c.textAlign = 'start';
  }
  const draw = (c, list, color, k = 1) => {
    c.lineWidth = 2.5 * k; c.lineCap = c.lineJoin = 'round'; c.strokeStyle = c.fillStyle = color;
    for (const s of list) {
      if (s.t === 'text') { c.font = `${16 * k}px ${FONT}`; c.textBaseline = 'middle'; c.fillText(s.s, s.a[0] * k, s.a[1] * k); continue; }
      if (s.t === 'stamp') { drawStamp(c, s, k); continue; }
      c.beginPath();
      if (s.t === 'pen') s.p.forEach(([x, y], i) => (i ? c.lineTo(x * k, y * k) : c.moveTo(x * k, y * k)));
      else if (s.t === 'box') c.rect(Math.min(s.a[0], s.b[0]) * k, Math.min(s.a[1], s.b[1]) * k, Math.abs(s.b[0] - s.a[0]) * k, Math.abs(s.b[1] - s.a[1]) * k);
      else {
        const [x1, y1] = s.a, [x2, y2] = s.b, ang = Math.atan2(y2 - y1, x2 - x1), h = 12;
        c.moveTo(x1 * k, y1 * k); c.lineTo(x2 * k, y2 * k);
        c.moveTo(x2 * k, y2 * k); c.lineTo((x2 - h * Math.cos(ang - 0.45)) * k, (y2 - h * Math.sin(ang - 0.45)) * k);
        c.moveTo(x2 * k, y2 * k); c.lineTo((x2 - h * Math.cos(ang + 0.45)) * k, (y2 - h * Math.sin(ang + 0.45)) * k);
      }
      c.stroke();
    }
  };
  const fit = () => { const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1; if (!r.width) return; cv.width = r.width * d; cv.height = r.height * d; ctx.setTransform(d, 0, 0, d, 0, 0); repaint(); };
  const repaint = () => { ctx.clearRect(0, 0, cv.width, cv.height); draw(ctx, cur ? [...shapes, cur] : shapes, ink()); };
  new ResizeObserver(fit).observe(cv);
  const at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  // What is under a point, topmost first.
  const segDist = ([px, py], [x1, y1], [x2, y2]) => { const dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / L)) : 0; return Math.hypot(px - x1 - t * dx, py - y1 - t * dy); };
  function hit(p) {
    for (let i = shapes.length - 1; i >= 0; i--) {
      const s = shapes[i], [x, y] = p;
      if (s.t === 'stamp') { const [w, h] = stampSize(ctx, s); if (Math.abs(x - s.a[0]) <= w / 2 + 6 && Math.abs(y - s.a[1]) <= h / 2 + 6) return s; }
      else if (s.t === 'text') { const [w] = textSize(ctx, s); if (x >= s.a[0] - 6 && x <= s.a[0] + w + 6 && Math.abs(y - s.a[1]) <= 14) return s; }
      else if (s.t === 'box') { const x0 = Math.min(s.a[0], s.b[0]), x1 = Math.max(s.a[0], s.b[0]), y0 = Math.min(s.a[1], s.b[1]), y1 = Math.max(s.a[1], s.b[1]);
        if (x >= x0 - 8 && x <= x1 + 8 && y >= y0 - 8 && y <= y1 + 8 && (x <= x0 + 10 || x >= x1 - 10 || y <= y0 + 10 || y >= y1 - 10)) return s; }   // the outline, so what's inside stays reachable
      else if (s.t === 'arrow') { if (segDist(p, s.a, s.b) <= 10) return s; }
      else if (s.p.some((q, j) => j && segDist(p, s.p[j - 1], q) <= 10)) return s;
    }
    return null;
  }
  const moveBy = (s, dx, dy) => { const m = q => { q[0] += dx; q[1] += dy; }; if (s.p) s.p.forEach(m); if (s.a) m(s.a); if (s.b) m(s.b); };
  // Text goes in through an input on the board, never a dialog.
  function editText(p, shape) {
    wbox.querySelector('input')?.remove();
    const inp = Object.assign(document.createElement('input'), { type: 'text', value: shape?.s || '', placeholder: shape?.t === 'stamp' ? 'Label' : 'Text' });
    inp.setAttribute('aria-label', 'Text on the whiteboard');
    const r = cv.getBoundingClientRect();
    inp.style.left = Math.max(0, Math.min(r.width - 190, (shape?.t === 'stamp' ? p[0] - 90 : p[0]))) + 'px';
    inp.style.top = Math.max(0, p[1] - 16) + 'px';
    wbox.append(inp); inp.focus();
    let done = false;
    const commit = keep => {
      if (done) return; done = true;
      const v = inp.value.trim(); inp.remove();
      if (!keep) return;
      if (shape) { if (!v && shape.t === 'text') { snap(); shapes.splice(shapes.indexOf(shape), 1); } else if (v && v !== shape.s) { snap(); shape.s = v; } }
      else if (v) { snap(); shapes.push({ t: 'text', a: p, s: v }); }
      repaint();
    };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') commit(true); if (e.key === 'Escape') commit(false); });
    inp.addEventListener('blur', () => commit(true));
  }
  cv.addEventListener('pointerdown', e => {
    const p = at(e);
    if (tool === 'text') { e.preventDefault(); return editText(p); }
    if (tool === 'stamp') { snap(); shapes.push({ t: 'stamp', k: stampKind, a: p, s: STAMPS[stampKind] }); repaint(); setTool('move'); return; }
    cv.setPointerCapture(e.pointerId);
    if (tool === 'move') { const s = hit(p); if (s) { snap(); drag = { s, last: p, moved: 0, start: p }; } return; }
    cur = tool === 'pen' ? { t: 'pen', p: [p] } : { t: tool, a: p, b: p };
  });
  cv.addEventListener('pointermove', e => {
    const p = at(e);
    if (drag) { moveBy(drag.s, p[0] - drag.last[0], p[1] - drag.last[1]); drag.moved += Math.hypot(p[0] - drag.last[0], p[1] - drag.last[1]); drag.last = p; repaint(); return; }
    if (!cur) return; if (cur.t === 'pen') cur.p.push(p); else cur.b = p; repaint();
  });
  const end = () => {
    if (drag) { const d = drag; drag = null; if (d.moved < 4) { undo.pop(); if (d.s.t === 'text' || d.s.t === 'stamp') editText(d.s.t === 'stamp' ? d.s.a : d.s.a, d.s); } return; }
    if (cur && (cur.t === 'pen' ? cur.p.length > 1 : Math.hypot(cur.b[0] - cur.a[0], cur.b[1] - cur.a[1]) > 6)) { snap(); shapes.push(cur); }
    cur = null; repaint();
  };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  function setTool(t) {
    tool = t;
    document.querySelectorAll('[data-tool]').forEach(x => x.setAttribute('aria-pressed', x.dataset.tool === t));
    if (t !== 'stamp') $('wbStamp').value = '';
  }
  $('wbStamp').onchange = () => { if ($('wbStamp').value) { stampKind = $('wbStamp').value; setTool('stamp'); $('wbStamp').value = stampKind; toast('Tap the board to place it'); } };
  document.querySelector('.wbtools').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.tool) setTool(b.dataset.tool);
    if (b.dataset.act === 'undo' && undo.length) { shapes = JSON.parse(undo.pop()); repaint(); }
    if (b.dataset.act === 'clear' && shapes.length) {
      if (b.dataset.armed === '1') { snap(); shapes = []; repaint(); b.dataset.armed = ''; b.textContent = 'Clear'; }
      else { b.dataset.armed = '1'; b.textContent = 'Clear all?'; setTimeout(() => { b.dataset.armed = ''; b.textContent = 'Clear'; }, 3000); }
    }
    if (b.dataset.act === 'save') { const pic = await sketch(); if (!pic) return toast('Draw something first'); app.saveImage(`Loopwise sketch ${R.stamp()}.png`, await R.b64(pic)); }
  });
  // The saved sketch: black on white whatever the theme, so it reads anywhere.
  const sketch = () => new Promise(res => {
    if (!shapes.length) return res(null);
    const r = cv.getBoundingClientRect(), out = document.createElement('canvas'), k = 2;
    out.width = r.width * k; out.height = r.height * k;
    const c = out.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, out.width, out.height);
    draw(c, shapes, '#111', k); out.toBlob(res, 'image/png');
  });

  // ---- AI interviewer (Claude, with the user's own API key) -------------------------------
  const AI_PREF = 'lw-mock-ai';
  const aiOK = () => !!app.aiConfigured?.();
  const aiWait = {};
  window.onLoopwiseAI = (id, ok, text) => { const w = aiWait[id]; delete aiWait[id]; if (w) w({ ok, text }); };
  const ask = (payload, ms) => new Promise(res => {
    const id = 'a' + Date.now() + Math.floor(Math.random() * 1000);
    aiWait[id] = res; app.aiAsk(id, JSON.stringify(payload));
    if (ms) setTimeout(() => { if (aiWait[id]) { delete aiWait[id]; res({ ok: false, text: 'Claude took too long.' }); } }, ms);
  });
  const md = t => esc(t).split('\n').reduce((a, line) => {
    const l = line.trim();
    if (!l) return a;
    const b = l.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    if (/^#{1,6}\s/.test(l)) return a + `<h4>${b.replace(/^#+\s*/, '')}</h4>`;
    if (/^[-*•]\s/.test(l)) return a + `<ul><li>${b.replace(/^[-*•]\s*/, '')}</li></ul>`;
    if (/^\d+[.)]\s/.test(l)) return a + `<ul><li>${b}</li></ul>`;
    return a + `<p>${b}</p>`;
  }, '').replace(/<\/ul><ul>/g, '');
  const company = () => $('co').value || 'a top technology company';
  const clip = (s, n) => (s || '').length > n ? s.slice(0, n) + '\n[cut for length]' : (s || '');
  let roundCo = '';
  async function aiFollowup(st) {
    const pic = !$('wbTool').hidden && shapes.length ? await R.b64(await sketch()) : '';
    const r = await ask({
      effort: 'low', maxTokens: 4000, image: pic,
      system: `You are an experienced interviewer at ${roundCo || 'a top technology company'} running a ${st.modeName} interview. Ask ONE follow-up question, the way a real interviewer interrupts at this point in the round: specific to this problem and to what the candidate has produced so far, probing their reasoning, an edge case, a trade-off, failure or scale. Never give hints or the answer, and never repeat an earlier follow-up. Reply with the question only, at most 35 words, no preamble.`,
      user: [`Phase: ${st.phase} (${Math.round(st.elapsed / 60)} minutes in; phases: ${st.phases.join(' → ')})`, `Question: ${st.question}`, st.details && `Details: ${st.details}`,
        `What a strong answer covers (for you only): ${st.answerKey}`, st.followups.length && `Follow-ups already asked: ${st.followups.join(' | ')}`,
        st.hints.length && `Hints already given: ${st.hints.join(' | ')}`, st.code?.trim() && `The candidate's code so far (${st.lang}):\n${clip(st.code, 12000)}`,
        pic && "The candidate's whiteboard sketch is attached."].filter(Boolean).join('\n\n'),
    }, 45000);
    if (!r.ok) { toast(r.text + ' Using a built-in follow-up.', 3500); return ''; }
    return r.text.replace(/^["“]|["”]$/g, '');
  }
  async function aiFeedback(rec) {
    const st = rec.state || {}, t = rec.transcript?.text;
    const ticks = rec.ticks || null, rub = st.rubric || [];
    const pic = rec.sketch ? await R.b64(rec.sketch) : '';
    return ask({
      effort: 'medium', maxTokens: 16000, image: pic,
      system: `You are an experienced interviewer at ${rec.company || 'a top technology company'}, debriefing a candidate after a mock ${st.modeName || ''} interview. Be direct and specific, like a good interviewer's written feedback. Base everything on the evidence given (transcript, code, sketch, test results, pacing and the candidate's own rubric ticks); when evidence is missing, say what you could not judge rather than guessing. Use these headings: Verdict (one line: strong hire, hire, lean no hire or no hire, and why), What went well, What would cost you the offer, Practise next (the three most important things). Under 300 words.`,
      user: [`Question: ${st.question || rec.title}`, st.details && `Details: ${st.details}`, st.answerKey && `What a strong answer covers: ${st.answerKey}`,
        rub.length && `Rubric${ticks ? ' (candidate ticked [x])' : ''}:\n${rub.map((x, i) => `${ticks ? (ticks.includes(i) ? '[x] ' : '[ ] ') : '- '}${x}`).join('\n')}`,
        rec.score != null && `Self-score: ${rec.score} of ${rec.of}${st.hints?.length ? ` after ${st.hints.length} hint penalty` : ''}`,
        st.hints?.length && `Hints taken: ${st.hints.join(' | ')}`, st.followups?.length && `Follow-ups asked: ${st.followups.join(' | ')}`,
        st.tests && `Tests: ${st.tests.pass} of ${st.tests.of} passed`, rec.phases?.length && `Pacing (planned → actual minutes): ${rec.phases.map(p => `${p.n} ${p.plan} → ${p.act ?? '?'}`).join('; ')}`,
        rec.notes && `Candidate's own notes: ${rec.notes}`, st.code?.trim() && `Code (${st.lang}):\n${clip(st.code, 15000)}`,
        t ? `Transcript of what the candidate said (speech recognition, may have errors):\n${clip(t, 40000)}` : 'No transcript: the round was not recorded or not transcribed, so judge communication only from the rest.',
        pic && "The candidate's whiteboard sketch is attached."].filter(Boolean).join('\n\n'),
    });
  }
  window.LWApp.aiBox = r => r.ai ? `<div class="aifb"><p class="small mute" style="margin:0 0 6px">Feedback from Claude, ${new Date(r.ai.at).toLocaleDateString()}</p>${md(r.ai.text)}
      <button class="btn" type="button" data-ai="${esc(r.id)}" style="margin-top:6px">Ask again${r.transcript?.text && !r.ai.transcript ? ', with the transcript' : ''}</button></div>`
    : aiOK() ? `<button class="btn" type="button" data-ai="${esc(r.id)}" style="margin-top:8px">Feedback from the AI interviewer</button>${r.blob && !r.transcript ? '<span class="small mute"> Make the transcript first so Claude can judge what you said.</span>' : ''}` : '';
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-ai]'); if (!b) return;
    const r = await R.getRec(b.dataset.ai); if (!r) return;
    const boxes = () => document.querySelectorAll(`[data-aibox="${CSS.escape(r.id)}"]`);
    boxes().forEach(x => { x.innerHTML = '<p class="small mute" style="margin-top:8px">Claude is reading the round… this takes up to a minute.</p>'; });
    if (!r.ticks && !$('scoreSec').hidden) r.ticks = [...$('rub').querySelectorAll('input:checked')].map(x => +x.dataset.r);
    const res = await aiFeedback(r);
    if (res.ok) { r.ai = { text: res.text, at: Date.now(), transcript: !!r.transcript?.text }; await R.putRec(r); }
    boxes().forEach(x => { x.innerHTML = res.ok ? window.LWApp.aiBox(r) : `<p class="small">${esc(res.text)}</p>${window.LWApp.aiBox(r)}`; });
  });
  // Settings: on the setup screen.
  $('againNote').insertAdjacentHTML('afterend', '<details class="ai" id="aiSet"></details>');
  function drawAiSet() {
    const box = $('aiSet'), on = aiOK(), use = on && localStorage.getItem(AI_PREF) !== 'off';
    box.innerHTML = `<summary>AI interviewer (Claude)${on ? (use ? ': on' : ': off') : ''}</summary>` + (on
      ? `<label class="check" style="margin-top:8px"><input type="checkbox" id="aiOn"${use ? ' checked' : ''}> <span>Claude asks the follow-ups in the rounds you start, based on the question, your code and your whiteboard. After a round, the score screen has a button for Claude's feedback.</span></label>
         <div class="row"><button class="btn" type="button" id="aiDel">Remove API key</button></div>`
      : `<p class="small" style="margin:8px 0 0">Claude can play the interviewer: follow-ups that react to your code and sketch during the round, and written feedback after it. It needs your own Claude API key. Requests are billed to the key's organization. They use Claude Opus 5.6, which requires 30-day data retention on that organization, and if Claude declines a request, the server retries it on a fallback model.</p>
         <p class="small" style="margin:6px 0 0">The key is kept on this phone only and is not in backups. What is sent: the question, your code, your sketch, your rubric ticks and notes, and the transcript when you made one. Never your other progress.</p>
         <label class="f" for="aiKey">Claude API key</label><input type="password" id="aiKey" autocomplete="off" spellcheck="false" placeholder="sk-ant-…">
         <div class="row"><button class="btn pri" type="button" id="aiSave">Save key</button></div>`);
    if ($('aiSave')) $('aiSave').onclick = () => { const k = $('aiKey').value.trim(); if (!/^sk-ant-/.test(k)) return toast('That does not look like a Claude API key (sk-ant-…)'); app.setAiKey(k); $('aiKey').value = ''; localStorage.removeItem(AI_PREF); drawAiSet(); box.open = true; };
    if ($('aiDel')) $('aiDel').onclick = () => { if ($('aiDel').dataset.armed !== '1') { $('aiDel').dataset.armed = '1'; $('aiDel').textContent = 'Remove it?'; return; } app.setAiKey(''); drawAiSet(); };
    if ($('aiOn')) $('aiOn').onchange = () => { localStorage.setItem(AI_PREF, $('aiOn').checked ? 'on' : 'off'); box.querySelector('summary').textContent = `AI interviewer (Claude): ${$('aiOn').checked ? 'on' : 'off'}`; };
  }
  if (app.aiConfigured) drawAiSet(); else $('aiSet').remove();

  // ---- a round: recording with markers, code, sketch ---------------------------------------
  $('modeNote').insertAdjacentHTML('afterend', R.canRecord ? `<label class="check" style="margin-top:10px"><input type="checkbox" id="mrec">
    <span>Record audio of this round. Phase changes, follow-ups and hints are marked on the recording, and the phone can make a transcript with your speaking habits.</span></label>` : '');
  $('answer').insertAdjacentHTML('beforebegin', '<div id="mockNow"></div>');
  document.querySelector('#hist').closest('.wrap').insertAdjacentHTML('beforeend', '<div class="recs"><h3>Your rounds: recordings, code and sketches</h3><div id="recList"></div></div>');
  const list = $('recList');
  async function redraw() {
    (list.urls || []).forEach(u => URL.revokeObjectURL(u)); list.urls = [];
    const recs = await R.listRecs('mock');
    list.innerHTML = recs.length ? recs.map(r => `<div class="rec"><div><b>${esc(r.title)}</b>${r.score != null ? `<span class="score">${r.score} of ${r.of}</span>` : ''}<div class="small mute">${new Date(r.at).toLocaleString()}${r.secs ? ' · ' + R.fmt(r.secs) : ''}</div>${R.recBody(list, r)}</div>
      <button class="btn" type="button" data-del="${esc(r.id)}">Delete</button></div>`).join('')
      : '<p class="small mute">Code you write, sketches you draw and recordings you make during a round are kept here.</p>';
  }
  R.wireDelete(list, redraw); redraw();

  let rec = null, t0 = 0, marks = [], current = null;
  const since = () => Math.max(0, Math.round((Date.now() - t0) / 1000));
  addEventListener('lw-mock', async e => {
    const d = e.detail;
    if (d.type === 'start') {
      shapes = []; undo = []; marks = []; current = null; $('mockNow').innerHTML = ''; roundCo = $('co').value;
      $('wbTool').hidden = !['design', 'ood', 'deepdive', 'loop'].includes(d.mode); setTool('pen'); fit();
      window.LWMock.source = aiOK() && localStorage.getItem(AI_PREF) !== 'off' ? aiFollowup : null;
      if ($('mrec')?.checked && !rec) {
        try { rec = await R.record(); t0 = Date.now(); marks = [{ t: 0, label: window.LWMock.state()?.phase || 'Start' }]; toast('Recording this round'); }
        catch (err) { R.micError(err); }
      }
    } else if (d.type === 'phase' && rec) marks.push({ t: since(), label: d.name });
    else if (d.type === 'followup' && rec) marks.push({ t: since(), label: 'Follow-up: ' + d.text, kind: 'fu' });
    else if (d.type === 'hint' && rec) marks.push({ t: since(), label: 'Hint: ' + d.text, kind: 'hint' });
    else if (d.type === 'end') {
      window.LWMock.source = null;
      const st = window.LWMock.state(), pic = await sketch();
      let audio = null;
      if (rec) { const r = rec; rec = null; audio = await r.stop(); }
      const code = st?.code?.trim() ? st.code : '';
      if (!code && !pic && !audio && !aiOK()) return;
      const r = { id: 'r' + Date.now(), kind: 'mock', at: Date.now(), title: $('rTitle').textContent + ' · ' + (st?.question || '').slice(0, 80), code, sketch: pic,
        blob: audio?.blob || null, secs: audio?.secs || 0, marks: audio ? marks : [], state: st, mode: st?.mode, company: roundCo };
      await R.saveRec(r); current = r;
      const box = $('mockNow'); (box.urls || []).forEach(u => URL.revokeObjectURL(u)); box.urls = [];
      box.innerHTML = `<div class="rec" style="grid-template-columns:1fr"><div><p class="small mute" style="margin:12px 0 0">From this round, also kept under “Your rounds”:</p>${R.recBody(box, r)}</div></div>`;
      redraw();
    } else if (d.type === 'saved' && current) {
      const x = d.entry;
      Object.assign(current, { score: x.score, of: x.of, ticks: x.ticks, notes: x.notes, phases: x.phases, entryId: x.id });
      await R.putRec(current); current = null; $('mockNow').innerHTML = ''; redraw();
    } else if (d.type === 'discarded') { current = null; $('mockNow').innerHTML = ''; }
  });
  addEventListener('pagehide', () => { if (rec) rec.stop(); });
})();
