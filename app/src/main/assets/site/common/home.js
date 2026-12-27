// The home page: today's plan, interview dates and the final stretch, a focus company,
// and backups (a file, a file kept up to date automatically, or a link to another device).
// Loaded by index.html after lw.js and the data files.
(() => {
  const { esc, iso, daysTo, plural, interviews, focus, weakPatterns, toast } = LW;
  const B = window.LW_BANK, $ = id => document.getElementById(id);
  if (!B || !$('today')) return;
  const COMPANIES = B.behavioural.companies;

  document.head.append(Object.assign(document.createElement('style'), { textContent: `
    .hbox{margin-top:22px;padding:14px 16px;border:2px solid var(--line);background:var(--bg)}.hbox h3{margin:0 0 4px;font-size:20px;font-weight:500}
    .hrow{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;margin-top:10px}
    .hrow input,.hrow select{font:inherit;font-size:16px;padding:6px 8px;border:1px solid var(--line);background:var(--bg);color:var(--ink);min-height:44px}
    .hlist{list-style:none;padding:0;margin:8px 0 0}.hlist li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;padding:8px 0;border-top:1px solid var(--plane)}
    .hlist b{font-weight:500}.hlist .n{font-size:28px;font-weight:500;line-height:1;font-variant-numeric:tabular-nums}
    .stretch{margin-top:18px;padding:14px 16px;background:var(--y);color:#111;border:2px solid #111}.stretch b{font-weight:500}.stretch a{color:#111}
    .plan{list-style:none;padding:0;margin:8px 0 0}.plan li{padding:10px 0;border-top:1px solid var(--plane);display:grid;gap:2px}.plan .k{font-size:13px;color:var(--mute)}
    .hcols{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:0 22px}
    .linkbtn{font:inherit;background:none;border:0;padding:0;color:inherit;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
    .hcheck{display:flex;gap:10px;align-items:center;cursor:pointer;margin-top:10px}.hcheck input{width:22px;height:22px}` }));

  // ---- today: final stretch, plan, interviews, focus ----------------------------------
  $('today').insertAdjacentHTML('afterend', `<div id="stretch"></div>
    <p style="margin:12px 0 0"><a href="practice/stats/">Your stats: activity, weak spots and the week ahead →</a></p>
    <div class="hcols"><div class="hbox" id="planBox"><h3>Today's plan</h3><p class="small mute" id="planNote" style="margin:0"></p><ul class="plan" id="plan"></ul></div>
    <div class="hbox"><h3>Interviews</h3><p class="small mute" style="margin:0">Add your interview dates: the plan counts down, and the last two weeks switch to re-solves and mock rounds.</p>
      <ul class="hlist" id="ivList"></ul>
      <div class="hrow"><input id="ivName" list="ivCos" placeholder="Company" aria-label="Company" style="flex:1 1 140px"><datalist id="ivCos">${COMPANIES.map(c => `<option>${esc(c)}</option>`).join('')}</datalist>
        <input type="date" id="ivDate" aria-label="Interview date" min="${iso()}"><button class="btn" type="button" id="ivAdd">Add</button></div>
      <div class="hrow"><label for="focus">Focus company</label><select id="focus"><option value="">None</option>${COMPANIES.map(c => `<option>${esc(c)}</option>`).join('')}</select></div>
      <p class="small mute" id="focusNote" style="margin:6px 0 0"></p></div></div>`);

  function drawInterviews() {
    const all = interviews();
    $('ivList').innerHTML = all.map(x => { const n = daysTo(x.date);
      return `<li><div><b>${esc(x.name)}</b><div class="small mute">${new Date(x.date + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'long' })}</div></div>
        <div style="display:flex;gap:12px;align-items:center"><span><span class="n">${n === 0 ? 'Today' : n}</span>${n ? ` <span class="small mute">${n === 1 ? 'day' : 'days'}</span>` : ''}</span>
        <button class="btn" type="button" data-cal="${esc(x.id)}" aria-label="Add ${esc(x.name)} to your calendar">Calendar</button><button class="btn" type="button" data-iv="${esc(x.id)}" aria-label="Remove ${esc(x.name)}">✕</button></div></li>`; }).join('');
    const next = all[0], n = next && daysTo(next.date);
    $('stretch').innerHTML = next && n <= 14 ? `<div class="stretch"><b>Final stretch: ${n === 0 ? `${esc(next.name)} is today` : `${plural(n, 'day')} to ${esc(next.name)}`}.</b>
      No new topics now. Re-solve what's due, run a mock round every other day, and review your stories and numbers.
      <a href="practice/log/">Re-solves</a> · <a href="practice/mock/">Mock round</a> · <a href="behavioural/">Stories</a> · <button type="button" class="linkbtn" id="calMock">Put tomorrow's mock round in my calendar</button>${companyPage(next.name) ? ` · <a href="${companyPage(next.name)}">${esc(next.name)} guide</a>` : ''}</div>` : '';
    const f = focus();
    $('focus').value = f;
    $('focusNote').innerHTML = f ? `Behavioural practice, mock rounds and today's design question lean towards ${esc(f)}. <a href="${companyPage(f)}">${esc(f)} guide →</a>` : 'Pick one to tailor behavioural questions, mock rounds and design questions.';
  }
  const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const companyPage = name => { const c = COMPANIES.find(x => x.toLowerCase() === String(name).toLowerCase()); return c ? `companies/${slug(c)}/` : ''; };
  $('ivAdd').addEventListener('click', () => {
    const name = $('ivName').value.trim(), date = $('ivDate').value;
    if (!name || !date) return toast('Add the company and the date');
    const all = LW.read('lw-interviews-v1', []) || [];
    all.push({ id: 'i' + Date.now(), name, date, at: Date.now() });
    LW.write('lw-interviews-v1', all);
    const company = COMPANIES.find(c => c.toLowerCase() === name.toLowerCase());
    if (company && !focus()) LW.write('lw-focus-v1', company);
    $('ivName').value = ''; $('ivDate').value = '';
    drawInterviews(); drawPlan(); toast(`Added: ${plural(daysTo(date), 'day')} to go`);
  });
  $('ivList').addEventListener('click', e => {
    const c = e.target.closest('[data-cal]');
    if (c) { const x = interviews().find(i => i.id === c.dataset.cal); if (x) LW.P.addToCalendar({ title: `${x.name} interview`, start: new Date(x.date + 'T09:00'), allDay: true, details: 'Added from Loopwise interview prep. Final stretch: re-solves, mock rounds every other day, stories and numbers.' }); return; }
    const b = e.target.closest('[data-iv]'); if (!b) return;
    LW.write('lw-interviews-v1', (LW.read('lw-interviews-v1', []) || []).filter(x => x.id !== b.dataset.iv));
    drawInterviews(); drawPlan();
  });
  $('stretch').addEventListener('click', e => {
    if (!e.target.closest('#calMock')) return;
    const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(19, 0, 0, 0);
    LW.P.addToCalendar({ title: 'Mock interview round', start: d, mins: 60, details: `Timed mock round before ${interviews()[0]?.name || 'your interview'}: ${LW.ROOT}practice/mock/` });
  });
  $('focus').addEventListener('change', e => { LW.write('lw-focus-v1', e.target.value); drawInterviews(); drawPlan(); });

  // ---- today's plan: the same picks all day (a generator seeded with the date) ---------
  const seeded = seed => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  function drawPlan() {
    const rnd = seeded([...iso()].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 2147483647);
    const pick = a => a[Math.floor(rnd() * a.length)];
    const due = LW.resolvesDue(), next = interviews()[0], stretch = next && daysTo(next.date) <= 14, f = focus();
    const logged = new Set(LW.logEntries().map(e => (e.problem.match(/leetcode\.com\/problems\/([^/]+)/) || e.problem.match(/^(\d+)/) || [])[1]).filter(Boolean).map(String));
    const fresh = p => p.problems.filter(x => !logged.has(x.slug) && !logged.has(String(x.n)));
    const items = [];
    // Library pages due for a spaced review (learn.js in the Library keeps the schedule).
    const lib = LW.read('lw-lib-v1', {}) || {}, rv = Object.entries(lib.rv || {}).filter(([k, r]) => r.due && r.due <= iso() && lib.read?.[k]).sort((a, b) => (a[1].due > b[1].due ? 1 : -1));
    if (rv.length) items.push({ k: 'Library review', h: `<a href="library/${esc(rv[0][0])}">${rv.length === 1 ? '1 page' : `${rv.length} pages`} due for review</a>${rv.length > 1 ? ' · <a href="library/">all</a>' : ''}`, n: 'Blurt what you remember before you skim it: recalling it is what makes it stick.' });
    if (due.length) items.push({ k: 'Re-solve', h: `<a href="practice/log/">${plural(due.length, 'problem')} due for a re-solve</a>`, n: 'From scratch, without your old code.' });
    let why = '';
    if (!stretch) {
      // Weakest patterns first; with no log yet, patterns you haven't tried, in course order.
      const weak = weakPatterns().filter(w => w.rate < 0.8).map(w => B.dsa.patterns.find(p => p.id === w.id)).filter(p => p && fresh(p).length);
      const tried = new Set(LW.logEntries().map(e => e.pattern));
      const untried = B.dsa.patterns.filter(p => !tried.has(p.id) && fresh(p).length);
      const pats = [...weak.slice(0, 2), ...untried].slice(0, 3);
      why = weak.length ? `Problems from your weakest patterns (${weak.slice(0, 2).map(p => p.name).join(', ')}) that you haven't logged yet.` : 'New patterns, in course order. Log each problem so tomorrow\'s plan can target your weak spots.';
      pats.forEach(p => { const x = fresh(p)[0], url = `https://leetcode.com/problems/${x.slug}/`;
        items.push({ k: p.name, h: `<a href="${url}">LC ${x.n} · ${esc(x.slug.replace(/-/g, ' '))}</a>`, n: `<a href="practice/log/?add=${encodeURIComponent(url)}">Log it when you're done</a>` }); });
    } else {
      why = `Final stretch for ${esc(next.name)}: no new problems. Re-solves, a mock round every other day, and keep your answers sharp.`;
      // Every other day: done today, a rest day, or due. Suggest the round that needs it most.
      const mocks = LW.read('lw-mock-v1', []), last = mocks[0]?.date, ago = last ? daysTo(last) * -1 : null;
      const NAMES = { coding: 'coding', design: 'system design', behavioural: 'behavioural', dig: 'dig-deeper', estimation: 'estimation', deepdive: 'deep dive', debug: 'debugging', ood: 'low-level design', practical: 'practical coding', loop: 'full loop', voice: 'voice' };
      const back = mocks.find(m => m.again && m.again <= iso());
      const avg = m => { const a = mocks.filter(x => x.mode === m).slice(0, 5); return a.length ? a.reduce((s, x) => s + x.score / x.of, 0) / a.length : -1; };
      const weakest = ['coding', 'design', 'behavioural'].sort((a, b) => avg(a) - avg(b))[0];
      const kind = back ? `the ${NAMES[back.mode] || back.mode} round you scored low on` : `a ${NAMES[weakest]} round${avg(weakest) >= 0 ? ', your weakest' : ''}`;
      const status = ago === 0 ? `Done today (${mocks.filter(m => m.date === iso()).length}). Next one the day after tomorrow.`
        : ago === 1 ? 'You did one yesterday: rest from mocks today, next one tomorrow.'
        : ago == null ? `No mock rounds yet: start with ${kind}.` : `Last one ${plural(ago, 'day')} ago: run ${kind} today.`;
      items.push({ k: 'Mock round', h: ago === 0 || ago === 1 ? `<a href="practice/mock/">Mock interview</a> · ${ago === 0 ? 'done' : 'rest day'}` : '<a href="practice/mock/"><b>Run a timed round today</b></a>', n: status });
    }
    const dq = B.design.questions.filter(q => !f || q.companies.includes(f));
    const d = pick(dq.length ? dq : B.design.questions);
    items.push({ k: `Design question${f && dq.length ? ` · asked at ${esc(f)}` : ''}`, h: `Design: ${esc(d.name)}`, n: `Strong answers cover ${esc(d.focus)}.` });
    const bq = B.behavioural.questions.filter(q => !f || q.companies.includes(f));
    items.push({ k: 'Behavioural', h: `<a href="behavioural/?practice">${esc(pick(bq.length ? bq : B.behavioural.questions).q)}</a>`, n: 'Answer it aloud in under 3 minutes; record it if you can.' });
    $('planNote').innerHTML = why;
    $('plan').innerHTML = items.map(i => `<li><span class="k">${i.k}</span><span>${i.h}</span><span class="small mute">${i.n}</span></li>`).join('');
  }
  drawInterviews(); drawPlan();
  addEventListener('pageshow', () => { drawInterviews(); drawPlan(); });
  window.LWHome = { redraw: () => { drawInterviews(); drawPlan(); } };

  // ---- backups: every progress key, plus two ways to move it ---------------------------
  const acts = $('exp')?.closest('.acts');
  if (!acts || LW.inApp) return;   // the app has automatic backup and sync of its own
  acts.insertAdjacentHTML('beforeend', `<button class="btn" type="button" id="autoFile" hidden>Keep a backup file up to date</button><button class="btn" type="button" id="xfer">Move to another device</button>`);
  acts.insertAdjacentHTML('afterend', `<p class="small mute" id="autoNote" style="margin:8px 0 0"></p><div id="xferBox"></div>`);

  // A file kept up to date (Chrome and Edge): chosen once, rewritten a few seconds after
  // each change while the site is open. The file handle is kept in IndexedDB.
  const canPick = 'showSaveFilePicker' in window;
  const idb = () => new Promise((res, rej) => { const r = indexedDB.open('lw-files', 1); r.onupgradeneeded = () => r.result.createObjectStore('h'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const hget = async () => { const d = await idb(); return new Promise(res => { const q = d.transaction('h').objectStore('h').get('backup'); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); };
  const hput = async h => { const d = await idb(); return new Promise(res => { const t = d.transaction('h', 'readwrite'); h ? t.objectStore('h').put(h, 'backup') : t.objectStore('h').delete('backup'); t.oncomplete = res; }); };
  let handle = null, timer = null;
  async function writeFile() {
    if (!handle) return;
    try {
      if ((await handle.queryPermission({ mode: 'readwrite' })) !== 'granted') { note(`Saving to “${handle.name}” is paused: click “Keep a backup file up to date” to allow it again.`); return; }
      const w = await handle.createWritable(); await w.write(JSON.stringify(LW.backupData(), null, 1)); await w.close();
      LW.write('lw-autofile-at', Date.now()); note();
    } catch (e) { note(`Could not write “${handle.name}”.`); }
  }
  const note = msg => { $('autoNote').textContent = msg || (handle ? `Your progress is saved to “${handle.name}” after every change${LW.read('lw-autofile-at') ? `, last at ${new Date(LW.read('lw-autofile-at')).toLocaleTimeString()}` : ''}. Restore from backup takes that file.` : ''); };
  if (canPick) {
    $('autoFile').hidden = false;
    hget().then(h => { handle = h; note(); if (h) $('autoFile').textContent = 'Backup file: change or stop'; });
    $('autoFile').onclick = async () => {
      if (handle && (await handle.queryPermission({ mode: 'readwrite' })) !== 'granted') { if ((await handle.requestPermission({ mode: 'readwrite' })) === 'granted') return writeFile(); }
      try {
        handle = await showSaveFilePicker({ suggestedName: 'interview-prep-backup.json', types: [{ description: 'Backup', accept: { 'application/json': ['.json'] } }] });
        await hput(handle); $('autoFile').textContent = 'Backup file: change or stop'; await writeFile(); toast('Your progress is saved to that file after every change');
      } catch (e) { if (e.name !== 'AbortError') toast('Could not use that file'); }
    };
    // Any change to progress, in this tab or another, rewrites the file a few seconds later.
    const soon = () => { clearTimeout(timer); timer = setTimeout(writeFile, 3000); };
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { set.call(this, k, v); if (this === localStorage && LW.isProgress(k) && k !== 'lw-autofile-at') soon(); };
    addEventListener('storage', e => { if (e.key && LW.isProgress(e.key)) soon(); });
  }

  // A link that carries everything to another device: gzip, base64url, in the #fragment
  // (which browsers never send to the server).
  const b64u = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  $('xfer').onclick = async () => {
    const raw = new TextEncoder().encode(JSON.stringify(LW.backupData()));
    const packed = await pipe(raw, new CompressionStream('gzip'));
    let s = ''; for (let i = 0; i < packed.length; i += 8192) s += String.fromCharCode(...packed.subarray(i, i + 8192));
    const url = `${location.origin}${location.pathname}#move=${btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
    $('xferBox').innerHTML = `<div class="hbox"><h3>Move your progress</h3><p class="small" style="margin:0">Open this link on the other device (${Math.round(url.length / 1024)} KB). It replaces that device's progress with this one's. Anyone with the link can read your progress, so send it only to yourself.</p>
      <div class="hrow"><input type="text" readonly value="${esc(url)}" id="xferUrl" style="flex:1 1 220px"><button class="btn" type="button" id="xferCopy">Copy link</button>${navigator.share ? '<button class="btn" type="button" id="xferShare">Share</button>' : ''}</div></div>`;
    $('xferCopy').onclick = () => { navigator.clipboard.writeText(url).then(() => toast('Link copied'), () => { $('xferUrl').select(); toast('Select the link and copy it'); }); };
    if ($('xferShare')) $('xferShare').onclick = () => navigator.share({ title: 'Interview prep progress', url }).catch(() => {});
  };
  // Arriving with a #move= link: ask first, then restore.
  const m = location.hash.match(/^#move=([A-Za-z0-9_-]+)$/);
  if (m) {
    history.replaceState(null, '', location.pathname);
    pipe(unb64u(m[1]), new DecompressionStream('gzip')).then(raw => {
      const d = JSON.parse(new TextDecoder().decode(raw));
      if (d.app !== 'interview-prep') throw 0;
      $('xferBox').innerHTML = `<div class="hbox stretch"><b>Progress from another device</b>, saved ${new Date(d.saved).toLocaleString()}. Restoring it replaces the progress in this browser.
        <div class="hrow"><button class="btn" type="button" id="xferYes">Restore it</button><button class="btn" type="button" id="xferNo">Not now</button></div></div>`;
      $('xferBox').scrollIntoView({ block: 'center' });
      $('xferYes').onclick = () => { const n = LW.restoreData(d); toast(`Restored ${n} parts of your progress`); setTimeout(() => location.reload(), 700); };
      $('xferNo').onclick = () => { $('xferBox').innerHTML = ''; };
    }).catch(() => toast('That link is damaged: copy it again from the other device', 4000));
  }
})();
