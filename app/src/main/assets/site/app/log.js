// Loopwise app only, problem log: loaded by extras.js.
// Import from LeetCode: your recent accepted solutions (public profile, username only),
// each filed under the pattern the course lists it under, with how it went for you.
(() => {
  const { app, $, esc, toast, css } = window.LWApp;
  const LW = window.LW, B = window.LW_BANK;
  if (!LW || !B || !app.leetcodeRecent) return;
  const form = $('f');
  if (!form) return;
  const USER = 'lw-leetcode-user';

  css(`.lcbox{margin-top:18px;padding:14px 16px;border:2px solid var(--line)}.lcbox h3{margin:0 0 4px;font-size:18px;font-weight:500}
    .lcrow{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:10px}
    .lcrow input,.lcbox select{font:inherit;font-size:16px;padding:6px 8px;border:1px solid var(--line);background:var(--bg);color:var(--ink);min-height:44px}
    .lclist{list-style:none;padding:0;margin:10px 0 0}.lclist li{display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 10px;align-items:center;padding:10px 0;border-top:1px solid var(--plane)}
    .lclist input[type=checkbox]{width:22px;height:22px}.lclist .sel{grid-column:2;display:flex;flex-wrap:wrap;gap:6px}.lclist select{min-height:40px;font-size:15px;padding:4px 6px}`);

  const PAT = B.dsa.patterns;
  const patternOf = slug => PAT.find(p => p.problems.some(x => x.slug === slug));
  const numberOf = slug => PAT.flatMap(p => p.problems).find(x => x.slug === slug)?.n;
  const logged = () => new Set(LW.logEntries().map(e => (e.problem.match(/leetcode\.(?:com|cn)\/problems\/([^/?#]+)/) || [])[1]).filter(Boolean));

  form.insertAdjacentHTML('afterend', `<div class="lcbox"><h3>Import from LeetCode</h3>
    <p class="small mute" style="margin:0">Your last 20 accepted solutions from your public LeetCode profile. Only your username is sent to LeetCode.</p>
    <div class="lcrow"><input id="lcUser" placeholder="LeetCode username" aria-label="LeetCode username" autocomplete="off" autocapitalize="none" spellcheck="false" style="flex:1 1 160px"><button class="btn" type="button" id="lcGo">Find my solutions</button></div>
    <div id="lcOut"></div></div>`);
  $('lcUser').value = localStorage.getItem(USER) || '';

  let found = [];
  window.onLoopwiseLeetCode = (ok, text) => {
    const out = $('lcOut');
    $('lcGo').disabled = false;
    if (!ok) { out.innerHTML = `<p class="small">${esc(text)}</p>`; return; }
    let list = [];
    try { list = JSON.parse(text); } catch (e) {}
    const have = logged();
    found = list.filter(x => !have.has(x.slug));
    if (!found.length) { out.innerHTML = `<p class="small mute">${list.length ? 'Every recent solution is already in your log.' : 'No accepted solutions on this profile yet.'}</p>`; return; }
    const patOpts = sel => `<option value="">Pattern?</option>` + PAT.map(p => `<option value="${esc(p.id)}"${p.id === sel ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
    out.innerHTML = `<ul class="lclist">${found.map((x, i) => {
      const p = patternOf(x.slug), n = numberOf(x.slug);
      return `<li><input type="checkbox" data-lc="${i}"${p ? ' checked' : ''} aria-label="Import ${esc(x.title)}">
        <span><b>${n ? n + '. ' : ''}${esc(x.title)}</b> <span class="small mute">${esc(new Date(x.at * 1000).toLocaleDateString())}</span></span>
        <span class="sel"><select data-lcp="${i}" aria-label="Pattern for ${esc(x.title)}">${patOpts(p?.id)}</select>
        <select data-lcr="${i}" aria-label="How it went"><option value="clean">Solved cleanly</option><option value="hint">Needed a hint</option><option value="failed">Looked at the answer</option></select></span></li>`;
    }).join('')}</ul><div class="lcrow"><button class="btn pri" type="button" id="lcAdd">Add the ticked ones</button></div>
    <p class="small mute">Problems the course doesn't list need a pattern. Each one gets a re-solve date, like a problem you log by hand.</p>`;
    $('lcAdd').onclick = add;
  };

  function add() {
    const entries = LW.logEntries();
    let n = 0, skipped = 0;
    found.forEach((x, i) => {
      if (!document.querySelector(`[data-lc="${i}"]`)?.checked) return;
      const pattern = document.querySelector(`[data-lcp="${i}"]`).value;
      if (!pattern) { skipped++; return; }
      const result = document.querySelector(`[data-lcr="${i}"]`).value;
      const date = LW.iso(new Date(x.at * 1000));
      const next = LW.iso(LW.addDays(new Date(x.at * 1000), LW.RESOLVE[result][0]));
      entries.unshift({ id: 'e' + Date.now() + '-' + i, date, problem: `https://leetcode.com/problems/${x.slug}/`, pattern, diff: '', result, mins: null,
        mistakes: [], notes: 'Imported from LeetCode', stage: 0, next, history: [{ date, result }] });
      n++;
    });
    if (!n) return toast(skipped ? 'Pick a pattern for each ticked problem' : 'Tick the problems to add');
    LW.write(LW.LOG, entries);
    LW.markActive();
    toast(`Added ${n} problem${n === 1 ? '' : 's'}${skipped ? `; ${skipped} still need a pattern` : ''}`, 3500);
    $('lcOut').innerHTML = '';
    if (typeof window.draw === 'function') { window.draw(); window.drawAll?.(); } else setTimeout(() => location.reload(), 900);
  }

  $('lcGo').onclick = () => {
    const u = $('lcUser').value.trim();
    if (!u) return toast('Add your LeetCode username');
    localStorage.setItem(USER, u);
    $('lcGo').disabled = true;
    $('lcOut').innerHTML = '<p class="small mute">Asking LeetCode…</p>';
    app.leetcodeRecent(u);
  };
})();
