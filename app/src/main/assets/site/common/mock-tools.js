// Tools around the mock interview page (after practice-tools.js):
// - whiteboard for design rounds: pen, boxes, arrows, text, ready-made components, move, save
// - recording with markers: phase changes, follow-ups and hints become chips on the recording;
//   an optional live transcript
// - voice interview: the interviewer reads the question and follow-ups aloud, listens, and
//   asks the next follow-up when you pause
// - AI interviewer: the AI (Claude, Gemini, …) asks the follow-ups and gives feedback afterwards (common/ai.js)
// - new practice for weak spots: the AI writes coding problems (checked against their own
//   tests before they are kept) and design questions
// - share a round as an image
(() => {
  const LW = window.LW, R = LW?.rec;
  if (!R || !window.LWMock) return;
  const { esc, toast, P } = LW;
  const $ = id => document.getElementById(id);
  const css = t => document.head.append(Object.assign(document.createElement('style'), { textContent: t }));
  const AI = LW.AI, AI_PREF = 'lw-mock-ai', VOICE = 'lw-mock-voice', GEN = 'lw-gen-v1';
  const aiOn = () => !!AI?.configured() && localStorage.getItem(AI_PREF) !== 'off';
  const rs = $('runSec');
  const f = LW.focus();
  if (f && [...$('co').options].some(o => o.text === f)) $('co').value = f;
  // From a company page: ?co=Google&mode=loop sets the round up.
  const qp = new URLSearchParams(location.search);
  if (qp.has('co') || qp.has('mode')) {
    const co = qp.get('co'), m = qp.get('mode');
    if (co && [...$('co').options].some(o => o.value === co || o.text === co)) $('co').value = co;
    if (m) document.querySelector(`#modes .mode[data-m="${CSS.escape(m)}"]`)?.click();
    history.replaceState(null, '', location.pathname);
  }

  // ---- the round's state, for the app's timer notification ---------------------------------
  if (P.mockState) {
    const state = () => {
      const now = document.querySelector('#phases .now span'), next = document.querySelector('#phases .now + div span');
      const [m, s] = ($('clock').textContent || '0:00').split(':').map(Number);
      return { running: !rs.hidden, paused: $('pause').textContent.trim() === 'Resume', title: 'Mock: ' + $('rTitle').textContent,
        phase: now?.firstChild?.textContent || '', next: next?.firstChild?.textContent || '', elapsed: (m || 0) * 60 + (s || 0) };
    };
    let sent = '';
    const report = () => { const s = state(), key = JSON.stringify({ ...s, elapsed: s.paused ? s.elapsed : 0 }); if (key !== sent) { sent = key; P.mockState(s); } };
    const mo = new MutationObserver(report);
    mo.observe(rs, { attributes: true, attributeFilter: ['hidden'] });
    mo.observe($('phases'), { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    mo.observe($('pause'), { childList: true, characterData: true, subtree: true });
    addEventListener('pagehide', () => P.mockState({ running: false }));
  }

  css(`.wbwrap{padding:14px 16px;border-top:1px solid var(--plane)}.wbwrap h3{font-size:18px;font-weight:500;margin:0 0 6px}
    .wb{position:relative;border:1px solid var(--line);background:light-dark(#fff,#1a1a19);touch-action:none}.wb canvas{display:block;width:100%;height:420px}
    .wb input{position:absolute;font:16px "Hanken Grotesk",system-ui,sans-serif;padding:2px 4px;border:1px solid var(--line);background:var(--bg);color:var(--ink);width:180px;min-height:0}
    .wbtools{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px;align-items:center}.wbtools .btn{min-height:40px;padding:4px 12px}.wbtools select{width:auto;min-height:40px;padding:4px 8px;font-size:15px}
    .voice{margin-top:8px;padding:8px 12px;border:2px solid var(--line);display:flex;gap:10px;align-items:center;flex-wrap:wrap}.voice b{font-weight:500}
    .gen{margin-top:10px}.gen li{margin:2px 0}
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
  // The board's size while it was last on screen: the round's end hides it before the sketch is saved.
  let size = { width: 0, height: 0 };
  const fit = () => { const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1; if (!r.width) return; size = { width: r.width, height: r.height }; cv.width = r.width * d; cv.height = r.height * d; ctx.setTransform(d, 0, 0, d, 0, 0); repaint(); };
  const repaint = () => { ctx.clearRect(0, 0, cv.width, cv.height); draw(ctx, cur ? [...shapes, cur] : shapes, ink()); };
  new ResizeObserver(fit).observe(cv);
  const at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const segDist = ([px, py], [x1, y1], [x2, y2]) => { const dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / L)) : 0; return Math.hypot(px - x1 - t * dx, py - y1 - t * dy); };
  // What is under a point, topmost first.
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
    if (tool === 'move') { const s = hit(p); if (s) { snap(); drag = { s, last: p, moved: 0 }; } return; }
    cur = tool === 'pen' ? { t: 'pen', p: [p] } : { t: tool, a: p, b: p };
  });
  cv.addEventListener('pointermove', e => {
    const p = at(e);
    if (drag) { moveBy(drag.s, p[0] - drag.last[0], p[1] - drag.last[1]); drag.moved += Math.hypot(p[0] - drag.last[0], p[1] - drag.last[1]); drag.last = p; repaint(); return; }
    if (!cur) return; if (cur.t === 'pen') cur.p.push(p); else cur.b = p; repaint();
  });
  const end = () => {
    if (drag) { const d = drag; drag = null; if (d.moved < 4) { undo.pop(); if (d.s.t === 'text' || d.s.t === 'stamp') editText(d.s.a, d.s); } return; }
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
    if (b.dataset.act === 'save') { const pic = await sketch(); if (!pic) return toast('Draw something first'); P.saveImage(`Loopwise sketch ${R.stamp()}.png`, pic); }
  });
  // The saved sketch: black on white whatever the theme, so it reads anywhere.
  const sketch = () => new Promise(res => {
    if (!shapes.length) return res(null);
    const r = cv.getBoundingClientRect().width ? cv.getBoundingClientRect() : size, out = document.createElement('canvas'), k = 2;
    if (!r.width) return res(null);
    out.width = r.width * k; out.height = r.height * k;
    const c = out.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, out.width, out.height);
    draw(c, shapes, '#111', k); out.toBlob(res, 'image/png');
  });

  // ---- AI interviewer ---------------------------------------------------------------------
  const company = () => $('co').value || 'a top technology company';
  const clip = (s, n) => (s || '').length > n ? s.slice(0, n) + '\n[cut for length]' : (s || '');
  const tail = (s, n) => (s || '').length > n ? '[earlier part cut]\n' + s.slice(-n) : (s || '');
  let roundCo = '', rec = null;
  async function aiFollowup(st) {
    const pic = !$('wbTool').hidden && shapes.length ? await R.b64(await sketch()) : '';
    const said = rec?.text() || '';
    const r = await AI.ask({
      effort: 'low', maxTokens: 4000, image: pic,
      system: `You are an experienced interviewer at ${roundCo || 'a top technology company'} running a ${st.modeName} interview. Ask ONE follow-up question, the way a real interviewer interrupts at this point in the round: specific to this problem and to what the candidate has said and produced so far, probing their reasoning, an edge case, a trade-off, failure or scale. Never give hints or the answer, and never repeat an earlier follow-up. Reply with the question only, at most 35 words, no preamble.`,
      user: [`Phase: ${st.phase} (${Math.round(st.elapsed / 60)} minutes in; phases: ${st.phases.join(' → ')})`, `Question: ${st.question}`, st.details && `Details: ${st.details}`,
        `What a strong answer covers (for you only): ${st.answerKey}`, st.followups.length && `Follow-ups already asked: ${st.followups.join(' | ')}`,
        st.hints.length && `Hints already given: ${st.hints.join(' | ')}`, st.code?.trim() && `The candidate's code so far (${st.lang}):\n${clip(st.code, 12000)}`,
        said && `What the candidate has said so far (live speech recognition, may have errors):\n${tail(said, 6000)}`,
        pic && "The candidate's whiteboard sketch is attached."].filter(Boolean).join('\n\n'),
    });
    if (!r.ok) { toast(r.text + ' Using a built-in follow-up.', 3500); return ''; }
    return r.text.replace(/^["“]|["”]$/g, '');
  }
  async function aiFeedback(rec) {
    const st = rec.state || {}, t = rec.transcript?.text || rec.live?.text;
    const ticks = rec.ticks || null, rub = st.rubric || [];
    const pic = rec.sketch ? await R.b64(rec.sketch) : '';
    return AI.ask({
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
  R.aiBox = r => r.ai ? `<div class="aifb"><p class="small mute" style="margin:0 0 6px">Feedback from ${esc(r.ai.by || 'Claude')}, ${new Date(r.ai.at).toLocaleDateString()}</p>${AI.md(r.ai.text)}
      <button class="btn" type="button" data-ai="${esc(r.id)}" style="margin-top:6px">Ask again${r.transcript?.text && !r.ai.transcript ? ', with the transcript' : ''}</button></div>`
    : AI?.configured() ? `<button class="btn" type="button" data-ai="${esc(r.id)}" style="margin-top:8px">Feedback from the AI interviewer</button>${r.blob && !r.transcript && !r.live ? `<span class="small mute"> ${P.transcribeFile ? 'Make the transcript first' : 'Record with a live transcript'} so ${esc(AI.name())} can judge what you said.</span>` : ''}` : '';
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-ai]'); if (!b) return;
    const r = await R.getRec(b.dataset.ai); if (!r) return;
    const boxes = () => document.querySelectorAll(`[data-aibox="${CSS.escape(r.id)}"]`);
    boxes().forEach(x => { x.innerHTML = `<p class="small mute" style="margin-top:8px">${esc(AI.name())} is reading the round… this takes up to a minute.</p>`; });
    if (!r.ticks && !$('scoreSec').hidden) r.ticks = [...$('rub').querySelectorAll('input:checked')].map(x => +x.dataset.r);
    const res = await aiFeedback(r);
    if (res.ok) { r.ai = { text: res.text, at: Date.now(), by: AI.name(), transcript: !!r.transcript?.text }; await R.putRec(r); }
    boxes().forEach(x => { x.innerHTML = res.ok ? R.aiBox(r) : `<p class="small">${esc(res.text)}</p>${R.aiBox(r)}`; });
  });

  // ---- setup screen: recording, voice, the AI, new practice -----------------------------------
  const canVoice = P.canSpeak && P.canLive && R.canRecord;
  $('modeNote').insertAdjacentHTML('afterend', (R.canRecord ? `<label class="check" style="margin-top:10px"><input type="checkbox" id="mrec">
    <span>Record audio of this round. Phase changes, follow-ups and hints are marked on the recording, so you can jump to them.</span></label>${R.liveToggle()}` : '') +
    (canVoice ? `<label class="check" style="margin-top:8px"><input type="checkbox" id="mvoice"${localStorage.getItem(VOICE) === '1' ? ' checked' : ''}>
    <span>Voice interview: the interviewer reads the question and follow-ups aloud, listens to you, and asks the next follow-up when you pause. Records the round with a live transcript. Use headphones, so it doesn't hear itself.</span></label>` : ''));
  $('mvoice')?.addEventListener('change', e => localStorage.setItem(VOICE, e.target.checked ? '1' : '0'));
  if (AI) {
    $('againNote').insertAdjacentHTML('afterend', '<details class="ai" id="aiSet"></details><div id="genBox"></div>');
    const drawAi = () => {
      AI.settings($('aiSet'), { uses: 'An AI (Claude, or Gemini or Groq with a free key) can play the interviewer: follow-ups that react to what you say, your code and your whiteboard, and written feedback after the round. It can also write new practice for your weak spots.',
        toggleKey: AI_PREF, toggleText: 'The AI asks the follow-ups in the rounds you start, based on the question, what you say, your code and your whiteboard. After a round, the score screen has a button for its feedback.', onChange: drawAi });
      drawGen();
    };
    drawAi();
  }

  // ---- new practice for weak spots --------------------------------------------------------
  function drawGen() {
    const g = LW.read(GEN, { drills: [], design: [] });
    if (!AI.configured()) { $('genBox').innerHTML = ''; return; }
    $('genBox').innerHTML = `<div class="gen"><button class="btn" type="button" id="genGo">New practice for my weak spots</button>
      <span class="small mute">${g.drills.length || g.design.length ? ` You have ${LW.plural(g.drills.length, 'coding problem')} and ${LW.plural(g.design.length, 'design question')} from the AI in the question pool.` : ` ${esc(AI.name())} writes 3 coding problems, with tests, and 2 design questions aimed at where you score lowest.`}</span>
      ${g.drills.length || g.design.length ? ` <button class="btn" type="button" id="genClear">Remove them</button>` : ''}<div id="genOut"></div></div>`;
    $('genGo').onclick = generate;
    if ($('genClear')) $('genClear').onclick = e => { const b = e.target; if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Remove all the AI\'s questions?'; return; } localStorage.removeItem(GEN); location.reload(); };
  }
  // Run a reference solution on the tests in a worker, with a time limit.
  const runRef = (code, fn, argsList) => new Promise(res => {
    const src = `onmessage=e=>{let f;try{f=new Function(e.data.code+'\\n;return '+e.data.fn)()}catch(err){postMessage({error:String(err)});return}
      postMessage({outs:e.data.args.map(a=>{try{return JSON.stringify(f(...JSON.parse(JSON.stringify(a))))}catch(err){return null}})})}`;
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    const t = setTimeout(() => { w.terminate(); res({ error: 'timeout' }); }, 4000);
    w.onmessage = e => { clearTimeout(t); w.terminate(); res(e.data); };
    w.postMessage({ code, fn, args: argsList });
  });
  async function generate() {
    const B = window.LW_BANK, out = $('genOut');
    const pats = Object.fromEntries(B.dsa.patterns.map(p => [p.id, p.name]));
    const weak = LW.weakPatterns().slice(0, 4).map(w => `${pats[w.id] || w.id} (clean on ${Math.round(w.rate * 100)}% of ${w.n} attempts)`);
    const mocks = LW.read('lw-mock-v1', []).filter(m => m.mode === 'coding' || m.mode === 'design').slice(0, 12).map(m => `${m.mode}: ${m.q || ''} scored ${m.score}/${m.of}`);
    const g = LW.read(GEN, { drills: [], design: [] });
    out.innerHTML = `<p class="small mute">${esc(AI.name())} is writing your practice… this takes a minute or two.</p>`;
    const r = await AI.ask({
      effort: 'medium', maxTokens: 32000,
      schema: { type: 'object', additionalProperties: false, required: ['drills', 'design'], properties: {
        drills: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['prompt', 'pattern', 'why', 'trap', 'fn', 'sig', 'spec', 'reference', 'tests'], properties: {
          prompt: { type: 'string', description: 'The problem in plain words, as a real interviewer would pose it: a realistic scenario, with input sizes. Never name the pattern.' },
          pattern: { type: 'string', enum: Object.keys(pats) },
          why: { type: 'string', description: 'Why this pattern fits: the clues in the wording, one or two sentences.' },
          trap: { type: 'string', description: 'The tempting wrong approach, one sentence.' },
          fn: { type: 'string', description: 'The JavaScript function name the candidate writes.' },
          sig: { type: 'string', description: 'The call signature, like maxProfit(prices, fee).' },
          spec: { type: 'string', description: 'Exact input and output format, and edge-case rules, so the tests are unambiguous.' },
          reference: { type: 'string', description: 'A correct, efficient JavaScript solution defining the function fn. No imports.' },
          tests: { type: 'array', description: '6 to 8 test cases, including edge cases.', items: { type: 'object', additionalProperties: false, required: ['args', 'out'], properties: {
            args: { type: 'string', description: 'The arguments as a JSON array, e.g. [[1,2,3], 4].' }, out: { type: 'string', description: 'The expected return value as JSON.' } } } },
        } } },
        design: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'focus'], properties: {
          name: { type: 'string', description: 'What to design, a few words, e.g. "A ride-hailing surge pricing service".' },
          focus: { type: 'string', description: 'What a strong answer covers, as a comma-separated list of specifics.' } } } },
      } },
      system: 'You write interview practice for a software engineer preparing for big-tech coding and system design interviews. Coding problems must have a single correct answer for every test (return values compared as JSON; avoid ties in ordering unless the spec fixes the order), and must be solvable in 20 to 35 minutes.',
      user: [`Write exactly 3 coding problems and 2 system design questions aimed at this candidate's weak spots${LW.focus() ? `, in the style of ${LW.focus()}` : ''}.`,
        weak.length ? `Weakest patterns from their problem log: ${weak.join('; ')}.` : 'They have not logged problems yet: pick patterns candidates commonly find hard (DP, graphs, monotonic stack, intervals).',
        mocks.length && `Recent mock rounds: ${mocks.join('; ')}.`,
        `Do not repeat these existing problems: ${[...B.dsa.drills, ...(window.LW_EXTRA_DRILLS || []), ...g.drills].map(d => d.prompt.slice(0, 60)).join(' | ')}`,
        `Existing design questions to avoid: ${[...B.design.questions, ...g.design].map(q => q.name).join(', ')}`].filter(Boolean).join('\n\n'),
    });
    if (!r.ok) { out.innerHTML = `<p class="small">${esc(r.text)}</p>`; return; }
    // Keep a problem only where the AI's own reference solution passes its own tests.
    const kept = [], dropped = [];
    for (const d of r.data.drills || []) {
      let tests;
      try { tests = d.tests.map(t => ({ args: JSON.parse(t.args), out: JSON.parse(t.out) })); } catch (e) { dropped.push(d.fn); continue; }
      const res = await runRef(d.reference, d.fn, tests.map(t => t.args));
      const good = res.outs ? tests.filter((t, i) => res.outs[i] === JSON.stringify(t.out)) : [];
      if (good.length >= 4 && good.length >= tests.length - 1) kept.push({ prompt: d.prompt, pattern: d.pattern, why: d.why, trap: d.trap, gen: Date.now(), test: { fn: d.fn, sig: d.sig, spec: d.spec, tests: good } });
      else dropped.push(d.fn);
    }
    const design = (r.data.design || []).map(q => ({ name: q.name, focus: q.focus, companies: LW.focus() ? [LW.focus()] : [], level: '', gen: Date.now() }));
    LW.write(GEN, { drills: [...g.drills, ...kept], design: [...g.design, ...design] });
    out.innerHTML = `<div class="aifb"><p style="margin:0">Added to your question pool${kept.length ? `, picked first in coding rounds (${kept.map(d => esc(pats[d.pattern] || d.pattern)).join(', ')})` : ''}:</p>
      <ul>${kept.map(d => `<li>${esc(d.prompt)}</li>`).join('')}${design.map(q => `<li>Design: ${esc(q.name)}</li>`).join('')}</ul>
      ${dropped.length ? `<p class="small mute">Left out ${LW.plural(dropped.length, 'problem')} whose tests did not match the AI's own solution.</p>` : ''}
      <p class="small mute">Reload the page to use them.</p><button class="btn" type="button" onclick="location.reload()">Reload</button></div>`;
  }

  // ---- voice interview ---------------------------------------------------------------------
  let voice = null;
  function voiceStart() {
    const box = Object.assign(document.createElement('div'), { className: 'voice', id: 'voiceBar' });
    box.innerHTML = '<b id="vState">Interviewer speaking…</b><button class="btn" type="button" id="vDone">I\'m done: next question</button><button class="btn" type="button" id="vRepeat">Repeat</button>';
    $('fu').before(box);
    voice = { speaking: false, lastText: '', lastAt: Date.now(), words: 0, timer: null, said: 0 };
    const state = t => { $('vState').textContent = t; };
    const say = text => {
      voice.speaking = true; state('Interviewer speaking…'); voice.last = text;
      P.speak(text, { onend: () => { voice.speaking = false; voice.lastAt = Date.now(); voice.words = 0; state('Listening…'); } });
    };
    voice.say = say;
    $('vRepeat').onclick = () => voice.last && say(voice.last);
    $('vDone').onclick = () => $('fuBtn').click();
    // When you pause for 5 seconds after saying a fair amount, the interviewer follows up.
    voice.timer = setInterval(() => {
      if (!voice || voice.speaking || rs.hidden) return;
      const idle = (Date.now() - voice.lastAt) / 1000;
      if (voice.words >= 40 && idle >= 5) { voice.words = 0; voice.lastAt = Date.now(); $('fuBtn').click(); }
    }, 1000);
    setTimeout(() => say(($('qText').innerText + ' ' + ($('qMore').innerText || '')).trim().slice(0, 900)), 300);
  }
  const voiceHeard = u => {
    if (!voice || voice.speaking) return;
    const n = (u.text || '').split(/\s+/).filter(Boolean).length;
    if (n !== voice.said) { voice.words += Math.max(0, n - voice.said); voice.said = n; voice.lastAt = Date.now(); }
    else if (u.partial) voice.lastAt = Date.now();
  };
  function voiceStop() { if (!voice) return; clearInterval(voice.timer); P.stopSpeaking(); $('voiceBar')?.remove(); voice = null; }

  // ---- a round: recording with markers, code, sketch -------------------------------------------
  $('answer').insertAdjacentHTML('beforebegin', '<div id="mockNow"></div>');
  $('fu').insertAdjacentHTML('beforebegin', '<div class="live" id="mLive" hidden aria-live="off"></div>');
  $('hist').closest('.wrap').insertAdjacentHTML('beforeend', '<div class="recs"><h3>Your rounds: recordings, code and sketches</h3><div id="recList"></div></div>');
  const list = $('recList');
  const shareBtn = r => r.score != null ? `<button class="btn" type="button" data-share="${esc(r.id)}" style="margin-top:8px">Share as an image</button>` : '';
  async function redraw() {
    (list.urls || []).forEach(u => URL.revokeObjectURL(u)); list.urls = [];
    const recs = await R.listRecs('mock');
    list.innerHTML = recs.length ? recs.map(r => `<div class="rec"><div><b>${esc(r.title)}</b>${r.score != null ? `<span class="score">${r.score} of ${r.of}</span>` : ''}<div class="small mute">${new Date(r.at).toLocaleString()}${r.secs ? ' · ' + R.fmt(r.secs) : ''}</div>${R.recBody(list, r)}${shareBtn(r)}</div>
      <button class="btn" type="button" data-del="${esc(r.id)}">Delete</button></div>`).join('')
      : '<p class="small mute">Code you write, sketches you draw and recordings you make during a round are kept here, with a button to share each scored round as an image.</p>';
  }
  R.wireDelete(list, redraw); redraw();

  // Marks keep their clock time; they become offsets into the recording when the round ends,
  // so a hint taken while the microphone is still starting is kept.
  let marks = [], current = null;
  const mark = (label, kind) => marks.push({ at: Date.now(), label, ...(kind ? { kind } : {}) });
  addEventListener('lw-mock', async e => {
    const d = e.detail;
    if (d.type === 'start') {
      shapes = []; undo = []; marks = []; current = null; mark(window.LWMock.state()?.phase || 'Start'); $('mockNow').innerHTML = ''; roundCo = $('co').value; $('mLive').innerHTML = ''; $('mLive').hidden = true;
      $('wbTool').hidden = !['design', 'ood', 'deepdive', 'loop'].includes(d.mode); setTool('pen'); fit();
      window.LWMock.source = aiOn() ? aiFollowup : null;
      const wantVoice = $('mvoice')?.checked;
      if (($('mrec')?.checked || wantVoice) && !rec) {
        const view = R.liveView($('mLive'));
        try {
          rec = await R.record({ live: wantVoice || R.liveWanted(), onText: u => { view(u); voiceHeard(u); } });
          toast(wantVoice ? 'Voice interview: listen, then answer aloud' : 'Recording this round');
        } catch (err) { R.micError(err); }
      }
      if (wantVoice && rec) voiceStart();
    } else if (d.type === 'phase') mark(d.name);
    else if (d.type === 'followup') { mark('Follow-up: ' + d.text, 'fu'); voice?.say(d.text); }
    else if (d.type === 'hint') mark('Hint: ' + d.text, 'hint');
    else if (d.type === 'end') {
      window.LWMock.source = null; voiceStop(); $('mLive').hidden = true;
      const st = window.LWMock.state(), pic = await sketch();
      let audio = null, t0 = 0;
      if (rec) { const r = rec; rec = null; t0 = r.t0; audio = await r.stop(); }
      const code = st?.code?.trim() ? st.code : '';
      const r = { id: 'r' + Date.now(), kind: 'mock', at: Date.now(), title: $('rTitle').textContent + ' · ' + (st?.question || '').slice(0, 80), code, sketch: pic,
        blob: audio?.blob || null, secs: audio?.secs || 0, marks: audio ? marks.map(m => ({ t: Math.max(0, Math.round((m.at - t0) / 1000)), label: m.label, ...(m.kind ? { kind: m.kind } : {}) })) : [], live: audio?.live || null, state: st, mode: st?.mode, company: roundCo };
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
  addEventListener('pagehide', () => { if (rec) rec.stop(); voiceStop(); });

  // ---- share a round as an image -------------------------------------------------------------
  // A 1080-wide card: the round, the score, pacing, the rubric, the AI's verdict and the sketch.
  async function card(r) {
    const W = 1080, PAD = 64, c = document.createElement('canvas'), x = c.getContext('2d');
    const st = r.state || {}, rub = st.rubric || [], ticks = r.ticks || [], phases = r.phases || [];
    const img = r.sketch ? await createImageBitmap(r.sketch).catch(() => null) : null;
    const verdict = (r.ai?.text || '').split('\n').map(s => s.replace(/[#*]/g, '').trim()).find(s => /hire/i.test(s)) || '';
    const wrap = (text, font, max) => { x.font = font; const out = []; let line = ''; for (const w of String(text).split(/\s+/)) { const t = line ? line + ' ' + w : w; if (x.measureText(t).width > max && line) { out.push(line); line = w; } else line = t; } if (line) out.push(line); return out; };
    const F = s => `${s} "Hanken Grotesk", system-ui, sans-serif`;
    const qLines = wrap(st.question || r.title, F('500 34px'), W - PAD * 2).slice(0, 4);
    const rubLines = rub.slice(0, 8);
    const imgH = img ? Math.min(420, (W - PAD * 2) * img.height / img.width) : 0;
    const H = 200 + qLines.length * 44 + 190 + (phases.length ? 60 + phases.length * 40 : 0) + (rubLines.length ? 50 + rubLines.length * 38 : 0) + (verdict ? 110 : 0) + (img ? imgH + 40 : 0) + 90;
    c.width = W; c.height = H;
    x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.fillStyle = '#111'; x.fillRect(0, 0, W, 14);
    let y = 90;
    x.fillStyle = '#5a5a57'; x.font = F('500 26px'); x.fillText(`Mock interview · ${st.modeName || ''}${r.company ? ' · ' + r.company : ''} · ${new Date(r.at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`, PAD, y);
    y += 70; x.fillStyle = '#111'; x.font = F('500 34px'); qLines.forEach(l => { x.fillText(l, PAD, y); y += 44; });
    y += 30; const pct = r.of ? Math.round(r.score / r.of * 100) : 0;
    x.fillStyle = '#ffe600'; x.fillRect(PAD, y, 300, 130); x.strokeStyle = '#111'; x.lineWidth = 3; x.strokeRect(PAD, y, 300, 130);
    x.fillStyle = '#111'; x.font = F('500 84px'); x.fillText(pct + '%', PAD + 24, y + 96);
    x.font = F('26px'); x.fillText(`${r.score} of ${r.of} on the rubric`, PAD + 340, y + 56); x.fillStyle = '#5a5a57'; x.fillText(r.secs ? `Recorded ${R.fmt(r.secs)}` : '', PAD + 340, y + 96);
    y += 190;
    if (phases.length) {
      x.fillStyle = '#111'; x.font = F('500 28px'); x.fillText('Pacing: planned and actual minutes', PAD, y); y += 24;
      const max = Math.max(...phases.map(p => Math.max(p.plan || 0, p.act || 0)), 1), bw = W - PAD * 2 - 300 - 130;
      phases.forEach(p => {
        y += 40; x.font = F('24px'); x.fillStyle = '#111'; x.fillText(p.n.slice(0, 22), PAD, y);
        x.fillStyle = '#d8d8d4'; x.fillRect(PAD + 300, y - 20, bw * (p.plan || 0) / max, 10);
        x.fillStyle = (p.act || 0) > (p.plan || 0) * 1.3 ? '#a3141c' : '#111'; x.fillRect(PAD + 300, y - 6, bw * (p.act || 0) / max, 10);
        x.fillStyle = '#5a5a57'; x.font = F('20px'); x.fillText(`${p.plan} → ${p.act ?? '?'}`, W - PAD - 70, y);
      });
      y += 36;
    }
    if (rubLines.length) {
      x.fillStyle = '#111'; x.font = F('500 28px'); x.fillText('Rubric', PAD, y + 10); y += 20;
      rubLines.forEach((t, i) => { y += 38; const ok = ticks.includes(i); x.fillStyle = ok ? '#1d6b2f' : '#a3141c'; x.font = F('500 24px'); x.fillText(ok ? '✓' : '✗', PAD, y); x.fillStyle = '#111'; x.font = F('24px'); x.fillText(wrap(t, F('24px'), W - PAD * 2 - 40)[0], PAD + 36, y); });
      y += 40;
    }
    if (verdict) {
      x.fillStyle = '#efefec'; x.fillRect(PAD, y, W - PAD * 2, 84); x.fillStyle = '#ffe600'; x.fillRect(PAD, y, 8, 84);
      x.fillStyle = '#111'; x.font = F('24px'); wrap((r.ai?.by || 'Claude') + ': ' + verdict, F('24px'), W - PAD * 2 - 40).slice(0, 2).forEach((l, i) => x.fillText(l, PAD + 24, y + 34 + i * 30)); y += 110;
    }
    if (img) { x.drawImage(img, PAD, y, W - PAD * 2, imgH); x.strokeStyle = '#d8d8d4'; x.lineWidth = 2; x.strokeRect(PAD, y, W - PAD * 2, imgH); y += imgH + 40; }
    x.fillStyle = '#5a5a57'; x.font = F('22px'); x.fillText('Practised with Loopwise · loopwise-prep.vercel.app', PAD, H - 40);
    return new Promise(res => c.toBlob(res, 'image/png'));
  }
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-share]'); if (!b) return;
    const r = await R.getRec(b.dataset.share); if (!r) return;
    const pic = await card(r);
    P.shareImage(`Loopwise mock round ${R.stamp()}.png`, pic, `My ${r.state?.modeName || 'mock'} interview round: ${r.score} of ${r.of}.`);
  });
})();
