// Loopwise app only: link course references to the bundled library.
// Copied into assets/site/ by sync-site.sh and loaded by each course page.
(() => {
  const page = location.pathname.replace(/^\/site\//, '');
  const lib = page ? '../library/' : 'library/';

  // Home page: add a Library card next to the three courses.
  if (!page) {
    const cards = document.querySelector('.cards');
    if (cards && !document.getElementById('libcard')) {
      cards.insertAdjacentHTML('beforeend',
        `<a class="card" id="libcard" href="library/"><span class="k">Offline · 164 pages · searchable</span><h3>Library</h3>` +
        `<p style="margin:0">All 28 chapter notes with diagrams, the system design primer, your DSA guides and pattern checklists, readable without internet.</p>` +
        `<span class="go">Open library →</span></a>`);
    }
    // Daily reminder (app only) and the numbers it shows.
    const app = window.LoopwiseApp;
    if (app && window.LW) {
      const send = () => { try { app.updateStats(JSON.stringify({ cards: LW.queue(null).list.length, resolves: LW.resolvesDue().length, streak: LW.streak().days })); } catch (e) {} };
      send(); addEventListener('pageshow', send); document.addEventListener('visibilitychange', () => { if (!document.hidden) send(); });
      const today = document.getElementById('today');
      if (today && !document.getElementById('remind')) {
        today.insertAdjacentHTML('afterend', `<div id="remind" style="display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;margin-top:14px">
          <label for="remindAt" style="font-size:15px">Daily reminder</label>
          <input type="time" id="remindAt" value="20:00" style="font:inherit;font-size:16px;padding:6px 8px;border:1px solid currentColor;background:transparent;color:inherit;min-height:44px">
          <button type="button" id="remindBtn" class="btn" style="font:inherit;font-size:15px;min-height:44px;padding:6px 14px;border:1px solid currentColor;background:transparent;color:inherit;cursor:pointer"></button>
          <span id="remindNote" style="font-size:14px;opacity:.75"></span></div>`);
        const at = document.getElementById('remindAt'), btn = document.getElementById('remindBtn'), note = document.getElementById('remindNote');
        const paint = t => { if (t) at.value = t; btn.textContent = t ? 'Turn off' : 'Turn on'; note.textContent = t ? `On, every day at ${t}` : 'Off'; btn.dataset.on = t ? '1' : ''; };
        window.onLoopwiseReminder = paint;
        paint(app.getReminder());
        btn.onclick = () => { if (btn.dataset.on) app.clearReminder(); else { const [h, m] = at.value.split(':').map(Number); app.setReminder(h, m); } };
        at.onchange = () => { if (btn.dataset.on) { const [h, m] = at.value.split(':').map(Number); app.setReminder(h, m); } };
      }
    }
    return;
  }

  const TOPICS = ['adjacency_list', 'arrays_and_strings', 'backtracking', 'binary_search', 'binary_tree',
    'dynamic_programming', 'graphs', 'greedy-guide', 'hashing-guide', 'heaps_priority_queues',
    'intervals-guide', 'linked_list', 'stacks-guide', 'tries-guide'];
  const SOLUTIONS = ['mint', 'pastebin', 'query_cache', 'sales_rank', 'scaling_aws', 'social_graph', 'twitter', 'web_crawler'];
  const a = (href, text) => `<a class="app-lib" href="${lib}${href}">${text}</a>`;

  // System design: "Notes ch. 3, ... and ch. 2", "primer solution pastebin", "Primer:", "the primer’s".
  function linkDesign(el) {
    let h = el.innerHTML;
    if (/Notes ch\./.test(el.textContent)) {
      h = h.replace(/\bch\. (\d{1,2})\b/g, (m, n) => +n >= 1 && +n <= 28 ? a(`notes/${String(n).padStart(2, '0')}/index.html`, m) : m);
    }
    h = h.replace(new RegExp(`primer solution (${SOLUTIONS.join('|')})`, 'g'), (m, s) => a(`primer/solutions/${s}/index.html`, m));
    h = h.replace(/^Primer(?=:)|the primer’s/g, m => a('primer/index.html', m));
    if (h !== el.innerHTML) el.innerHTML = h;
  }

  // DSA: "binary_search, Parts 2 and 5" -> topic link plus a link per part number.
  const topicRe = new RegExp(`\\b(${TOPICS.join('|')})(, Parts? )([0-9–, and]+)`, 'g');
  function linkDsaText(node) {
    const t = node.nodeValue;
    topicRe.lastIndex = 0;
    if (!topicRe.test(t)) return;
    const span = document.createElement('span');
    span.innerHTML = t.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
      .replace(topicRe, (m, topic, sep, nums) =>
        a(`dsa/${topic}/part1.html`, topic) + sep +
        nums.replace(/\d+/g, n => a(`dsa/${topic}/part${n}.html`, n)));
    node.replaceWith(...span.childNodes);
  }

  function scan(root) {
    if (page.startsWith('system-design')) {
      root.querySelectorAll?.('.nm:not([data-lib])').forEach(el => { el.dataset.lib = 1; linkDesign(el); });
    } else if (page.startsWith('dsa')) {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode: n => n.parentElement.closest('a,pre,code,script,style,textarea,option') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
      });
      const nodes = [];
      while (w.nextNode()) nodes.push(w.currentNode);
      nodes.forEach(linkDsaText);
    }
  }

  let queued = false;
  const run = () => { queued = false; scan(document.body); };
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(run); } })
    .observe(document.body, { childList: true, subtree: true });
  run();
})();
