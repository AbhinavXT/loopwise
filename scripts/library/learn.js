// Library: active learning, so what you read stays with you. Loaded after lib.js, whose
// state (lw-lib-v1) it shares through window.LWLib. build-library.py copies this file.
//
// - Recall checks: at the end of each section, hide it and say or write what you remember,
//   then look and grade yourself. Anything missed becomes a card in "Your recall gaps".
// - Blurt: on "Mark as read" (or any time), write down everything you remember from the page
//   while it is hidden, then check it with the AI or against the section list yourself.
//   Missed points and mistakes become cards.
// - Quiz cards: the AI writes specific question and fill-in-the-blank cards for the page.
// - Spaced re-reading: a page you have read comes back for review 3, 10, 30 and 90 days later
//   (on the Library index, the page itself and today's plan on the home page).
//
// State in lw-lib-v1: rc (recall grades per page and section), blurt (last blurt per page),
// qc (AI quiz cards per page), gaps (cards from misses), rv (review schedule per page).
// library/cards.js turns qc and gaps into flashcard decks.
(() => {
  const L = window.LWLib, LW = window.LW;
  if (!L || !LW) return;
  const { st, save } = L, esc = LW.esc;
  for (const f of ['rc', 'rv', 'blurt', 'qc', 'gaps']) st[f] = st[f] || {};
  const AI = LW.AI, ai = () => !!(AI && AI.configured()), aiName = () => (AI ? AI.name() : 'the AI');
  const today = () => LW.iso(), inDays = n => LW.iso(LW.addDays(new Date(), n));
  const STEPS = [3, 10, 30, 90];                       // days until each review
  const ORD = ['1st', '2nd', '3rd', '4th'];
  const nice = d => { const n = LW.daysTo(d); return n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `${new Date(d + 'T00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} (in ${n} days)`; };
  const clip = (s, n) => (s.length > n ? s.slice(0, n) + '\n[…cut]' : s);
  const paras = t => esc(t.trim()).replace(/\n{2,}/g, '\n').replace(/\n/g, '<br>');

  // ---- review schedule ------------------------------------------------------------------
  // Pages read before this existed come back a few a day, oldest first, not all at once.
  if (!st.rvInit) {
    Object.entries(st.read).sort((a, b) => (a[1] > b[1] ? 1 : -1)).forEach(([k, d], i) => {
      if (st.rv[k]) return;
      const due = LW.iso(LW.addDays(new Date(String(d).slice(0, 10) + 'T00:00'), STEPS[0]));
      st.rv[k] = { s: 0, due: due > today() ? due : inDays(Math.floor(i / 3)), at: Date.now() };
    });
    st.rvInit = 1; save();
  }
  const dueReviews = () => Object.entries(st.rv).filter(([k, r]) => r.due && r.due <= today() && st.read[k]).sort((a, b) => (a[1].due > b[1].due ? 1 : -1));
  function reviewed(key) {
    const r = st.rv[key] || { s: 0 }, s = Math.min(STEPS.length, (r.s || 0) + 1);
    st.rv[key] = { ...r, s, due: s < STEPS.length ? inDays(STEPS[s]) : null, last: today(), at: Date.now() };
    save(); LW.markActive();
    return st.rv[key];
  }

  // ---- cards from misses ------------------------------------------------------------------
  function addGap(id, page, title, front, back) {
    st.gaps[id] = { page, f: `<span class="trap">${esc(title)}</span><br>${front}`, b: back, at: Date.now() };
  }

  const css = `.rc{margin:18px 0 6px;padding:10px 12px;border:1px dashed var(--plane);font-size:15px}.rc .note{display:block}
    .rc button,.lk button{font:inherit;font-size:14px;min-height:40px;padding:4px 12px;border:1px solid var(--ink);background:var(--bg);color:var(--ink);cursor:pointer;margin:6px 6px 0 0}
    .rc button.pri,.lk button.pri{background:var(--y);color:#111;border-color:#111}
    .rc textarea,.lk textarea{display:block;width:100%;min-height:90px;font:inherit;font-size:16px;padding:10px 12px;border:1px solid var(--ink);background:var(--bg);color:var(--ink);margin-top:6px;resize:vertical}
    .rc.on{border:2px solid var(--ink);background:var(--soft)}.rc-hid{filter:blur(9px);user-select:none;pointer-events:none;transition:filter .2s}
    main.doc.blurring{filter:blur(10px);user-select:none;pointer-events:none}
    .lk{margin:12px auto 8px;padding-block:14px;border-top:3px solid var(--ink)}.lk h2{font-size:24px;margin:0 0 6px}.lk p{margin:6px 0}
    .lk label.ck{display:flex;gap:10px;align-items:flex-start;padding:6px 0;border-bottom:1px solid var(--soft);font-size:15px}.lk label.ck input{margin-top:5px;width:20px;height:20px}
    .lk .res{margin-top:10px;padding:10px 14px;border-left:4px solid var(--y);background:var(--soft)}.lk .res h4{margin:10px 0 2px;font-size:16px;font-weight:500}.lk .res h4:first-child{margin-top:0}
    .lk .res ul{margin:4px 0;padding-left:20px}.lk .res li{font-size:15px}
    .lk .ai{margin-top:14px;border:1px solid var(--plane);padding:8px 12px}.lk .ai summary{cursor:pointer;font-weight:500}.lk .small{font-size:14px}.lk .mute{color:var(--mute)}
    .lk label.f{display:block;margin-top:8px;font-size:14px}.lk .ai input,.lk .ai select{display:block;width:100%;font:inherit;font-size:16px;padding:8px 10px;border:1px solid var(--ink);background:var(--bg);color:var(--ink)}
    .rvban{margin:12px 0 0;padding:12px 14px;border:2px solid #111;background:var(--y);color:#111}.rvban p{margin:0 0 4px}.rvban button{font:inherit;font-size:14px;min-height:40px;padding:4px 12px;border:1px solid #111;background:#fff;color:#111;cursor:pointer;margin:6px 6px 0 0}
    .due{border:2px solid var(--ink);padding:10px 14px;margin:8px 0}.due h2{font-size:20px;margin:0 0 4px}.due ul{list-style:none;padding:0;margin:0}.due li a{display:block;padding:6px 0;text-decoration:none;border-bottom:1px solid var(--soft)}`;
  document.head.append(Object.assign(document.createElement('style'), { textContent: css }));

  const btn = document.getElementById('readbtn');
  if (btn) article(btn.dataset.page); else index();

  function article(key) {
    const title = document.title, doc = document.querySelector('main.doc');
    const pageText = () => doc.innerText.replace(/\n{3,}/g, '\n\n').trim();
    const sections = sectionsOf(doc);

    // Settings: recall checks on or off, in the Aa panel.
    const aa = document.getElementById('aa');
    if (aa) {
      aa.insertAdjacentHTML('beforeend', '<div>Recall checks <button type="button" data-rc="on">On</button><button type="button" data-rc="off">Off</button></div>');
      const paint = () => aa.querySelectorAll('[data-rc]').forEach(b => b.setAttribute('aria-pressed', b.dataset.rc === (st.prefs.rc || 'on')));
      aa.addEventListener('click', e => { const b = e.target.closest('[data-rc]'); if (!b) return; st.prefs.rc = b.dataset.rc; save(); paint(); drawChecks(); });
      paint();
    }
    document.querySelector('.tools')?.insertAdjacentHTML('beforeend', '<button type="button" id="blurtbtn">Blurt it</button>');

    // ---- recall checks: one at the end of each section --------------------------------------
    const rcOf = () => (st.rc[key] && st.rc[key].s) || {};
    function drawChecks() {
      doc.querySelectorAll('.rc').forEach(x => x.remove());
      doc.querySelectorAll('.rc-hid').forEach(x => x.classList.remove('rc-hid'));
      if ((st.prefs.rc || 'on') === 'off') return;
      sections.forEach(s => {
        const box = document.createElement('div');
        box.className = 'rc'; box.dataset.s = s.id;
        s.els[s.els.length - 1].after(box);
        idle(box, s);
      });
    }
    const GRADES = ['Missed most of it', 'Got part of it', 'Got it'];
    function idle(box, s) {
      const g = rcOf()[s.id];
      box.classList.remove('on');
      box.innerHTML = `<button type="button" data-go>Recall check: ${esc(s.title)}</button>` +
        (g ? `<span class="note">Last time: ${GRADES[g.g].toLowerCase()} (${new Date(g.at).toLocaleDateString()}).${g.g < 2 ? ' It is in your recall gaps deck.' : ''}</span>`
          : '<span class="note">Hide this section and say or write what you remember. Pulling it from memory is what makes it stick.</span>');
      box.querySelector('[data-go]').onclick = () => recall(box, s);
    }
    function recall(box, s) {
      s.els.forEach(e => e.classList.add('rc-hid'));
      box.classList.add('on');
      box.innerHTML = `<b>Without looking: what are the main points of “${esc(s.title)}”?</b>
        <span class="note">Write a few words, or say it out loud. Then check.</span>
        <textarea data-t placeholder="What you remember (optional)"></textarea>
        <button type="button" class="pri" data-show>Show the section</button><button type="button" data-x>Cancel</button>`;
      s.h.scrollIntoView({ block: 'start' });
      box.querySelector('[data-x]').onclick = () => { s.els.forEach(e => e.classList.remove('rc-hid')); idle(box, s); };
      box.querySelector('[data-show]').onclick = () => reveal(box, s, box.querySelector('[data-t]').value.trim());
    }
    function reveal(box, s, attempt) {
      s.els.forEach(e => e.classList.remove('rc-hid'));
      box.innerHTML = `<b>Compare with the section above. How much did you recall?</b>
        ${attempt ? `<span class="note">You wrote: ${esc(attempt.slice(0, 400))}</span>` : ''}
        <div>${GRADES.map((t, g) => `<button type="button" data-g="${g}"${g === 2 ? ' class="pri"' : ''}>${t}</button>`).join('')}
        ${attempt && ai() ? `<button type="button" data-ai>Check my answer with ${esc(aiName())}</button>` : ''}</div><div data-out></div>`;
      s.h.scrollIntoView({ block: 'start', behavior: 'smooth' });
      box.querySelectorAll('[data-g]').forEach(b => { b.onclick = () => grade(box, s, +b.dataset.g); });
      const ab = box.querySelector('[data-ai]');
      if (ab) ab.onclick = async () => {
        ab.disabled = true; const out = box.querySelector('[data-out]');
        out.innerHTML = `<p class="note">${esc(aiName())} is comparing…</p>`;
        const r = await AI.ask({
          effort: 'low', maxTokens: 3000,
          system: 'You check a learner\'s attempt to recall one section of a page from memory, for someone preparing for software engineering interviews. Judge meaning, not wording, and ignore typos. Be brief, specific and honest.',
          user: `Page: ${title}\nSection: ${s.title}\n\nThe section:\n${clip(s.text, 12000)}\n\nWhat the learner recalled:\n${attempt}\n\nGrade the recall: 0 = missed most of the important points, 1 = got some, 2 = got the important points. List the important points they missed and anything they got wrong.`,
          schema: { type: 'object', additionalProperties: false, required: ['grade', 'missed', 'wrong'], properties: {
            grade: { type: 'integer', enum: [0, 1, 2] },
            missed: { type: 'array', items: { type: 'string' }, description: 'Important points from the section that the learner left out, one short sentence each.' },
            wrong: { type: 'array', items: { type: 'string' }, description: 'Anything the learner stated that is wrong, with the correction, one sentence each.' } } },
        });
        if (!r.ok) { out.innerHTML = `<p class="note">${esc(r.text)}</p>`; ab.disabled = false; return; }
        const d = r.data, gr = [0, 1, 2].includes(d.grade) ? d.grade : 1;
        out.innerHTML = `<div class="res" style="margin-top:8px"><h4>${esc(aiName())}: ${GRADES[gr].toLowerCase()}</h4>
          ${d.missed?.length ? `<p class="note" style="margin:4px 0 0">You left out</p><ul>${d.missed.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
          ${d.wrong?.length ? `<p class="note" style="margin:4px 0 0">Not quite right</p><ul>${d.wrong.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
          <button type="button" data-take>Grade it “${GRADES[gr].toLowerCase()}”</button></div>`;
        out.querySelector('[data-take]').onclick = () => grade(box, s, gr, d);
      };
    }
    function grade(box, s, g, aiRes) {
      st.rc[key] = { at: Date.now(), s: { ...rcOf(), [s.id]: { g, at: Date.now() } } };
      const id = `rc:${key}#${s.id}`;
      if (g < 2) {
        const extra = aiRes && (aiRes.missed?.length || aiRes.wrong?.length)
          ? `<br><span class="trap">You left out: ${esc([...(aiRes.missed || []), ...(aiRes.wrong || [])].join(' · '))}</span>` : '';
        addGap(id, key, title, `Recall the main points of <b>${esc(s.title)}</b>.`, paras(clip(s.text, 1200)) + extra);
      }
      save(); LW.markActive();
      box.classList.remove('on');
      box.innerHTML = `<span>${g === 2 ? '✓ Got it.' : 'Added to <b>Your recall gaps</b> in Practice → Flashcards, so it comes back until it sticks.'}</span>
        <button type="button" data-again>Check again</button>`;
      box.querySelector('[data-again]').onclick = () => recall(box, s);
    }
    drawChecks();

    // ---- lock it in: blurt, quiz cards, next review ---------------------------------------
    const lk = document.createElement('section');
    lk.className = 'band lk'; lk.hidden = true;
    document.querySelector('.readbar').after(lk);
    function openLock() {
      const typed = lk.querySelector('#blurt')?.value || '';   // kept when the AI settings change
      lk.hidden = false;
      const b = st.blurt[key];
      lk.innerHTML = `<h2>Lock it in</h2>
        <p>Write down everything you remember from this page: the main ideas, the numbers, the trade-offs and how the parts fit together. Rough notes are fine. The page is hidden while you write.</p>
        ${b ? `<p class="note">Last blurt ${new Date(b.at).toLocaleDateString()}${b.score != null ? `: ${b.score}% recalled` : ''}.</p>` : ''}
        <textarea id="blurt" placeholder="Everything you remember, in any order"></textarea>
        <div><button type="button" class="pri" id="blAi"${ai() ? '' : ' hidden'}>Check it with ${esc(aiName())}</button><button type="button" id="blMe">Check it myself</button><button type="button" id="blX">Not now</button></div>
        <div id="blOut"></div>
        <details class="ai" id="lkAi"></details>
        <h2 style="font-size:20px;margin-top:22px">Quiz cards</h2>
        <p id="qcLine"></p>
        <p class="note" id="rvLine"></p>`;
      const ta = lk.querySelector('#blurt'), doc0 = doc;
      ta.value = typed;
      const hide = () => doc0.classList.add('blurring');
      ta.addEventListener('focus', hide); ta.addEventListener('input', hide);
      const unblur = () => doc0.classList.remove('blurring');
      lk.querySelector('#blX').onclick = () => { unblur(); lk.hidden = true; };
      lk.querySelector('#blMe').onclick = () => selfCheck(ta.value.trim());
      lk.querySelector('#blAi').onclick = () => aiCheck(ta.value.trim());
      if (AI) AI.settings(lk.querySelector('#lkAi'), { title: 'AI tutor', uses: 'An AI can check your blurts and recall checks against the page, and write quiz cards from it. Gemini and Groq give free keys.', onChange: () => openLock() });
      drawQc(); drawRv();
      lk.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    function drawRv() {
      const r = st.rv[key], line = lk.querySelector('#rvLine'); if (!line) return;
      line.textContent = !st.read[key] ? 'Mark the page as read to schedule its reviews.'
        : r && r.due ? `Next review: ${nice(r.due)} (${ORD[r.s] || 'next'} of ${STEPS.length}). Spaced reviews are what move reading into long-term memory.`
        : r ? `Reviewed ${STEPS.length} times: this one should stay with you.` : '';
    }
    function drawQc() {
      const q = st.qc[key], line = lk.querySelector('#qcLine'); if (!line) return;
      line.innerHTML = (q ? `${q.cards.length} quiz cards from ${esc(q.by || 'the AI')} are in the Library deck (Practice → Flashcards). ` : 'Specific questions and fill-in-the-blank cards on this page, added to the Library deck. ') +
        (ai() ? `<button type="button" id="qcGo">${q ? 'Write them again' : `Write quiz cards with ${esc(aiName())}`}</button>` : '<span class="note">Set up an AI tutor above to write them.</span>');
      const go = line.querySelector('#qcGo'); if (go) go.onclick = () => writeCards(go);
    }
    async function writeCards(go) {
      go.disabled = true; go.textContent = `${aiName()} is writing cards…`;
      const text = pageText(), n = Math.max(6, Math.min(20, Math.round(text.length / 1500)));
      const r = await AI.ask({
        effort: 'medium', maxTokens: 8000,
        system: 'You write flashcards for spaced repetition, for someone preparing for software engineering interviews (system design and algorithms). Good cards test one idea each, with a specific question and a short answer (under 40 words). Test understanding: why, when to use it, what breaks, the trade-off, the key numbers; not trivia or wording. Mix question cards with fill-in-the-blank cards (a sentence with ____ in place of the key term). Each card must make sense on its own, without the page.',
        user: `Page: ${title}\n\n${clip(text, 45000)}\n\nWrite ${n} flashcards covering the most important ideas of this page, in page order.`,
        schema: { type: 'object', additionalProperties: false, required: ['cards'], properties: { cards: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['q', 'a'], properties: { q: { type: 'string' }, a: { type: 'string' } } } } } },
      });
      const cards = r.ok && Array.isArray(r.data.cards) ? r.data.cards.filter(c => c && c.q && c.a).slice(0, 30) : [];
      if (!cards.length) { LW.toast(r.ok ? 'No cards came back. Try again.' : r.text, 4000); drawQc(); return; }
      st.qc[key] = { at: Date.now(), by: aiName(), cards: cards.map(c => [`<span class="trap">${esc(title)}</span><br>${esc(c.q)}`, esc(c.a)]) };
      save(); drawQc();
      LW.toast(`${cards.length} quiz cards added to the Library deck`);
    }
    function selfCheck(t) {
      doc.classList.remove('blurring');
      const out = lk.querySelector('#blOut');
      if (!sections.length) { out.innerHTML = '<p class="note">Scroll up and compare with the page.</p>'; return finishBlurt(t, null); }
      out.innerHTML = `<div class="res"><h4>Which of these did you cover?</h4><p class="note">Tick each part your notes got right. The rest go to your recall gaps deck.</p>
        ${sections.map(s => `<label class="ck"><input type="checkbox" data-s="${esc(s.id)}"><span>${esc(s.title)}</span></label>`).join('')}
        <button type="button" class="pri" id="blSave">Save</button></div>`;
      out.querySelector('#blSave').onclick = () => {
        const got = new Set([...out.querySelectorAll('input:checked')].map(x => x.dataset.s));
        const s0 = rcOf(), now = Date.now();
        sections.forEach(s => { s0[s.id] = { g: got.has(s.id) ? 2 : 0, at: now }; if (!got.has(s.id)) addGap(`rc:${key}#${s.id}`, key, title, `Recall the main points of <b>${esc(s.title)}</b>.`, paras(clip(s.text, 1200))); });
        st.rc[key] = { at: now, s: s0 };
        const score = Math.round(100 * got.size / sections.length);
        out.innerHTML = `<div class="res"><h4>${score}% of the sections recalled</h4><p>${sections.length - got.size ? `${sections.length - got.size} section${sections.length - got.size === 1 ? '' : 's'} went to your recall gaps deck.` : 'Nothing missed.'}</p></div>`;
        finishBlurt(t, score); drawChecks();
      };
    }
    async function aiCheck(t) {
      const out = lk.querySelector('#blOut');
      if (t.length < 20) { LW.toast('Write a bit more first: whatever you remember'); return; }
      doc.classList.remove('blurring');
      out.innerHTML = `<p class="note">${esc(aiName())} is comparing your notes with the page…</p>`;
      const r = await AI.ask({
        effort: 'medium', maxTokens: 8000,
        system: 'You are a tutor checking a free-recall attempt ("blurt") against the page it came from, for someone preparing for software engineering interviews. Judge meaning, not wording, and ignore typos and order. Be specific and encouraging but honest. Keep to what matters in an interview, not trivia.',
        user: `Page: ${title}\n\nThe page:\n${clip(pageText(), 45000)}\n\nWhat the learner wrote from memory:\n${t}\n\nCompare them: the important ideas they recalled, the important ones they missed (each as a flashcard: a specific question and a short answer), and anything they got wrong (with the correction). At most 8 missed points.`,
        schema: { type: 'object', additionalProperties: false, required: ['score', 'summary', 'recalled', 'missed', 'wrong'], properties: {
          score: { type: 'integer', description: 'Percent (0-100) of the page\'s important ideas the learner recalled.' },
          summary: { type: 'string', description: 'Two sentences: how it went and what to focus on.' },
          recalled: { type: 'array', items: { type: 'string' } },
          missed: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['point', 'q', 'a'], properties: { point: { type: 'string' }, q: { type: 'string' }, a: { type: 'string' } } } },
          wrong: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['claim', 'fix'], properties: { claim: { type: 'string' }, fix: { type: 'string' } } } } } },
      });
      if (!r.ok) { out.innerHTML = `<p class="note">${esc(r.text)}</p>`; return; }
      const d = r.data, missed = (d.missed || []).filter(m => m && m.q && m.a), wrong = (d.wrong || []).filter(w => w && w.claim && w.fix);
      const score = Math.max(0, Math.min(100, Math.round(+d.score || 0)));
      missed.forEach(m => addGap(`bl:${key}#${LW.hash(m.q)}`, key, title, esc(m.q), esc(m.a)));
      wrong.forEach(w => addGap(`bl:${key}#${LW.hash(w.claim)}`, key, title, `What is wrong with this? “${esc(w.claim)}”`, esc(w.fix)));
      out.innerHTML = `<div class="res"><h4>${score}% recalled</h4><p>${esc(d.summary || '')}</p>
        ${d.recalled?.length ? `<h4>You remembered</h4><ul>${d.recalled.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        ${missed.length ? `<h4>You missed</h4><ul>${missed.map(m => `<li>${esc(m.point)}</li>`).join('')}</ul>` : ''}
        ${wrong.length ? `<h4>Not quite right</h4><ul>${wrong.map(w => `<li>${esc(w.claim)} → ${esc(w.fix)}</li>`).join('')}</ul>` : ''}
        ${missed.length + wrong.length ? `<p class="note">${missed.length + wrong.length} card${missed.length + wrong.length === 1 ? '' : 's'} added to your recall gaps deck (Practice → Flashcards).</p>` : ''}</div>`;
      finishBlurt(t, score);
    }
    function finishBlurt(t, score) {
      st.blurt[key] = { at: Date.now(), t: t.slice(0, 4000), score, by: score == null ? null : aiName() };
      // A blurt on a page that is due for review counts as the review.
      const r = st.rv[key];
      if (st.read[key] && r && r.due && r.due <= today()) { reviewed(key); document.querySelector('.rvban')?.remove(); }
      save(); LW.markActive(); drawRv();
    }
    document.getElementById('blurtbtn').onclick = () => openLock();

    // Marking the page as read: start its review schedule and offer the blurt.
    addEventListener('lw-lib-read', e => {
      if (e.detail.key !== key) return;
      if (e.detail.read) { if (!st.rv[key]) st.rv[key] = { s: 0, due: inDays(STEPS[0]), at: Date.now() }; save(); openLock(); }
      else { delete st.rv[key]; save(); lk.hidden = true; }
    });

    // ---- a review that is due ----------------------------------------------------------------
    const r = st.rv[key];
    if (st.read[key] && r && r.due && r.due <= today()) {
      const ban = document.createElement('div');
      ban.className = 'rvban';
      ban.innerHTML = `<p><b>Review due</b> (${ORD[r.s] || 'next'} of ${STEPS.length}). You read this ${st.read[key] ? new Date(String(st.read[key]).slice(0, 10) + 'T00:00').toLocaleDateString() : 'before'}.</p>
        <p>Before you read: blurt what you remember, or skim it and do the recall checks. Then mark the review done.</p>
        <button type="button" data-bl>Blurt first</button><button type="button" data-done>Review done</button><button type="button" data-later>Tomorrow</button>`;
      document.querySelector('header.band').append(ban);
      ban.querySelector('[data-bl]').onclick = () => openLock();
      ban.querySelector('[data-done]').onclick = () => { const n = reviewed(key); ban.innerHTML = `<p>${n.due ? `Done. Next review ${nice(n.due)}.` : 'Done: that was the last review.'}</p>`; drawRv(); };
      ban.querySelector('[data-later]').onclick = () => { st.rv[key] = { ...r, due: inDays(1), at: Date.now() }; save(); ban.remove(); };
    }
  }

  // Sections worth a recall check: an h2 or h3 with enough text before the next heading.
  function sectionsOf(doc) {
    const SKIP = /^(contents|table of contents|references?|sources?|further reading|credits?|see also|index|summary of links|resources)$/i;
    const seen = new Set();
    return [...doc.querySelectorAll('h2,h3')].map((h, i) => {
      const els = [];
      for (let n = h.nextElementSibling; n && !/^H[1-3]$/.test(n.tagName); n = n.nextElementSibling) els.push(n);
      const text = els.map(e => e.innerText || '').join('\n').trim();
      let id = h.id || 's' + i; while (seen.has(id)) id += '_'; seen.add(id);
      return { h, els, text, id, title: h.textContent.trim() };
    }).filter(s => s.els.length && s.text.length >= 200 && !SKIP.test(s.title));
  }

  // ---- the Library index: reviews due ---------------------------------------------------------
  function index() {
    const cont = document.getElementById('cont'); if (!cont) return;
    const due = dueReviews(), soon = Object.values(st.rv).filter(r => r.due && r.due > today() && r.due <= inDays(7)).length;
    const titles = Object.fromEntries([...document.querySelectorAll('#lib a[data-page]')].map(a => [a.dataset.page, a.dataset.title]));
    const gaps = Object.keys(st.gaps).length;
    if (!due.length && !soon && !gaps) return;
    cont.insertAdjacentHTML('afterbegin', `<div class="due">${due.length ? `<h2>Due for review (${due.length})</h2>
      <p class="note">Blurt what you remember, or skim and do the recall checks.</p>
      <ul>${due.slice(0, 12).map(([k]) => `<li><a href="${esc(k)}">${esc(titles[k] || k)}</a></li>`).join('')}</ul>${due.length > 12 ? `<p class="note">and ${due.length - 12} more</p>` : ''}`
      : '<h2>No reviews due today</h2>'}
      <p class="note">${soon ? `${soon} more in the next 7 days. ` : ''}${gaps ? `${gaps} card${gaps === 1 ? '' : 's'} in <a href="../practice/">your recall gaps deck</a>.` : ''}</p></div>`);
  }
})();
