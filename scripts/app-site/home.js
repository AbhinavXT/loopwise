// Loopwise app only, home page: loaded by extras.js.
// - backup and sync settings, app version and update check
// - "Download progress backup" saves everything (the website's version leaves out the
//   Library, interviews and settings); "Restore from backup" takes either file
// - interview dates with a countdown, and the final stretch in the last 14 days
// - a focus company that the practice pages lean towards
// - today's plan: problems picked from your weak spots, a design question, re-solves
// - weekly summary switch
(() => {
  const { app, $, esc, toast, css, readJSON, iso, info, isProgress, snapshot, restoreFrom, weakPatterns, interviews, focus } = window.LWApp;
  const LW = window.LW, B = window.LW_BANK;
  if (!LW || !B) return;
  const COMPANIES = B.behavioural.companies;
  const daysTo = d => Math.round((new Date(d + 'T00:00') - new Date(iso() + 'T00:00')) / 864e5);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  css(`.app-box{margin-top:22px;padding:14px 16px;border:2px solid var(--line);background:var(--bg)}.app-box h3{margin:0 0 4px;font-size:18px;font-weight:500}
    .linkbtn{font:inherit;background:none;border:0;padding:0;color:inherit;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
    .app-row{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;margin-top:10px}
    .app-row input,.app-row select{font:inherit;font-size:16px;padding:6px 8px;border:1px solid var(--line);background:var(--bg);color:var(--ink);min-height:44px}
    .app-list{list-style:none;padding:0;margin:8px 0 0}.app-list li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;padding:8px 0;border-top:1px solid var(--plane)}
    .app-list b{font-weight:500}.app-list .n{font-size:28px;font-weight:500;line-height:1;font-variant-numeric:tabular-nums}
    .stretch{margin-top:18px;padding:14px 16px;background:var(--y);color:#111;border:2px solid #111}.stretch b{font-weight:500}.stretch a{color:#111}
    .plan{list-style:none;padding:0;margin:8px 0 0}.plan li{padding:10px 0;border-top:1px solid var(--plane);display:grid;gap:2px}.plan .k{font-size:13px;color:var(--mute)}
    .app-check{display:flex;gap:10px;align-items:center;cursor:pointer;margin-top:10px}.app-check input{width:22px;height:22px}`);

  // ---- today: stretch banner, stats link, plan, interviews, focus ---------------------
  const today = $('today');
  if (today) {
    today.insertAdjacentHTML('afterend', `<div id="stretch"></div>
      <p style="margin:12px 0 0"><a href="app/stats/">Your stats: activity, weak spots and the week ahead →</a></p>
      <div class="app-box" id="planBox"><h3>Today's plan</h3><p class="small mute" id="planNote" style="margin:0"></p><ul class="plan" id="plan"></ul></div>
      <div class="app-box"><h3>Interviews</h3><p class="small mute" style="margin:0">Add your interview dates: the home page and the widget count down, and the last two weeks switch to re-solves and mock rounds.</p>
        <ul class="app-list" id="ivList"></ul>
        <div class="app-row"><input id="ivName" list="ivCos" placeholder="Company" aria-label="Company" style="flex:1 1 140px"><datalist id="ivCos">${COMPANIES.map(c => `<option>${esc(c)}</option>`).join('')}</datalist>
          <input type="date" id="ivDate" aria-label="Interview date" min="${iso()}"><button class="btn" type="button" id="ivAdd">Add</button></div>
        <div class="app-row"><label for="focus">Focus company</label><select id="focus"><option value="">None</option>${COMPANIES.map(c => `<option>${esc(c)}</option>`).join('')}</select></div>
        <p class="small mute" id="focusNote" style="margin:6px 0 0"></p></div>`);
  }

  function drawInterviews() {
    const all = interviews();
    $('ivList').innerHTML = all.map(x => { const n = daysTo(x.date);
      return `<li><div><b>${esc(x.name)}</b><div class="small mute">${new Date(x.date + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'long' })}</div></div>
        <div style="display:flex;gap:12px;align-items:center"><span><span class="n">${n === 0 ? 'Today' : n}</span>${n ? ` <span class="small mute">${n === 1 ? 'day' : 'days'}</span>` : ''}</span>
        <button class="btn" type="button" data-iv="${esc(x.id)}" aria-label="Remove ${esc(x.name)}">✕</button></div></li>`; }).join('');
    const next = all[0], n = next && daysTo(next.date);
    $('stretch').innerHTML = next && n <= 14 ? `<div class="stretch"><b>Final stretch: ${n === 0 ? `${esc(next.name)} is today` : `${plural(n, 'day')} to ${esc(next.name)}`}.</b>
      No new topics now. Re-solve what's due, run a mock round every other day, and review your stories and numbers.
      <a href="practice/log/">Re-solves</a> · <a href="practice/mock/">Mock round</a> · <a href="behavioural/">Stories</a></div>` : '';
    // The focus company follows the next interview unless you picked one.
    const f = focus();
    $('focus').value = f;
    $('focusNote').textContent = f ? `Behavioural practice, mock rounds and today's design question lean towards ${f}. (The course has no per-company LeetCode lists, so problems stay pattern-based.)` : 'Pick one to tailor behavioural questions, mock rounds and design questions.';
  }
  $('ivAdd')?.addEventListener('click', () => {
    const name = $('ivName').value.trim(), date = $('ivDate').value;
    if (!name || !date) return toast('Add the company and the date');
    const all = readJSON('lw-interviews-v1', []) || [];
    all.push({ id: 'i' + Date.now(), name, date, at: Date.now() });
    localStorage.setItem('lw-interviews-v1', JSON.stringify(all));
    const company = COMPANIES.find(c => c.toLowerCase() === name.toLowerCase());
    if (company && !focus()) localStorage.setItem('lw-focus-v1', JSON.stringify(company));
    $('ivName').value = ''; $('ivDate').value = '';
    drawInterviews(); drawPlan(); toast(`Added: ${plural(daysTo(date), 'day')} to go`);
  });
  $('ivList')?.addEventListener('click', e => {
    const b = e.target.closest('[data-iv]'); if (!b) return;
    localStorage.setItem('lw-interviews-v1', JSON.stringify((readJSON('lw-interviews-v1', []) || []).filter(x => x.id !== b.dataset.iv)));
    drawInterviews(); drawPlan();
  });
  $('focus')?.addEventListener('change', e => { localStorage.setItem('lw-focus-v1', JSON.stringify(e.target.value)); drawInterviews(); drawPlan(); });

  // ---- today's plan ------------------------------------------------------------------
  // The same picks all day: a small random generator seeded with the date.
  const seeded = seed => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  function drawPlan() {
    const rnd = seeded([...iso()].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 2147483647);
    const pick = a => a[Math.floor(rnd() * a.length)];
    const due = LW.resolvesDue(), next = interviews()[0], stretch = next && daysTo(next.date) <= 14, f = focus();
    const logged = new Set(LW.logEntries().map(e => (e.problem.match(/leetcode\.com\/problems\/([^/]+)/) || e.problem.match(/^(\d+)/) || [])[1]).filter(Boolean).map(String));
    const fresh = p => p.problems.filter(x => !logged.has(x.slug) && !logged.has(String(x.n)));
    const items = [];
    if (due.length) items.push({ k: 'Re-solve', h: `<a href="practice/log/">${plural(due.length, 'problem')} due for a re-solve</a>`, n: 'From scratch, without your old code.' });
    let why = '';
    if (!stretch) {
      // Weakest patterns first; with no log yet, patterns you haven't tried, in course order.
      const weak = weakPatterns(LW).filter(w => w.rate < 0.8).map(w => B.dsa.patterns.find(p => p.id === w.id)).filter(p => p && fresh(p).length);
      const tried = new Set(LW.logEntries().map(e => e.pattern));
      const untried = B.dsa.patterns.filter(p => !tried.has(p.id) && fresh(p).length);
      const pats = [...weak.slice(0, 2), ...untried].slice(0, 3);
      why = weak.length ? `Problems from your weakest patterns (${weak.slice(0, 2).map(p => p.name).join(', ')}) that you haven't logged yet.` : 'New patterns, in course order. Log each problem so tomorrow\'s plan can target your weak spots.';
      pats.forEach(p => { const x = fresh(p)[0], url = `https://leetcode.com/problems/${x.slug}/`;
        items.push({ k: p.name, h: `<a href="${url}">LC ${x.n} · ${esc(x.slug.replace(/-/g, ' '))}</a>`, n: `<a href="practice/log/?add=${encodeURIComponent(url)}">Log it when you're done</a>` }); });
    } else {
      why = `Final stretch for ${esc(next.name)}: no new problems. Re-solves, one mock round, and keep your answers sharp.`;
      // Every other day: done today, due today, or tomorrow. Suggest the round that needs it most.
      const mocks = readJSON('lw-mock-v1', []), last = mocks[0]?.date, ago = last ? Math.round((new Date(iso()) - new Date(last)) / 864e5) : null;
      const NAMES = { coding: 'coding', design: 'system design', behavioural: 'behavioural', dig: 'dig-deeper', estimation: 'estimation', deepdive: 'deep dive', debug: 'debugging', ood: 'low-level design', practical: 'practical coding', loop: 'full loop' };
      const back = mocks.find(m => m.again && m.again <= iso());
      const avg = m => { const a = mocks.filter(x => x.mode === m).slice(0, 5); return a.length ? a.reduce((s, x) => s + x.score / x.of, 0) / a.length : -1; };
      const weakest = ['coding', 'design', 'behavioural'].sort((a, b) => avg(a) - avg(b))[0];
      const kind = back ? `the ${NAMES[back.mode] || back.mode} round you scored low on` : `a ${NAMES[weakest]} round${avg(weakest) >= 0 ? ', your weakest' : ''}`;
      const status = ago === 0 ? `Done today (${mocks.filter(m => m.date === iso()).length}). Next one the day after tomorrow.`
        : ago === 1 ? 'You did one yesterday: rest from mocks today, next one tomorrow.'
        : ago == null ? `No mock rounds yet: start with ${kind}.` : `Last one ${plural(ago, 'day')} ago: run ${kind} today.`;
      items.push({ k: 'Mock round', h: ago === 0 || ago === 1 ? `<a href="practice/mock/">Mock interview</a> · ${ago === 0 ? 'done' : 'rest day'}` : `<a href="practice/mock/"><b>Run a timed round today</b></a>`, n: status });
    }
    const dq = B.design.questions.filter(q => !f || q.companies.includes(f));
    const d = pick(dq.length ? dq : B.design.questions);
    items.push({ k: `Design question${f && dq.length ? ` · asked at ${esc(f)}` : ''}`, h: `Design: ${esc(d.name)}`, n: `Strong answers cover ${esc(d.focus)}.` });
    const bq = B.behavioural.questions.filter(q => !f || q.companies.includes(f));
    items.push({ k: 'Behavioural', h: `<a href="behavioural/?practice">${esc(pick(bq.length ? bq : B.behavioural.questions).q)}</a>`, n: 'Answer it aloud in under 3 minutes; record it if you can.' });
    $('planNote').innerHTML = why;
    $('plan').innerHTML = items.map(i => `<li><span class="k">${i.k}</span><span>${i.h}</span><span class="small mute">${i.n}</span></li>`).join('');
  }
  if (today) { drawInterviews(); drawPlan(); addEventListener('pageshow', () => { drawInterviews(); drawPlan(); }); }

  // ---- weekly summary switch, next to the daily reminder -------------------------------
  const weeklyAt = $('remind') || today;
  weeklyAt?.insertAdjacentHTML('afterend', `<label class="app-check"><input type="checkbox" id="weekly"> Weekly summary on Sundays: study days, cards, problems and your weakest pattern</label>`);
  const paintWeekly = () => { if ($('weekly')) $('weekly').checked = app.getWeeklySummary(); };
  window.onLoopwiseWeekly = paintWeekly;
  paintWeekly();
  $('weekly')?.addEventListener('change', e => app.setWeeklySummary(e.target.checked));

  // ---- backup, sync, version ---------------------------------------------------------
  const acts = $('exp')?.closest('.acts');
  if (acts) {
    acts.insertAdjacentHTML('afterend', `<div class="app-box" id="autob"><h3>Automatic backup and sync</h3>
      <p class="small mute" id="abNote" style="margin:0"></p>
      <div class="acts"><button class="btn" type="button" id="abFolder"></button><button class="btn" type="button" id="abClear" hidden>Stop saving to the folder</button></div>
      <label class="app-check" id="syncRow" hidden><input type="checkbox" id="sync"> Sync with my other devices through this folder</label>
      <p class="small mute" id="syncNote" style="margin:6px 0 0" hidden></p></div>
      <p class="small mute" style="margin-top:18px">Loopwise ${esc(app.appVersion())} · <button type="button" class="linkbtn" id="upd">Check for updates</button></p>`);
    const paint = () => {
      const i = info();
      const at = i.savedAt ? new Date(i.savedAt).toLocaleString() : 'not yet';
      $('abNote').textContent = `Your progress is saved on this phone after every change (last: ${at}) and to your Google account backup if it is on. ` +
        (i.folder ? `A copy is also kept in “${i.folder}” as Loopwise backup.json, with your last 20 recordings. It stays if you uninstall the app; to bring it back, use Restore from backup.`
          : 'Pick a folder to keep a copy, and your recordings, that stay even if you uninstall the app.');
      $('abFolder').textContent = i.folder ? 'Change folder' : 'Also save to a folder';
      $('abClear').hidden = !i.folder;
      $('syncRow').hidden = $('syncNote').hidden = !i.folder;
      $('sync').checked = !!i.sync;
      $('syncNote').textContent = 'Turn this on on each device, with the same folder kept in sync between them by another app (Syncthing, or a cloud storage app that offers folders). Progress merges when the app opens. Something deleted on one device can come back from another.';
    };
    window.onLoopwiseBackup = paint;
    paint();
    $('abFolder').onclick = () => app.chooseBackupFolder();
    $('abClear').onclick = () => app.clearBackupFolder();
    $('sync').onchange = e => app.setSync(e.target.checked);
    $('upd').onclick = () => { toast('Checking GitHub for a new version…'); app.checkForUpdates(); };

    // Download: everything, in the website's format (which ignores what it doesn't know).
    $('exp').addEventListener('click', e => {
      e.stopImmediatePropagation();
      const data = { app: 'interview-prep', saved: new Date().toISOString() };
      Object.entries(snapshot()).forEach(([k, v]) => { try { data[k] = JSON.parse(v); } catch (err) {} });
      app.saveFile('interview-prep-progress-' + iso() + '.json', JSON.stringify(data, null, 1));
    }, { capture: true });

    // Restore: either backup file, every progress key in it. Anything else goes to the
    // page's own handler, which reports that it isn't a backup.
    const imp = $('imp');
    imp?.addEventListener('change', async e => {
      const f = imp.files[0];
      if (!f) return;
      e.stopImmediatePropagation();
      let d = null;
      try { d = JSON.parse(await f.text()); } catch (err) {}
      imp.value = '';
      if (d && d.app === 'loopwise-auto' && d.data) return restoreFrom(d, `Progress restored from the backup of ${new Date(d.saved).toLocaleString()}`);
      if (d && d.app === 'interview-prep') {
        const data = Object.fromEntries(Object.entries(d).filter(([k, v]) => isProgress(k) && v && typeof v === 'object').map(([k, v]) => [k, JSON.stringify(v)]));
        if (Object.keys(data).length) return restoreFrom({ data }, `Restored ${Object.keys(data).length} parts of your progress`);
      }
      imp.onchange?.({ target: { files: [f], set value(v) {} } });
    }, { capture: true });
  }
})();
