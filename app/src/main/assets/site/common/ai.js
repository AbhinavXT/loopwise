// Claude, with the user's own API key: the mock interviewer, "Explain" on flashcards and
// Library pages, and new practice for weak spots.
//
// LW.AI.ask({system, user | messages:[{role, text}], image?, effort?, maxTokens?, schema?})
//   → Promise<{ok, text, data?}>   (data: the parsed JSON when a schema was given)
//
// In a browser the official TypeScript SDK (common/vendor/anthropic-sdk.mjs) calls the API
// directly, with the key kept in this browser's storage. In the Android app the call goes
// through the app (LW_PLATFORM.ai), and the key never comes back to the page.
(() => {
  const LW = window.LW; if (!LW) return;
  const MODEL = 'claude-opus-5-6', KEY = 'claude-api-key';   // not an lw- key: never in backups
  const esc = LW.esc;
  const web = {
    configured: () => !!localStorage.getItem(KEY),
    setKey: k => { if (k) localStorage.setItem(KEY, k); else localStorage.removeItem(KEY); client = null; },
    ask: payload => askWeb(payload),
  };
  const P = (LW.P.ai) || web;

  let client = null;
  async function sdk() {
    if (client) return client;
    const { Anthropic } = await import(LW.ROOT + 'common/vendor/anthropic-sdk.mjs');
    // A browser can call the API only with this option: the key is in the page, so it is
    // only safe on your own device.
    client = new Anthropic({ apiKey: localStorage.getItem(KEY), dangerouslyAllowBrowser: true, maxRetries: 2, timeout: 120000 });
    client.Anthropic = Anthropic;
    return client;
  }
  async function askWeb(p) {
    if (!web.configured()) return { ok: false, text: 'Add your Claude API key first.' };
    let c;
    try { c = await sdk(); } catch (e) { return { ok: false, text: 'Could not load the Claude SDK. Check your connection.' }; }
    const turns = p.messages || [{ role: 'user', text: p.user }];
    const messages = turns.map((m, i) => ({ role: m.role, content: i === turns.length - 1 && m.role === 'user' && p.image
      ? [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: p.image } }, { type: 'text', text: m.text }] : m.text }));
    const params = {
      model: MODEL, max_tokens: p.maxTokens || 16000, system: p.system, messages,
      output_config: { effort: p.effort || 'medium', ...(p.schema ? { format: { type: 'json_schema', schema: p.schema } } : {}) },
      // If a safety classifier declines, the server retries on a fallback model.
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    };
    for (let attempt = 0; attempt < 2; attempt++) {
      let r;
      try { r = await c.beta.messages.create(params); } catch (e) { return { ok: false, text: message(e, c.Anthropic) }; }
      if (r.stop_reason === 'refusal') return { ok: false, text: 'Claude declined to answer this one. Try again, or carry on without it.' };
      if (r.stop_reason === 'schema_enforcement_failed') continue;   // discard it; a second try usually works
      const text = r.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
      if (!text) return { ok: false, text: 'Claude sent an empty reply. Try again.' };
      return withData({ ok: true, text }, p);
    }
    return { ok: false, text: 'Claude could not produce that in the right format. Try again.' };
  }
  const withData = (r, p) => {
    if (!r.ok || !p.schema) return r;
    try { return { ...r, data: JSON.parse(r.text) }; } catch (e) { return { ok: false, text: 'Claude\'s reply was cut short. Try again.' }; }
  };
  function message(e, A) {
    if (e instanceof A.AuthenticationError) return 'Claude did not accept this API key. Check it, or add a new one.';
    if (e instanceof A.PermissionDeniedError) return `This API key is not allowed to use ${MODEL}.`;
    if (e instanceof A.NotFoundError) return `The model ${MODEL} is not available to this API key.`;
    if (e instanceof A.RateLimitError) return 'Too many requests for this API key. Wait a minute and try again.';
    if (e instanceof A.APIConnectionError) return 'Could not reach Claude. Check your connection.';
    if (e instanceof A.APIError) return /credit/i.test(e.message) ? 'This API key\'s organization has no credits left.' : `Claude returned an error (${e.status || 'unknown'}). Try again.`;
    return 'Something went wrong asking Claude.';
  }

  const ask = async p => { try { return withData(await P.ask(p), p); } catch (e) { return { ok: false, text: 'Something went wrong asking Claude.' }; } };

  // Claude's Markdown, as safe HTML: headings, bold, lists and paragraphs only.
  const md = t => esc(t).split('\n').reduce((a, line) => {
    const l = line.trim();
    if (!l) return a;
    const b = l.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
    if (/^#{1,6}\s/.test(l)) return a + `<h4>${b.replace(/^#+\s*/, '')}</h4>`;
    if (/^[-*•]\s/.test(l)) return a + `<ul><li>${b.replace(/^[-*•]\s*/, '')}</li></ul>`;
    if (/^\d+[.)]\s/.test(l)) return a + `<ul><li>${b}</li></ul>`;
    return a + `<p>${b}</p>`;
  }, '').replace(/<\/ul><ul>/g, '');

  // ---- settings box: the key, what is sent, and the cost ------------------------------
  const css = `.ai{margin-top:14px;border:1px solid var(--line);background:var(--bg);padding:10px 14px}.ai summary{cursor:pointer;font-weight:500}
    .ai input[type=password]{margin-top:6px}.ai .row{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
    .aifb{margin-top:10px;padding:12px 14px;border-left:4px solid var(--y);background:var(--soft)}.aifb h4{font-size:16px;font-weight:500;margin:10px 0 2px}.aifb h4:first-child{margin-top:0}
    .aifb p,.aifb li{font-size:15px;max-width:none}.aifb ul{margin:4px 0;padding-left:20px}.aifb code{font-size:.92em;background:var(--bg);padding:0 3px}`;
  let styled = false;
  const style = () => { if (!styled) { styled = true; document.head.append(Object.assign(document.createElement('style'), { textContent: css })); } };
  // box: a <details> element. uses: what Claude does on this page. onChange: after a key change.
  function settings(box, opts = {}) {
    const { uses, toggleKey, toggleText, onChange } = opts;
    style();
    const on = P.configured(), use = on && (!toggleKey || localStorage.getItem(toggleKey) !== 'off'), where = LW.inApp ? 'phone' : 'browser';
    box.innerHTML = `<summary>${esc(opts.title || 'Claude, the AI interviewer')}${toggleKey && on ? (use ? ': on' : ': off') : on ? ': ready' : ''}</summary>` + (on
      ? `${toggleKey ? `<label class="check" style="margin-top:8px"><input type="checkbox" data-aion${use ? ' checked' : ''}> <span>${toggleText}</span></label>` : `<p class="small" style="margin:8px 0 0">${uses}</p>`}
         <div class="row"><button class="btn" type="button" data-aidel>Remove API key</button></div>`
      : `<p class="small" style="margin:8px 0 0">${uses} It needs your own Claude API key. Requests are billed to the key's organization. They use Claude Opus 5.6, which requires 30-day data retention on that organization, and if Claude declines a request, the server retries it on a fallback model.</p>
         <p class="small" style="margin:6px 0 0">The key is kept on this ${where} only and is not in backups.${LW.inApp ? '' : ' Anyone who uses this browser, and any extension that can read this site, could read it: use a key with a low spend limit, on your own device.'} What is sent: only what that feature needs (the question, your code, sketch, notes or transcript), never the rest of your progress.</p>
         <label class="f">Claude API key<input type="password" data-aikey autocomplete="off" spellcheck="false" placeholder="sk-ant-…"></label>
         <div class="row"><button class="btn pri" type="button" data-aisave>Save key</button></div>`);
    const q = s => box.querySelector(s);
    if (q('[data-aisave]')) q('[data-aisave]').onclick = () => {
      const k = q('[data-aikey]').value.trim();
      if (!/^sk-ant-/.test(k)) return LW.toast('That does not look like a Claude API key (sk-ant-…)');
      P.setKey(k); q('[data-aikey]').value = ''; if (toggleKey) localStorage.removeItem(toggleKey);
      settings(box, opts); box.open = true; onChange?.();
    };
    if (q('[data-aidel]')) q('[data-aidel]').onclick = e => {
      const b = e.currentTarget; if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Remove it?'; return; }
      P.setKey(''); settings(box, opts); onChange?.();
    };
    if (q('[data-aion]')) q('[data-aion]').onchange = e => { localStorage.setItem(toggleKey, e.target.checked ? 'on' : 'off'); box.querySelector('summary').textContent = `Claude: ${e.target.checked ? 'on' : 'off'}`; };
  }

  // ---- explain: a flashcard, or a passage of a Library page -------------------------------
  async function explain(box, { topic, front, back, passage, kind = 'why' }) {
    style();
    box.innerHTML = '<p class="small mute" style="margin:8px 0 0">Claude is thinking…</p>';
    const r = await ask({
      effort: 'low', maxTokens: 4000,
      system: 'You are a senior engineer helping someone prepare for software engineering interviews (system design, algorithms, behavioural). Explain clearly and concretely, the way you would to a strong colleague. Use plain words, short paragraphs and at most a few bullets. No preamble. Under 180 words.',
      user: [topic && `Topic: ${topic}`, front && `Flashcard question: ${front}`, back && `Flashcard answer: ${back}`, passage && `Passage:\n${passage}`,
        kind === 'why' ? 'Explain why this is true: the reasoning, the trade-off behind it, and when it would not hold.'
          : kind === 'passage' ? 'Explain this passage in plain words: what it means, why it matters in an interview, and one concrete example.'
          : 'Give one concrete, realistic example of this in a real system or interview problem, with numbers where they help, and say what the interviewer would want to hear about it.'].filter(Boolean).join('\n\n'),
    });
    box.innerHTML = r.ok ? `<div class="aifb">${md(r.text)}</div>` : `<p class="small">${esc(r.text)}</p>`;
  }

  LW.AI = { MODEL, configured: () => P.configured(), setKey: k => P.setKey(k), ask, md, settings, explain, style };
})();
