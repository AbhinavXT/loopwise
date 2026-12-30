// The frame around every page: top bar, course sidebar (a drawer on phones), and one section
// at a time on the three course pages. Runs right after the top bar's plain links, which stay
// for readers without JavaScript. The Library's tree comes from library/nav.js, which Loopwise's
// build-library.py writes.
(() => {
  const ROOT = new URL('../', document.currentScript.src).href;
  const path = location.href.slice(ROOT.length).split(/[?#]/)[0].replace(/index\.html$/, '');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const COMPANIES = ['Google', 'Amazon', 'Meta', 'Microsoft', 'Apple', 'Netflix', 'Stripe', 'OpenAI', 'Anthropic', 'NVIDIA'];
  // Each area's own pages. '#x' is a section of the area's page; the names match its nav.scroll.
  const AREAS = {
    'system-design': { name: 'System design', home: 'Overview', head: 'Plan and practice', items: [['12-week plan', '#plan'], ['Company playbooks', '#companies'], ['Question bank', '#questions'], ['2026 reports', '#reports'], ['Drills', '#drills'], ['The 45 minutes', '#interview'], ['Self-score rubric', '#rubric'], ['Library', '#library'], ['Your local repos', '#local']] },
    dsa: { name: 'DSA', home: 'Pattern finder', head: 'Plan and practice', items: [['The method', '#method'], ['Signals', '#signals'], ['Getting unstuck', '#unstuck'], ['Hard problems', '#hard'], ['Recognition drills', '#drills'], ['Pattern library', '#patterns'], ['16-week plan', '#plan'], ['Beyond LeetCode', '#beyond'], ['Company formats', '#companies'], ['Before you submit', '#checklist'], ['Resources', '#library']] },
    behavioural: { name: 'Behavioural', home: 'Story bank', head: 'The course', items: [['Answer structure', '#structure'], ['Intro and "why us"', '#intro'], ['Company playbooks', '#companies'], ['Question bank', '#questions'], ['Timed practice', '#practice'], ['Follow-ups', '#probes'], ['Level signals', '#levels'], ['Red flags', '#flags'], ['Questions to ask', '#ask'], ['Prep plan', '#plan'], ['Resources', '#library']] },
    practice: { name: 'Practice', home: 'Flashcards', items: [['Mock interview', 'mock/'], ['Problem log', 'log/'], ['Stats', 'stats/']] },
    companies: { name: 'Companies', home: 'All companies', items: COMPANIES.map(c => [c, c.toLowerCase() + '/']) },
  };
  const VIEWS = ['system-design/', 'dsa/', 'behavioural/'].includes(path);
  const html = document.documentElement, top = path.split('/')[0];
  let area = AREAS[top] ? top : '';
  if (top === 'library' && path !== 'library/') area = /^library\/(basics\/dsa|dsa|lists)\//.test(path) ? 'dsa' : 'system-design';
  let practise = /[?&]practice\b/.test(location.search);   // behavioural/?practice; practice-tools.js then tidies the address
  const wide = matchMedia('(min-width:1000px)');

  // ---- top bar ----
  let bar = document.querySelector('.site-top');
  if (!bar) { bar = Object.assign(document.createElement('div'), { className: 'site-top' }); document.body.prepend(bar); }
  const links = [...Object.entries(AREAS).map(([k, a]) => [k, a.name]), ['library', 'Library']];
  const current = area || top;
  const nav = links.map(([k, n]) => `<a href="${ROOT}${k}/"${k === current ? ' aria-current="true"' : ''}>${n}</a>`).join('');
  bar.innerHTML = `<a class="skip" href="#content">Skip to content</a>
    <button type="button" class="menu" aria-expanded="false" aria-controls="side"><i aria-hidden="true"></i>Menu</button>
    <a class="brand" href="${ROOT}">Loopwise</a>
    <form action="${ROOT}search/" role="search"${top === 'search' ? ' hidden' : ''}><input type="search" name="q" placeholder="Search" aria-label="Search the whole site"></form>
    <nav aria-label="Site">${nav}</nav>`;
  bar.querySelector('.skip').onclick = e => {
    e.preventDefault();   // not a real hash: the course pages use those to pick a section
    const m = document.querySelector('main'); if (m) { m.tabIndex = -1; m.focus(); }
  };

  // ---- sidebar ----
  const side = Object.assign(document.createElement('aside'), { id: 'side', className: 'side' });
  bar.after(side);
  if (area) html.classList.add('hasside');
  const shade = Object.assign(document.createElement('div'), { className: 'shade' }); side.after(shade);
  const menu = bar.querySelector('.menu');
  const drawer = on => { html.classList.toggle('drawer', on); menu.setAttribute('aria-expanded', on); if (on) { toCurrent(); side.querySelector('a')?.focus({ preventScroll: true }); } };
  menu.onclick = () => drawer(!html.classList.contains('drawer'));
  shade.onclick = () => drawer(false);
  addEventListener('keydown', e => { if (e.key === 'Escape' && html.classList.contains('drawer')) { drawer(false); menu.focus(); } });
  side.addEventListener('click', e => { if (e.target.closest('a')) drawer(false); });
  wide.addEventListener('change', () => drawer(false));

  // A folder is a <details>, a page a link; the current page's folders start open.
  const has = k => k.u ? 'library/' + k.u === path : k.k.some(has);
  const count = k => k.u ? 1 : k.k.reduce((n, x) => n + count(x), 0);
  const tree = (kids, open) => `<ul>${kids.map((k, i) => '<li>' + (k.u
    ? `<a href="${ROOT}library/${esc(k.u)}" data-u="${esc(k.u)}"${has(k) ? ' aria-current="page"' : ''}>${k.n ? `<span class="no">${k.n}</span>` : ''}<span class="nm">${esc(k.t)}</span></a>`
    : `<details${has(k) || (open && i === 0) ? ' open' : ''}><summary><span class="nm">${esc(k.t)}</span><span class="ct" data-count>${count(k)}</span></summary>${tree(k.k)}</details>`) + '</li>').join('')}</ul>`;
  const own = () => {
    const a = AREAS[area], here = VIEWS || !path.startsWith('library/');
    return `<ul class="own">${a.items.map(([n, h]) => `<li data-h="${esc(h)}"><a href="${h[0] === '#' && VIEWS ? h : `${ROOT}${area}/${h}`}"${here && h[0] !== '#' && path === `${area}/${h}` ? ' aria-current="page"' : ''}><span class="nm">${esc(n)}</span></a></li>`).join('')}</ul>`;
  };
  function draw() {
    const secs = (window.LW_NAV || []).filter(s => s.a === area), a = AREAS[area];
    side.innerHTML = `<nav class="sites" aria-label="Site">${nav}</nav>` + (a ? `<nav class="tree" aria-label="${a.name}">
      <p class="area">${a.name}</p>${secs.length ? '<div class="prog"><div class="bar"><i></i></div><span></span></div>' : ''}
      <ul class="own"><li data-h=""><a href="${ROOT}${area}/"${path === area + '/' && !VIEWS ? ' aria-current="page"' : ''}><span class="nm">${a.home}</span></a></li></ul>
      ${secs.slice(0, 1).map(s => `<h2>${esc(s.t)}</h2>${tree(s.k, !path.startsWith('library/'))}`).join('')}
      ${a.head ? `<h2>${a.head}</h2>` : ''}${own()}
      ${secs.slice(1).map(s => `<h2>${esc(s.t)}</h2>${tree(s.k)}`).join('')}</nav>` : '');
    if (VIEWS && document.readyState !== 'loading') { weeks(); mark(); }
    paint(true); toCurrent();
  }
  function toCurrent() {
    const c = side.querySelector('.tree [aria-current=page]'); if (!c) return;
    const r = c.getBoundingClientRect(), s = side.getBoundingClientRect();
    if (r.top < s.top + 40 || r.bottom > s.bottom - 40) side.scrollTop += r.top - s.top - s.height / 3;
  }

  // ---- reading progress, in the sidebar and in a course page's contents ----
  let last;
  function paint(force) {
    let raw = null; try { raw = localStorage.getItem('lw-lib-v1'); } catch (e) {}
    if (raw === last && !force) return;
    last = raw;
    let read = {}; try { read = JSON.parse(raw)?.read || {}; } catch (e) {}
    for (const box of document.querySelectorAll('#side .tree,#contents .tree')) {
      box.querySelectorAll('a[data-u]').forEach(a => a.classList.toggle('read', !!read[a.dataset.u]));
      box.querySelectorAll('details').forEach(d => {
        const n = d.querySelectorAll('a[data-u]').length, r = d.querySelectorAll('a.read').length;
        if (n) d.querySelector('[data-count]').textContent = r === n ? '✓' : r ? `${r}/${n}` : n;   // the plan's weeks have none
      });
    }
    // The bar measures the area's course, not every note and guide beside it.
    const course = (window.LW_NAV || []).find(s => s.a === area), us = [];
    const walk = k => k.u ? us.push(k.u) : k.k.forEach(walk);
    if (course) {
      walk(course); const r = us.filter(u => read[u]).length;
      document.querySelectorAll('.prog').forEach(p => { p.querySelector('i').style.width = r / us.length * 100 + '%'; p.querySelector('span').textContent = `${r} of ${us.length} lessons read`; });
    }
  }
  addEventListener('lw-lib-read', () => paint()); addEventListener('storage', () => paint()); addEventListener('pageshow', () => paint());
  addEventListener('click', () => setTimeout(paint, 120));

  // ---- course pages: one section at a time, chosen by the address (#plan, #week-3, …) ----
  const pager = Object.assign(document.createElement('nav'), { className: 'band pager', ariaLabel: 'Sections' });
  const target = () => {
    let id = ''; try { id = decodeURIComponent(location.hash.slice(1)); } catch (e) {}
    if (!id && practise) id = 'practice';
    const el = id && document.getElementById(id);
    return [el, el && el.closest('main>section')];
  };
  function mark() {
    const [el, sec] = target(), inside = el && sec && !AREAS[area].items.some(([, h]) => h === '#' + el.id);
    const h = !sec ? '' : '#' + (inside ? sec.id : el.id);
    side.querySelectorAll('.own a').forEach(a => a.removeAttribute('aria-current'));
    const a = (inside && side.querySelector(`.own a[href="#${CSS.escape(el.id)}"]`)) || side.querySelector(`.own li[data-h="${h}"] a`);
    if (a) { a.setAttribute('aria-current', 'page'); for (let d = a.closest('details'); d; d = d.parentElement.closest('details')) d.open = true; }
    document.querySelectorAll('nav.scroll a').forEach(x => { x.toggleAttribute('aria-current', x.hash === h); if (x.hash === h) x.parentElement.scrollLeft = x.offsetLeft - 40; });
    return h;
  }
  // The plan's weeks go under it in the sidebar.
  function weeks() {
    const li = side.querySelector('.own li[data-h="#plan"]'), ws = document.querySelectorAll('article.week[id]');
    if (!li || !ws.length || li.querySelector('details')) return;
    li.innerHTML = `<details><summary><span class="nm">${li.textContent.trim()}</span><span class="ct">${ws.length}</span></summary><ul><li data-h="#plan"><a href="#plan"><span class="nm">Whole plan</span></a></li>${[...ws].map((w, i) => `<li><a href="#${w.id}"><span class="no">${i + 1}</span><span class="nm">${esc(w.querySelector('h3').textContent)}</span></a></li>`).join('')}</ul></details>`;
    li.removeAttribute('data-h');
  }
  function view() {
    const [el, sec] = target();
    document.querySelectorAll('main>section').forEach(s => s.classList.toggle('on', s === sec));
    html.classList.toggle('inview', !!sec);
    const h = mark(), all = [[AREAS[area].home, ''], ...AREAS[area].items], i = all.findIndex(x => x[1] === h);
    const go = (x, k) => x ? `<a class="${k}" href="${x[1] || ROOT + area + '/'}"><span>${k === 'next' ? 'Next' : 'Previous'}</span>${esc(x[0])}</a>` : '';
    pager.innerHTML = go(all[i - 1], 'prev') + go(all[i + 1], 'next');
    if (sec) { if (el === sec) scrollTo(0, 0); else el.scrollIntoView(); }
    toCurrent();
  }
  function contents() {
    const s = (window.LW_NAV || []).find(x => x.a === area), hero = document.querySelector('header.band');
    if (!s || !hero || document.getElementById('contents')) return;
    hero.insertAdjacentHTML('afterend', `<section class="band" id="contents"><div class="wrap"><h2>${esc(s.t)}</h2><p class="mute">Read it in order, from the first lesson to the last.</p><div class="prog"><div class="bar"><i></i></div><span></span></div><div class="tree big">${tree(s.k, true)}</div></div></section>`);
    paint(true);
  }

  draw();
  if (VIEWS) {
    html.classList.add('views');
    if (location.hash.length > 1 || practise) html.classList.add('inview');
    addEventListener('DOMContentLoaded', () => { document.querySelector('main').after(pager); weeks(); contents(); view(); });
    addEventListener('hashchange', () => { practise = false; view(); });
  }
  if (AREAS[area]?.head && area !== 'behavioural') {
    document.head.append(Object.assign(document.createElement('script'), { src: ROOT + 'library/nav.js', onload: () => { draw(); if (VIEWS && document.readyState !== 'loading') contents(); } }));
  }
})();
