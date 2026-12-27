// Practice tools, on the flashcards, behavioural and mock interview pages (after lw.js and ai.js):
// - recordings, kept in this browser (IndexedDB); in the app also copied to the backup folder
// - speaking habits for any recording: talking time and long silences measured from the audio,
//   fillers and pace from the transcript (live while you record, or made afterwards in the app)
// - flashcards: read aloud, Explain with the AI, "?start", side by side on wide screens
// - behavioural: record an answer against the timer, score each recording, "?practice"
// - the focus company is preselected
(() => {
  const LW = window.LW; if (!LW) return;
  const { esc, toast, P } = LW;
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const page = location.pathname.replace(/index\.html$/, '');
  const fmt = s => Math.floor(s / 60) + ':' + String(Math.round(s) % 60).padStart(2, '0');
  const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
  const css = t => document.head.append(Object.assign(document.createElement('style'), { textContent: t }));
  css(`.recs{margin-top:18px}.recs h3{font-size:20px;font-weight:500;margin:0 0 6px}
    .rec{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:start;border-top:1px solid var(--plane);padding:10px 0}
    .rec b{font-weight:500}.rec audio{width:100%;margin-top:6px;height:40px}
    .rec pre{background:var(--soft);padding:10px 12px;overflow-x:auto;font:13px/1.5 ui-monospace,monospace;margin:6px 0 0;max-height:320px}
    .rec img{display:block;max-width:100%;border:1px solid var(--plane);margin-top:6px;background:#fff}
    .rec details{margin-top:6px;font-size:14px}.rec details label{display:flex;gap:8px;align-items:flex-start;padding:3px 0}
    .score{display:inline-block;font-size:13px;padding:0 6px;border:1px solid var(--line);margin-left:6px}
    .btn.recording{background:var(--bad,#a3141c);color:#fff;border-color:transparent}
    .btn[aria-pressed=true]{background:var(--ink);color:var(--bg)}
    .marks{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.chip{border:1px solid var(--line);background:var(--bg);color:var(--ink);font:inherit;font-size:13px;padding:4px 8px;min-height:32px;cursor:pointer}
    .chip.fu{border-color:#111;background:var(--y);color:#111}.chip.hint{border-style:dashed}.chip.quiet{color:var(--mute)}
    .speak{margin-top:10px}.speak .stats{grid-template-columns:repeat(auto-fit,minmax(120px,1fr))}.speak .stat{padding:10px 12px}.speak .stat b{font-size:26px}
    .speak .stat.warn b{color:var(--bad)}.speak .tips{margin:8px 0 0;padding-left:18px}.transcript{white-space:pre-wrap;max-width:none}
    .live{margin-top:8px;padding:8px 12px;border-left:4px solid var(--plane);background:var(--soft);font-size:15px;max-height:9em;overflow-y:auto}.live i{color:var(--mute)}
    .check{display:flex;gap:10px;align-items:flex-start;cursor:pointer}.check input{width:20px;height:20px;margin-top:3px;flex:none}`);

  // ---- recordings ------------------------------------------------------------------------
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
    if (r.blob && P.keepRecording) {
      r.copy = `Loopwise recording ${stamp()} ${r.kind === 'beh' ? 'answer' : 'mock'} ${r.title.replace(/[^\w ,.-]+/g, '').slice(0, 50).trim()}.webm`;
      await P.keepRecording(r.copy, r.blob);
    }
    await putRec(r);
  }
  async function delRec(id) { const r = await getRec(id); if (r?.copy) P.dropRecording?.(r.copy); await store('readwrite', s => s.delete(id)); }

  // Record from the microphone. live: also make a live transcript (onText gets each update).
  async function record({ live = false, onText } = {}) {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mr = new MediaRecorder(stream), chunks = [], t0 = Date.now(), said = [];
    mr.ondataavailable = e => e.data.size && chunks.push(e.data);
    mr.start(1000);
    let lv = null, partial = '';
    if (live && P.canLive) {
      try {
        lv = await P.liveStart(stream, u => {
          if (u.error) { toast(u.error, 3500); return; }
          if (u.final) said.push({ t: Math.round((Date.now() - t0) / 1000), s: u.final });
          partial = u.partial || '';
          onText?.({ text: said.map(x => x.s).join(' '), partial, said });
        });
      } catch (e) { toast(e.message, 3500); }
    }
    return {
      t0, said,
      text: () => said.map(x => x.s).join(' '),
      stop: () => new Promise(res => {
        lv?.stop();
        mr.onstop = () => { stream.getTracks().forEach(t => t.stop()); res({ blob: new Blob(chunks, { type: mr.mimeType || 'audio/webm' }), secs: Math.round((Date.now() - t0) / 1000), live: said.length ? { text: said.map(x => x.s).join(' '), said } : null }); };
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
  // Phase changes, follow-ups and hints during a mock round, as chips that jump the audio there.
  const markChips = r => r.blob && r.marks?.length ? `<div class="marks" role="group" aria-label="Jump to a moment">${r.marks.map(m =>
    `<button type="button" class="chip${m.kind ? ' ' + m.kind : ''}" data-seek="${m.t}" title="${esc(m.label)}">${fmt(m.t)} ${esc(m.label.length > 34 ? m.label.slice(0, 33) + '…' : m.label)}</button>`).join('')}</div>` : '';
  const recBody = (box, r) => (r.blob ? `<audio controls preload="metadata" src="${url(box, r.blob)}"></audio>` : '') + markChips(r) +
    (r.code ? `<pre>${esc(r.code)}</pre>` : '') + (r.sketch ? `<img alt="Your design sketch" src="${url(box, r.sketch)}">` : '') +
    (r.blob ? `<div data-txbox="${esc(r.id)}">${speaking(r)}</div>` : '') +
    (r.kind === 'mock' ? `<div data-aibox="${esc(r.id)}">${LW.rec.aiBox ? LW.rec.aiBox(r) : ''}</div>` : '');

  // ---- speaking habits ---------------------------------------------------------------------
  // Talking time and long silences from the audio level: speech is anything well above the
  // room's noise floor. The same method as the app's transcriber.
  async function analyse(blob) {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    let buf;
    try { buf = await ctx.decodeAudioData(await blob.arrayBuffer()); } finally { ctx.close?.(); }
    const x = buf.getChannelData(0), rate = buf.sampleRate, F = Math.round(rate * 0.03), frames = Math.floor(x.length / F), secs = x.length / rate;
    if (!frames) return { secs, speechSecs: 0, talkRatio: 0, silences: [] };
    const db = new Float64Array(frames);
    for (let f = 0; f < frames; f++) { let s = 0; for (let k = f * F; k < (f + 1) * F; k++) s += x[k] * x[k]; db[f] = 10 * Math.log10(s / F + 1e-10); }
    const floor = [...db].sort((a, b) => a - b)[Math.floor(frames * 0.15)], thr = Math.max(floor + 10, -55);
    const sp = [...db].map(v => v > thr);
    let last = -1;
    for (let f = 0; f < frames; f++) { if (!sp[f]) continue; if (last >= 0 && f - last - 1 <= 10) for (let k = last + 1; k < f; k++) sp[k] = true; last = f; }
    const first = sp.indexOf(true), end = sp.lastIndexOf(true), silences = [];
    for (let f = first; first >= 0 && f <= end; f++) {
      if (sp[f]) continue;
      let g = f; while (g <= end && !sp[g]) g++;
      const len = (g - f) * 0.03; if (len >= 3) silences.push([Math.round(f * 0.3) / 10, Math.round(len * 10) / 10]);
      f = g;
    }
    const speechSecs = sp.filter(Boolean).length * 0.03;
    return { secs: Math.round(secs * 10) / 10, speechSecs: Math.round(speechSecs * 10) / 10, talkRatio: Math.round(speechSecs / secs * 100) / 100, silences };
  }
  async function transcribe(r) {
    if (P.transcribeFile) {
      const t = await P.transcribeFile(r.blob);
      if (!t.text && r.live?.text) { t.text = r.live.text; delete t.note; }
      return t;
    }
    const t = await analyse(r.blob);
    if (r.live?.text) t.text = r.live.text;
    else t.note = P.canLive ? 'No transcript: turn on “Live transcript” before you record, so the words are caught as you speak.' : 'No transcript: this browser has no speech recognition (Chrome and Edge have it). The numbers come from the audio.';
    return t;
  }
  const FILLERS = [['um', /\b(?:um+|umm+|erm+)\b/g], ['uh', /\b(?:uh+|er|ah)\b/g], ['like', /\b(?:so|and|but|was|is|just|it's|like),?\s+like\b/g],
    ['you know', /\byou know\b/g], ['basically', /\bbasically\b/g], ['actually', /\bactually\b/g], ['literally', /\bliterally\b/g],
    ['sort of / kind of', /\b(?:sort|kind) of\b/g], ['I mean', /\bi mean\b/g]];
  function speakingStats(t) {
    const text = (t.text || '').toLowerCase(), words = text ? text.split(/\s+/).filter(Boolean).length : 0, talkMin = (t.speechSecs || 0) / 60;
    const fillers = FILLERS.map(([k, re]) => [k, (text.match(re) || []).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
    const nFill = fillers.reduce((a, x) => a + x[1], 0);
    return { words, wpm: words && talkMin > 0.25 ? Math.round(words / talkMin) : null, fillers, perMin: talkMin > 0.25 ? nFill / talkMin : null };
  }
  function speaking(r) {
    const t = r.transcript;
    if (!t) return `<button class="btn" type="button" data-tx="${esc(r.id)}">${P.transcribeFile || r.live?.text ? 'Transcript and speaking habits' : 'Speaking habits'}</button>`;
    if (t.error) return `<p class="small">${esc(t.error)} <button class="btn" type="button" data-tx="${esc(r.id)}">Try again</button></p>`;
    const s = speakingStats(t), sil = t.silences || [], longest = sil.reduce((a, x) => Math.max(a, x[1]), 0);
    const tile = (v, l, warn) => `<div class="stat${warn ? ' warn' : ''}"><b>${v}</b><span>${l}</span></div>`;
    const tips = [];
    if (t.talkRatio < (r.kind === 'beh' ? 0.75 : 0.6)) tips.push(r.kind === 'beh' ? 'Long gaps in a behavioural answer sound unprepared: know your opening line.' : 'Narrate while you think: say what you are checking, even when stuck.');
    if (s.wpm && s.wpm > 175) tips.push('Fast: slow down at the key decision so it lands.');
    if (s.wpm && s.wpm < 110) tips.push('Slow: shorter sentences help more than talking faster.');
    if (s.perMin != null && s.perMin >= 3) tips.push('Fillers: pause silently instead. A one-second pause sounds confident.');
    if (longest >= 8) tips.push(`A ${Math.round(longest)}-second silence: say “let me think for a moment” so the interviewer isn't left guessing.`);
    return `<div class="speak"><div class="stats">${tile(Math.round(t.talkRatio * 100) + '%', 'of the time talking', tips.length && t.talkRatio < 0.6)}
      ${tile(s.wpm ?? '–', s.wpm ? 'words a minute' : 'words a minute (needs a transcript)', s.wpm && (s.wpm > 175 || s.wpm < 110))}
      ${tile(s.perMin == null ? '–' : s.perMin.toFixed(1), 'fillers a minute', s.perMin >= 3)}
      ${tile(sil.length, 'silences over 3 seconds', longest >= 8)}</div>
      ${sil.length ? `<div class="marks">${sil.slice(0, 12).map(([at, len]) => `<button type="button" class="chip quiet" data-seek="${at}">${fmt(at)} · ${Math.round(len)} s quiet</button>`).join('')}</div>` : ''}
      ${s.fillers.length ? `<p class="small">Fillers: ${s.fillers.map(([k, n]) => `${esc(k)} ${n}`).join(' · ')}. Speech recognition often leaves out “um” and “uh”, so the real count is likely higher.</p>` : ''}
      ${tips.length ? `<ul class="small tips">${tips.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${t.text ? `<details><summary>Transcript (${s.words} words)</summary><p class="small transcript">${esc(t.text)}</p></details>` : ''}
      ${t.note ? `<p class="small mute">${esc(t.note)}</p>` : ''}</div>`;
  }
  // Delegated: works in every recordings list on these pages.
  document.addEventListener('click', async e => {
    const seek = e.target.closest('[data-seek]');
    if (seek) { const a = seek.closest('.rec')?.querySelector('audio'); if (a) { a.currentTime = +seek.dataset.seek; a.play().catch(() => {}); } return; }
    const b = e.target.closest('[data-tx]'); if (!b) return;
    const r = await getRec(b.dataset.tx); if (!r?.blob) return;
    const box = b.closest('[data-txbox]');
    box.innerHTML = `<p class="small mute">${P.transcribeFile ? `Working on the transcript… this takes about as long as the recording${r.secs > 60 ? ` (${fmt(r.secs)})` : ''}. You can keep going meanwhile.` : 'Measuring…'}</p>`;
    try { r.transcript = await transcribe(r); } catch (err) { r.transcript = { error: err.message || 'Could not read this recording.' }; }
    if (!r.transcript.error) await putRec(r);
    document.querySelectorAll(`[data-txbox="${CSS.escape(r.id)}"]`).forEach(x => { x.innerHTML = speaking(r); });
  });
  // The live-transcript choice, shared by every page that records.
  const LIVE = 'lw-live-transcript';
  const liveWanted = () => P.canLive && localStorage.getItem(LIVE) === '1';
  const liveToggle = () => P.canLive ? `<label class="check" style="margin-top:8px"><input type="checkbox" data-live${liveWanted() ? ' checked' : ''}>
    <span>Live transcript while you record: see your words as you speak, and get fillers and pace afterwards.<br><span class="small mute">${esc(P.liveNote)}</span></span></label>` : '';
  document.addEventListener('change', e => { if (e.target.matches('[data-live]')) { localStorage.setItem(LIVE, e.target.checked ? '1' : '0'); document.querySelectorAll('[data-live]').forEach(x => { x.checked = e.target.checked; }); } });
  const liveView = box => u => { box.hidden = false; const last = u.text.split(/\s+/).slice(-60).join(' '); box.innerHTML = `${esc(last)} <i>${esc(u.partial || '')}</i>`; box.scrollTop = box.scrollHeight; };

  LW.rec = { canRecord, putRec, getRec, listRecs, saveRec, record, micError, wireDelete, recBody, b64, stamp, fmt, speaking, analyse, liveWanted, liveToggle, liveView, aiBox: null };

  // ---- flashcards ------------------------------------------------------------------------
  if ($('study') && $('stQ') && $('start')) {
    // Wide screens: today's session beside the deck list.
    css(`@media (min-width:1000px){main{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);align-items:start}main>section{min-height:100%}main .decks{grid-template-columns:1fr}}`);
    if (P.canSpeak) {
      $('more').insertAdjacentHTML('afterend', '<button class="btn" type="button" id="aloud" aria-pressed="false">Read aloud</button>');
      let aloud = localStorage.getItem('lw-practice-aloud') === '1';
      const paint = () => $('aloud').setAttribute('aria-pressed', aloud);
      paint();
      $('aloud').onclick = () => { aloud = !aloud; localStorage.setItem('lw-practice-aloud', aloud ? '1' : '0'); paint(); if (!aloud) P.stopSpeaking(); else readCard(); };
      const plain = html => { const d = document.createElement('div'); d.innerHTML = html; return d.innerText.replace(/\s+/g, ' ').trim(); };
      // The page replaces the card's text and toggles the answer; read whichever is showing.
      let lastQ = '', lastA = false;
      function readCard() {
        if (!aloud || $('study').hidden) return;
        const q = $('stQ'), a = $('stA'), showing = a && !a.hidden;
        if (q.innerHTML !== lastQ) { lastQ = q.innerHTML; lastA = false; P.speak(plain(q.innerHTML)); }
        else if (showing && !lastA) { lastA = true; P.speak(plain(a.innerHTML)); }
      }
      new MutationObserver(() => readCard()).observe($('study'), { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
      addEventListener('pagehide', () => P.stopSpeaking());
    }
    // Explain with the AI: under the answer, once it is showing.
    if (LW.AI) {
      $('grades').insertAdjacentHTML('afterend', '<div id="explain" hidden><div class="acts"><button class="btn" type="button" data-ex="why">Why? Ask the AI</button><button class="btn" type="button" data-ex="example">Give me an example</button></div><div id="exOut"></div></div>');
      $('decks').closest('.wrap').insertAdjacentHTML('beforeend', '<details class="ai" id="aiSet"></details>');
      const draw = () => { LW.AI.settings($('aiSet'), { title: 'AI explains cards', uses: 'An AI (Claude, or Gemini or Groq with a free key) can explain any card after you reveal it: why the answer is right, or a real example.', onChange: sync }); };
      let shown = '';
      const sync = () => {
        const a = $('stA'), on = LW.AI.configured() && a && !a.hidden && !$('study').hidden;
        $('explain').hidden = !on;
        if ($('stQ').innerHTML !== shown) { shown = $('stQ').innerHTML; $('exOut').innerHTML = ''; }
      };
      new MutationObserver(sync).observe($('study'), { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });
      $('explain').addEventListener('click', e => {
        const b = e.target.closest('[data-ex]'); if (!b) return;
        LW.AI.explain($('exOut'), { topic: $('stDeck').textContent, front: $('stQ').innerText, back: $('stA').innerText, kind: b.dataset.ex });
      });
      draw();
    }
    // The home screen shortcut and Quick Settings tile: start today's cards straight away.
    if (params.has('start')) {
      history.replaceState(null, '', location.pathname);
      setTimeout(() => { if (!$('start').disabled) $('start').click(); else toast('All done for today'); }, 150);
    }
  }

  // ---- behavioural practice: record, score ------------------------------------------------
  if ($('pstart') && $('pq')) {
    const f = LW.focus();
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
      $('prec').closest('.acts, div').insertAdjacentHTML('afterend', `${liveToggle()}<div class="live" id="pLive" hidden aria-live="off"></div>`);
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
        rec = null; $('prec').textContent = 'Record answer'; $('prec').classList.remove('recording'); $('pLive').hidden = true;
        const { blob, secs, live } = await r.stop();
        if (secs < 2) return;
        await saveRec({ id: 'r' + Date.now(), kind: 'beh', at: Date.now(), title: q, meta, secs, blob, live });
        redraw(); toast('Recording saved below: score it while it is fresh');
      };
      // Capture phase: save before the page swaps in the next question.
      document.addEventListener('click', e => { if (rec && e.target.closest('#pnext,#pstop')) stopSave(); }, true);
      $('prec').onclick = async () => {
        if (rec) { $('pstop').click(); return; }
        let r;
        $('pLive').innerHTML = '';
        try { r = await record({ live: liveWanted(), onText: liveView($('pLive')) }); } catch (e) { return micError(e); }
        $('pstart').click();   // starts the timer (and picks a question if none yet: that clicks Next)
        rec = r;
        $('prec').textContent = 'Stop and save'; $('prec').classList.add('recording');
      };
      addEventListener('pagehide', () => { if (rec) rec.stop(); });
    }
  }
})();
