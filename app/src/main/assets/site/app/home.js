// Loopwise app only, home page: loaded by extras.js. The website's own home code
// (common/home.js) draws today's plan, the interviews and the focus company; this adds:
// - automatic backup and sync settings, the app version and the update check
// - restoring from the app's own backup file (Loopwise backup.json)
// - the weekly summary switch, next to the daily reminder
// - finding interviews already in the phone's calendar
(() => {
  const { app, $, esc, toast, css, info, restoreFrom } = window.LWApp;
  const LW = window.LW, B = window.LW_BANK;
  if (!LW || !B) return;

  css(`.app-box{margin-top:22px;padding:14px 16px;border:1px solid var(--line);border-radius:var(--r);background:var(--bg)}.app-box h3{margin:0 0 4px;font-size:18px;font-weight:500}
    .linkbtn{font:inherit;background:none;border:0;padding:0;color:inherit;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
    .app-check{display:flex;gap:10px;align-items:center;cursor:pointer;margin-top:10px}.app-check input{width:22px;height:22px}
    .calhits{list-style:none;padding:0;margin:8px 0 0}.calhits li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;padding:8px 0;border-top:1px solid var(--plane)}`);

  // The website's "Get the Android app" section: this is it.
  $('android')?.remove();

  // ---- interviews from the calendar ------------------------------------------------------
  const COMPANIES = B.behavioural.companies;
  const ivRow = $('ivAdd')?.closest('.hrow');
  if (ivRow) {
    ivRow.insertAdjacentHTML('afterend', `<p style="margin:10px 0 0"><button type="button" class="linkbtn" id="calFind">Find interviews in my calendar</button></p><div id="calOut"></div>`);
    const guess = title => COMPANIES.find(c => new RegExp(`\\b${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(title)) || '';
    const have = () => new Set((LW.read('lw-interviews-v1', []) || []).map(x => x.date + '|' + x.name.toLowerCase()));
    window.onLoopwiseCalendar = json => {
      let r = {};
      try { r = JSON.parse(json); } catch (e) {}
      const out = $('calOut');
      if (r.error) { out.innerHTML = `<p class="small">${esc(r.error)}</p>`; return; }
      const known = have();
      const hits = (r.events || []).map(e => ({ ...e, name: guess(e.title) || e.title.replace(/\s*[-–:|]?\s*(interview|onsite|on-site|phone screen|loop).*$/i, '').trim() || e.title }))
        .filter(e => !known.has(e.date + '|' + e.name.toLowerCase()));
      out.innerHTML = hits.length ? `<ul class="calhits">${hits.map((e, i) => `<li><span><b>${esc(e.name)}</b> · ${esc(new Date(e.date + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'long' }))}${e.time ? ' ' + esc(e.time) : ''}<br><span class="small mute">${esc(e.title)}</span></span>
          <button class="btn" type="button" data-cal-add="${i}">Add</button></li>`).join('')}</ul>`
        : `<p class="small mute">${(r.events || []).length ? 'The interviews in your calendar are already here.' : 'No events with “interview”, “onsite”, “phone screen” or “loop” in the next six months.'}</p>`;
      out.onclick = e => {
        const b = e.target.closest('[data-cal-add]'); if (!b) return;
        const h = hits[+b.dataset.calAdd];
        const all = LW.read('lw-interviews-v1', []) || [];
        all.push({ id: 'i' + Date.now(), name: h.name, date: h.date, at: Date.now() });
        LW.write('lw-interviews-v1', all);
        if (COMPANIES.includes(h.name) && !LW.focus()) LW.write('lw-focus-v1', h.name);
        b.closest('li').remove();
        window.LWHome?.redraw();
        toast(`Added ${h.name}`);
      };
    };
    $('calFind').onclick = () => { $('calOut').innerHTML = '<p class="small mute">Looking…</p>'; app.findCalendarInterviews(); };
  }

  // ---- weekly summary switch, next to the daily reminder -------------------------------
  const weeklyAt = $('remind') || $('today');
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
      <p class="small mute" style="margin-top:18px">Loopwise ${esc(app.appVersion())}${app.updatesFromGitHub?.() === false ? '' : ' · <button type="button" class="linkbtn" id="upd">Check for updates</button>'}</p>`);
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
    if ($('upd')) $('upd').onclick = () => { toast('Checking GitHub for a new version…'); app.checkForUpdates(); };

    // Restore: the app's own backup file (Loopwise backup.json) here; the website's own
    // format goes on to the page's handler.
    const imp = $('imp');
    imp?.addEventListener('change', async e => {
      const f = imp.files[0];
      if (!f) return;
      e.stopImmediatePropagation();
      let d = null;
      try { d = JSON.parse(await f.text()); } catch (err) {}
      if (d && d.app === 'loopwise-auto' && d.data) {
        imp.value = '';
        return restoreFrom(d, `Progress restored from the backup of ${new Date(d.saved).toLocaleString()}`);
      }
      imp.onchange?.({ target: { files: [f] } });
      imp.value = '';
    }, { capture: true });
  }
})();
