// Library: read marks, continue reading, full-text search (search.js loads on first use).
(() => {
  const K = 'lw-lib-v1';
  const st = (() => { try { return JSON.parse(localStorage.getItem(K)) || { read: {}, last: null }; } catch (e) { return { read: {}, last: null }; } })();
  const save = () => { try { localStorage.setItem(K, JSON.stringify(st)); } catch (e) {} };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const btn = document.getElementById('readbtn');
  if (btn) {
    const key = btn.dataset.page;
    st.last = { page: key, title: document.title, at: Date.now() }; save();
    const paint = () => { const r = !!st.read[key]; btn.textContent = r ? 'Read ✓  (tap to unmark)' : 'Mark as read'; btn.classList.toggle('on', r); };
    btn.onclick = () => { if (st.read[key]) delete st.read[key]; else st.read[key] = new Date().toISOString().slice(0, 10); save(); paint(); };
    paint();
    return;
  }
  // index page
  document.querySelectorAll('#lib a[data-page]').forEach(a => { if (st.read[a.dataset.page]) a.classList.add('read'); });
  document.querySelectorAll('#lib details').forEach(d => {
    const all = d.querySelectorAll('a[data-page]').length, read = d.querySelectorAll('a.read').length;
    d.querySelector('[data-count]').textContent = `· ${read} of ${all} read`;
  });
  const total = document.querySelectorAll('#lib a[data-page]').length, read = document.querySelectorAll('#lib a.read').length;
  const cont = document.getElementById('cont');
  if (cont) cont.innerHTML = (st.last ? `<a class="cont" href="${esc(st.last.page)}"><span class="note">Continue reading</span>${esc(st.last.title)}</a>` : '') +
    `<p class="note">${read} of ${total} pages read.</p>`;
  const q = document.getElementById('q'), hits = document.getElementById('hits');
  let loading = null;
  const load = () => loading || (loading = new Promise(r => { const s = document.createElement('script'); s.src = 'search.js'; s.onload = r; document.head.append(s); }));
  q.addEventListener('input', async () => {
    const s = q.value.trim().toLowerCase();
    if (s.length < 3) { hits.innerHTML = ''; document.getElementById('lib').hidden = false; return; }
    await load();
    const words = s.split(/\s+/).filter(Boolean);
    const res = [];
    for (const d of window.LIB_SEARCH) {
      const t = d.t.toLowerCase(), x = d.x.toLowerCase();
      if (!words.every(w => t.includes(w) || x.includes(w))) continue;
      const score = words.reduce((a, w) => a + (t.includes(w) ? 50 : 0) + Math.min(20, x.split(w).length - 1), 0);
      const i = x.indexOf(words[0]);
      const snip = d.x.slice(Math.max(0, i - 70), i + 130);
      res.push({ d, score, snip });
    }
    res.sort((a, b) => b.score - a.score);
    const mark = t => esc(t).replace(new RegExp('(' + words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi'), '<mark>$1</mark>');
    document.getElementById('lib').hidden = true;
    hits.innerHTML = `<p class="note">${res.length === 1 ? '1 page mentions' : res.length + ' pages mention'} “${esc(q.value.trim())}”.</p>` +
      res.slice(0, 40).map(r => `<a class="hit" href="${esc(r.d.u)}"><b>${esc(r.d.t)}</b><span class="note">${esc(r.d.s)}</span><span>…${mark(r.snip)}…</span></a>`).join('');
  });
})();
