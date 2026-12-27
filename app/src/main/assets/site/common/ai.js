// AI helpers, with the user's own API key: the mock interviewer, "Explain" on flashcards and
// Library pages, new practice for weak spots, and the Library's recall checks and quiz cards.
//
// LW.AI.ask({system, user | messages:[{role, text}], image?, effort?, maxTokens?, schema?})
//   → Promise<{ok, text, data?}>   (data: the parsed JSON when a schema was given)
//
// Providers: Claude, Gemini (free key from Google AI Studio), Groq (free key) or any
// OpenAI-compatible API (OpenRouter, OpenAI, a local server). In a browser the request goes
// straight from the page (Claude through the official TypeScript SDK), with the key kept in
// this browser's storage. In the Android app it goes through the app (LW_PLATFORM.ai), and
// the key never comes back to the page.
(() => {
  const LW = window.LW; if (!LW) return;
  const esc = LW.esc;

  // ---- providers ------------------------------------------------------------------------
  const PROVIDERS = {
    claude: { name: 'Claude', label: 'Claude (Anthropic)', model: 'claude-opus-5-6', hint: 'sk-ant-…', ok: k => /^sk-ant-/.test(k),
      get: 'https://console.anthropic.com/settings/keys',
      terms: 'Requests are billed to the key\'s organization. Claude Opus 5.6 requires 30-day data retention on that organization, and if Claude declines a request, the server retries it on a fallback model.' },
    gemini: { name: 'Gemini', label: 'Gemini (free key)', model: 'gemini-flash-latest', hint: 'AIza…', ok: k => k.length > 20,
      get: 'https://aistudio.google.com/apikey',
      terms: 'A key from Google AI Studio is free, with daily limits. On the free tier Google may use what you send to improve its products, so don\'t send anything private.' },
    groq: { name: 'Groq', label: 'Groq (free key)', model: 'llama-3.3-70b-versatile', base: 'https://api.groq.com/openai/v1', hint: 'gsk_…', ok: k => k.length > 20,
      get: 'https://console.groq.com/keys',
      terms: 'A Groq key is free, with per-minute and daily limits. It runs open-weight models: answers come quickly but are less careful than Claude\'s or Gemini\'s, and the default model cannot read whiteboard sketches.' },
    openai: { name: '', label: 'Other (OpenAI-compatible)', model: '', base: '', hint: 'API key', ok: k => k.length > 3,
      terms: 'Any service with an OpenAI-style chat completions API: for example OpenRouter (https://openrouter.ai/api/v1, where models ending in :free cost nothing), OpenAI (https://api.openai.com/v1) or a local server. Billing and data use are that service\'s.' },
  };
  const hostName = base => {
    try { const h = new URL(base).hostname.replace(/^(api|www)\./, ''); return { 'openrouter.ai': 'OpenRouter', 'openai.com': 'OpenAI', localhost: 'your local model', '127.0.0.1': 'your local model', '10.0.2.2': 'your local model' }[h] || h; }
    catch (e) { return 'the AI'; }
  };

  // ---- in a browser: config and keys in this browser's storage (not lw- keys: never in backups)
  const CFG = 'ai-config-v1', KEYS = { claude: 'claude-api-key', gemini: 'ai-key-gemini', groq: 'ai-key-groq', openai: 'ai-key-openai' };
  const webCfg = () => { const c = LW.read(CFG, {}) || {}; return { provider: PROVIDERS[c.provider] ? c.provider : 'claude', models: c.models || {}, base: c.base || '' }; };
  const web = {
    config() {
      const c = webCfg();
      return { provider: c.provider, model: c.models[c.provider] || '', base: c.base, has: Object.fromEntries(Object.entries(KEYS).map(([p, k]) => [p, !!localStorage.getItem(k)])) };
    },
    setConfig({ provider, model, base }) {
      const c = webCfg();
      if (provider && PROVIDERS[provider]) c.provider = provider;
      if (model !== undefined) { if (model) c.models[c.provider] = model; else delete c.models[c.provider]; }
      if (base !== undefined) c.base = base;
      LW.write(CFG, c); client = null;
    },
    configured: () => ready(web.config()),
    setKey: k => { const key = KEYS[webCfg().provider]; if (k) localStorage.setItem(key, k); else localStorage.removeItem(key); client = null; },
    ask: payload => askWeb(payload),
  };
  // The app's bridge (LW_PLATFORM.ai). An older app knew only Claude.
  const appAi = LW.P.ai, multi = !appAi || !!appAi.config;
  const P = !appAi ? web : appAi.config ? appAi
    : { ...appAi, config: () => ({ provider: 'claude', model: '', base: '', has: { claude: appAi.configured() } }), setConfig() {} };
  const cfg = () => { try { const c = P.config(); return PROVIDERS[c.provider] ? c : { ...c, provider: 'claude' }; } catch (e) { return { provider: 'claude', model: '', base: '', has: {} }; } };
  const modelOf = c => c.model || PROVIDERS[c.provider].model;
  const baseOf = c => (c.provider === 'openai' ? c.base : PROVIDERS[c.provider].base || '').replace(/\/+$/, '');
  const ready = c => !!c.has[c.provider] && !!modelOf(c) && (c.provider !== 'openai' || /^https?:\/\//.test(c.base || ''));
  const name = (c = cfg()) => (c.provider === 'openai' ? hostName(c.base) : PROVIDERS[c.provider].name);

  // ---- requests from a browser ----------------------------------------------------------
  let client = null;
  async function sdk() {
    if (client) return client;
    const { Anthropic } = await import(LW.ROOT + 'common/vendor/anthropic-sdk.mjs');
    // A browser can call the API only with this option: the key is in the page, so it is
    // only safe on your own device.
    client = new Anthropic({ apiKey: localStorage.getItem(KEYS.claude), dangerouslyAllowBrowser: true, maxRetries: 2, timeout: 120000 });
    client.Anthropic = Anthropic;
    return client;
  }
  async function askWeb(p) {
    const c = web.config();
    if (!ready(c)) return { ok: false, text: `Add your ${name(c)} API key first.` };
    if (c.provider === 'claude') return askClaude(p, modelOf(c));
    const key = localStorage.getItem(KEYS[c.provider]);
    return c.provider === 'gemini' ? askGemini(p, modelOf(c), key) : askOpenAI(p, baseOf(c), modelOf(c), key, name(c));
  }
  async function askClaude(p, MODEL) {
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
      try { r = await c.beta.messages.create(params); } catch (e) { return { ok: false, text: claudeError(e, c.Anthropic, MODEL) }; }
      if (r.stop_reason === 'refusal') return { ok: false, text: 'Claude declined to answer this one. Try again, or carry on without it.' };
      if (r.stop_reason === 'schema_enforcement_failed') continue;   // discard it; a second try usually works
      const text = r.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
      if (!text) return { ok: false, text: 'Claude sent an empty reply. Try again.' };
      return { ok: true, text };
    }
    return { ok: false, text: 'Claude could not produce that in the right format. Try again.' };
  }
  function claudeError(e, A, MODEL) {
    if (e instanceof A.AuthenticationError) return 'Claude did not accept this API key. Check it, or add a new one.';
    if (e instanceof A.PermissionDeniedError) return `This API key is not allowed to use ${MODEL}.`;
    if (e instanceof A.NotFoundError) return `The model ${MODEL} is not available to this API key.`;
    if (e instanceof A.RateLimitError) return 'Too many requests for this API key. Wait a minute and try again.';
    if (e instanceof A.APIConnectionError) return 'Could not reach Claude. Check your connection.';
    if (e instanceof A.APIError) return /credit/i.test(e.message) ? 'This API key\'s organization has no credits left.' : `Claude returned an error (${e.status || 'unknown'}). Try again.`;
    return 'Something went wrong asking Claude.';
  }

  // Providers without Claude's schema enforcement are also told the shape in the prompt.
  const schemaHint = s => `\n\nReply with only a JSON object, with no other text and no code fences, matching this JSON Schema:\n${JSON.stringify(s)}`;
  const post = async (url, headers, body) => {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 150000);
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctl.signal });
      let j = null; try { j = await r.json(); } catch (e) {}
      return { status: r.status, j };
    } catch (e) { return { status: 0, j: null }; } finally { clearTimeout(t); }
  };
  const httpError = (who, model, status, j) => {
    const m = String(j?.error?.message || (typeof j?.error === 'string' ? j.error : '') || '');
    if (status === 0) return `Could not reach ${who}. Check your connection.`;
    if (status === 401 || status === 403 || /api key not valid|invalid api key|API_KEY_INVALID/i.test(m)) return `${who} did not accept this API key. Check it, or add a new one.`;
    if (status === 404) return `The model ${model} is not available from ${who}. Pick another model in the AI settings.`;
    if (status === 429) return `${who}'s limit for this key is used up for now (free keys have per-minute and daily limits). Wait a minute, or try again tomorrow.`;
    if (status === 402 || /credit|billing/i.test(m)) return `${who} says this key has no credit left.`;
    if (status >= 500) return `${who} is busy or down (${status}). Try again in a minute.`;
    return `${who} returned an error (${status}${m ? ': ' + m.slice(0, 160) : ''}).`;
  };
  async function askGemini(p, model, key) {
    const turns = p.messages || [{ role: 'user', text: p.user }];
    const contents = turns.map((m, i) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [
      ...(i === turns.length - 1 && m.role !== 'assistant' && p.image ? [{ inlineData: { mimeType: 'image/png', data: p.image } }] : []), { text: m.text }] }));
    const gen = { maxOutputTokens: p.maxTokens || 16000, ...(p.schema ? { responseMimeType: 'application/json', responseJsonSchema: p.schema } : {}) };
    const body = { systemInstruction: { parts: [{ text: p.system + (p.schema ? schemaHint(p.schema) : '') }] }, contents, generationConfig: gen };
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, h = { 'x-goog-api-key': key };
    let r = await post(url, h, body);
    // A schema the API can't take: plain JSON mode instead (the shape is in the prompt).
    if (r.status === 400 && p.schema && /schema/i.test(r.j?.error?.message || '')) { delete gen.responseJsonSchema; r = await post(url, h, body); }
    if (r.status !== 200) return { ok: false, text: httpError('Gemini', model, r.status, r.j) };
    const cand = r.j?.candidates?.[0];
    const text = (cand?.content?.parts || []).filter(x => !x.thought).map(x => x.text || '').join('').trim();
    if (!text && (!cand || r.j?.promptFeedback?.blockReason || /SAFETY|BLOCK|PROHIBITED|RECITATION/.test(cand.finishReason || ''))) return { ok: false, text: 'Gemini declined to answer this one. Try again, or carry on without it.' };
    if (!text) return { ok: false, text: cand.finishReason === 'MAX_TOKENS' ? 'Gemini\'s reply was cut short. Try again.' : 'Gemini sent an empty reply. Try again.' };
    return { ok: true, text };
  }
  async function askOpenAI(p, base, model, key, who) {
    const turns = p.messages || [{ role: 'user', text: p.user }];
    const build = (image, json) => ({
      model, max_tokens: Math.min(p.maxTokens || 8000, 16000),
      messages: [{ role: 'system', content: p.system + (p.schema ? schemaHint(p.schema) : '') }, ...turns.map((m, i) => ({ role: m.role === 'assistant' ? 'assistant' : 'user',
        content: image && i === turns.length - 1 && m.role !== 'assistant' ? [{ type: 'text', text: m.text }, { type: 'image_url', image_url: { url: 'data:image/png;base64,' + p.image } }] : m.text }))],
      ...(json ? { response_format: { type: 'json_object' } } : {}),
    });
    const url = base + '/chat/completions', h = { authorization: 'Bearer ' + key };
    let r = await post(url, h, build(!!p.image, !!p.schema));
    // Many models take neither images nor JSON mode: try once more without them.
    if (r.status === 400 && (p.image || p.schema)) r = await post(url, h, build(false, false));
    if (r.status !== 200) return { ok: false, text: httpError(who, model, r.status, r.j) };
    const ch = r.j?.choices?.[0];
    if (ch?.finish_reason === 'content_filter') return { ok: false, text: `${who} declined to answer this one. Try again, or carry on without it.` };
    const text = String(ch?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    if (!text) return { ok: false, text: `${who} sent an empty reply. Try again.` };
    return { ok: true, text };
  }

  // JSON replies: the object itself, even if a model wrapped it in prose or a code fence.
  const parseJson = t => {
    try { return JSON.parse(t); } catch (e) {}
    const s = String(t).replace(/```(?:json)?/gi, ''), a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch (e) {} }
    return undefined;
  };
  const withData = (r, p) => {
    if (!r.ok || !p.schema) return r;
    const data = parseJson(r.text);
    return data && typeof data === 'object' ? { ...r, data } : { ok: false, text: `${name()}'s reply was cut short or not in the right format. Try again.` };
  };
  const ask = async p => { try { return withData(await P.ask(p), p); } catch (e) { return { ok: false, text: `Something went wrong asking ${name()}.` }; } };

  // The AI's Markdown, as safe HTML: headings, bold, lists and paragraphs only.
  const md = t => esc(t).split('\n').reduce((a, line) => {
    const l = line.trim();
    if (!l) return a;
    const b = l.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
    if (/^#{1,6}\s/.test(l)) return a + `<h4>${b.replace(/^#+\s*/, '')}</h4>`;
    if (/^[-*•]\s/.test(l)) return a + `<ul><li>${b.replace(/^[-*•]\s*/, '')}</li></ul>`;
    if (/^\d+[.)]\s/.test(l)) return a + `<ul><li>${b}</li></ul>`;
    return a + `<p>${b}</p>`;
  }, '').replace(/<\/ul><ul>/g, '');

  // ---- settings box: the provider, model, key, what is sent, and the cost ---------------
  const css = `.ai{margin-top:14px;border:1px solid var(--line);background:var(--bg);padding:10px 14px}.ai summary{cursor:pointer;font-weight:500}
    .ai input[type=password]{margin-top:6px}.ai .row{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.ai select,.ai input[type=text]{display:block;margin-top:6px;max-width:100%}
    .aifb{margin-top:10px;padding:12px 14px;border-left:4px solid var(--y);background:var(--soft)}.aifb h4{font-size:16px;font-weight:500;margin:10px 0 2px}.aifb h4:first-child{margin-top:0}
    .aifb p,.aifb li{font-size:15px;max-width:none}.aifb ul{margin:4px 0;padding-left:20px}.aifb code{font-size:.92em;background:var(--bg);padding:0 3px}`;
  let styled = false;
  const style = () => { if (!styled) { styled = true; document.head.append(Object.assign(document.createElement('style'), { textContent: css })); } };
  // box: a <details> element. uses: what the AI does on this page. onChange: after a change.
  function settings(box, opts = {}) {
    const { uses, toggleKey, toggleText, onChange } = opts;
    style();
    const c = cfg(), pv = PROVIDERS[c.provider], on = ready(c), use = on && (!toggleKey || localStorage.getItem(toggleKey) !== 'off'), where = LW.inApp ? 'phone' : 'browser';
    const title = opts.title || 'AI interviewer';
    box.innerHTML = `<summary>${esc(title)}${on ? ` · ${esc(name(c))}${toggleKey ? (use ? ': on' : ': off') : ': ready'}` : ''}</summary>
      <p class="small" style="margin:8px 0 0">${uses}</p>
      ${on && toggleKey ? `<label class="check" style="margin-top:8px"><input type="checkbox" data-aion${use ? ' checked' : ''}> <span>${toggleText}</span></label>` : ''}
      ${multi ? `<label class="f" style="margin-top:8px">AI provider<select data-aiprov>${Object.entries(PROVIDERS).map(([k, v]) => `<option value="${k}"${k === c.provider ? ' selected' : ''}>${esc(v.label)}${c.has[k] ? ' · key saved' : ''}</option>`).join('')}</select></label>
        ${c.provider === 'openai' ? `<label class="f">API base URL<input type="text" data-aibase autocomplete="off" spellcheck="false" placeholder="https://openrouter.ai/api/v1" value="${esc(c.base || '')}"></label>` : ''}
        <label class="f">Model<input type="text" data-aimodel autocomplete="off" spellcheck="false" placeholder="${esc(pv.model || 'model name')}" value="${esc(c.model || '')}"></label>
        <p class="small mute" style="margin:4px 0 0">${pv.model ? `Leave it empty for ${esc(pv.model)}.` : 'The model name as the service writes it.'}</p>` : ''}
      ${c.has[c.provider]
        ? `<div class="row"><button class="btn" type="button" data-aidel>Remove ${esc(name(c))} API key</button></div>`
        : `<p class="small" style="margin:8px 0 0">${esc(pv.terms)}${pv.get ? ` Get a key at <a href="${pv.get}" target="_blank" rel="noopener">${esc(pv.get.replace(/^https:\/\//, ''))}</a>.` : ''}</p>
         <p class="small" style="margin:6px 0 0">The key is kept on this ${where} only and is not in backups.${LW.inApp ? '' : ' Anyone who uses this browser, and any extension that can read this site, could read it: use a key with a low spend limit, on your own device.'} What is sent: only what that feature needs (the question, your code, sketch, notes, the page you are reading or your answer), never the rest of your progress.</p>
         <label class="f">${esc(pv.name || 'API')} key<input type="password" data-aikey autocomplete="off" spellcheck="false" placeholder="${esc(pv.hint)}"></label>
         <div class="row"><button class="btn pri" type="button" data-aisave>Save key</button></div>`}`;
    const q = s => box.querySelector(s);
    const redraw = () => { settings(box, opts); box.open = true; onChange?.(); };
    if (q('[data-aiprov]')) q('[data-aiprov]').onchange = e => { P.setConfig({ provider: e.target.value }); redraw(); };
    if (q('[data-aimodel]')) q('[data-aimodel]').onchange = e => { P.setConfig({ provider: c.provider, model: e.target.value.trim() }); redraw(); };
    if (q('[data-aibase]')) q('[data-aibase]').onchange = e => {
      const v = e.target.value.trim();
      if (v && !/^https?:\/\//.test(v)) return LW.toast('The base URL starts with https://');
      P.setConfig({ provider: c.provider, base: v }); redraw();
    };
    if (q('[data-aisave]')) q('[data-aisave]').onclick = () => {
      const k = q('[data-aikey]').value.trim();
      if (!pv.ok(k)) return LW.toast(`That does not look like a ${pv.name || 'valid'} API key${pv.hint !== 'API key' ? ` (${pv.hint})` : ''}`);
      P.setKey(k); q('[data-aikey]').value = ''; if (toggleKey) localStorage.removeItem(toggleKey);
      redraw();
    };
    if (q('[data-aidel]')) q('[data-aidel]').onclick = e => {
      const b = e.currentTarget; if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Remove it?'; return; }
      P.setKey(''); redraw();
    };
    if (q('[data-aion]')) q('[data-aion]').onchange = e => { localStorage.setItem(toggleKey, e.target.checked ? 'on' : 'off'); box.querySelector('summary').textContent = `${title} · ${name()}: ${e.target.checked ? 'on' : 'off'}`; };
  }

  // ---- explain: a flashcard, or a passage of a Library page -------------------------------
  async function explain(box, { topic, front, back, passage, kind = 'why' }) {
    style();
    box.innerHTML = `<p class="small mute" style="margin:8px 0 0">${esc(name())} is thinking…</p>`;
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

  LW.AI = { PROVIDERS, get MODEL() { return modelOf(cfg()); }, name: () => name(), configured: () => P.configured(), setKey: k => P.setKey(k), ask, md, settings, explain, style, parseJson };
})();
