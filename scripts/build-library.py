#!/usr/bin/env python3
"""Build the in-app reading library from local Markdown sources.

Writes app/src/main/assets/site/library/: one HTML page per Markdown file, in the
courses' style, plus images converted to WebP (max 1400 px wide). Images that are
already converted are kept, so re-runs are quick.

Usage: scripts/build-library.py [SOURCE_ROOT]
SOURCE_ROOT defaults to ~/abh/codehall/learn/sysdesign and must contain
system-design-notes/, system-design-primer/ and dsa/patterns/.
"""
import html, json, os, pathlib, re, shutil, subprocess, sys, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

import markdown

APP = pathlib.Path(__file__).resolve().parent.parent
OUT = APP / "app/src/main/assets/site/library"
SRC = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else pathlib.Path.home() / "abh/codehall/learn/sysdesign")
NOTES, PRIMER, GUIDES, LISTS = SRC / "system-design-notes", SRC / "system-design-primer", SRC / "dsa/patterns/dsa_guide_v2", SRC / "dsa/patterns/lists"
IMG_EXT = {".png", ".jpg", ".jpeg"}
CACHE = APP / ".cache/remote-images"   # diagrams the primer hosts on Imgur, fetched once
REMOTE_HOSTS = {"i.imgur.com", "imgur.com"}
PRIMER_GITHUB = "https://github.com/donnemartin/system-design-primer/blob/master/"

pages = []          # dicts: src, out (relative to OUT), title, section, group, kind
src_to_out = {}     # resolved source path -> out path


def first_heading(text, fallback):
    m = re.search(r"^#\s+(.+?)\s*#*\s*$", text, re.M)
    t = re.sub(r"[*_`]|\[([^\]]*)\]\([^)]*\)", r"\1", m.group(1)) if m else fallback
    return t.strip() or fallback


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def add(src, out, section, group, title=None, kind="md"):
    text = src.read_text(encoding="utf-8", errors="replace") if kind == "md" else ""
    p = dict(src=src, out=out, section=section, group=group, kind=kind,
             title=title or first_heading(text, src.stem.replace("_", " ")))
    pages.append(p)
    src_to_out[src.resolve()] = out


# ---- collect sources ------------------------------------------------------------
for d in sorted(NOTES.iterdir()):
    m = re.match(r"(\d+)\.\s+(.*)", d.name)
    md = d / "Readme.md"
    if d.is_dir() and m and md.exists():
        n = int(m.group(1))
        add(md, f"notes/{n:02d}/index.html", "System design notes",
            "Volume 1" if n <= 15 else "Volume 2", title=f"{n}. {m.group(2).strip()}")

add(PRIMER / "README.md", "primer/index.html", "System design primer", "Guide", title="The system design primer")
for d in sorted((PRIMER / "solutions/system_design").iterdir()):
    if (d / "README.md").exists() and d.name != "template":
        add(d / "README.md", f"primer/solutions/{d.name}/index.html", "System design primer", "Worked designs")
for d in sorted((PRIMER / "solutions/object_oriented_design").iterdir()):
    nb = next(d.glob("*.ipynb"), None) if d.is_dir() else None
    if nb:
        add(nb, f"primer/ood/{d.name}/index.html", "System design primer", "Object-oriented design",
            title=d.name.replace("_", " ").capitalize(), kind="ipynb")

for f in ("00_START_HERE.md", "PROBLEMS_INDEX.md"):
    if (GUIDES / f).exists():
        add(GUIDES / f, f"dsa/{slug(f[:-3])}.html", "DSA guides", "Start here")
for d in sorted(p for p in GUIDES.iterdir() if p.is_dir()):
    topic = d.name
    for f in sorted(d.glob("*.md"), key=lambda p: [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", p.name)]):
        m = re.match(r"Part(\d+)", f.stem)
        add(f, f"dsa/{topic}/{'part' + m.group(1) if m else slug(f.stem)}.html", "DSA guides",
            topic.replace("-guide", "").replace("_", " ").capitalize())

for f in sorted(LISTS.glob("*.md"), key=lambda p: [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", p.name)]):
    add(f, f"lists/{slug(f.stem)}.html", "Pattern guides and checklists", "Guides")


# ---- images -----------------------------------------------------------------------
jobs = []


def image_out(img_src, page_out):
    """Queue a local image for conversion and return its URL relative to the page."""
    rel = img_src.relative_to(SRC) if img_src.is_relative_to(SRC) else pathlib.Path("remote") / img_src.name
    dest = OUT / "img" / rel.with_suffix(".webp" if img_src.suffix.lower() in IMG_EXT else img_src.suffix)
    dest = dest.with_name(slug(dest.stem) + dest.suffix)
    jobs.append((img_src, dest))
    return os.path.relpath(dest, (OUT / page_out).parent)


def fetch_remote(url):
    """Download a remote diagram once into the cache; None if it can't be fetched."""
    url = re.sub(r"^http:", "https:", url)
    dest = CACHE / pathlib.PurePosixPath(urllib.parse.urlsplit(url).path).name
    if not dest.exists():
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=30) as r:
                data = r.read()
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
        except Exception as e:  # keep the remote URL; it shows when online
            print(f"  could not fetch {url}: {e}")
            return None
    return dest


def convert(job):
    src, dest = job
    if dest.exists() and dest.stat().st_mtime >= src.stat().st_mtime:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.suffix == ".webp":
        subprocess.run(["magick", str(src), "-resize", "1400x>", "-quality", "72", str(dest)], check=True)
    else:
        shutil.copy2(src, dest)


# ---- rendering --------------------------------------------------------------------
LIST = re.compile(r"^( *)([-*+]|\d+[.)]) +\S")


def normalize_lists(text):
    """GitHub-style lists for Python-Markdown: a blank line before a list that follows
    text, and nested items re-indented to 4-space levels (sources use 2 or 3)."""
    lines, out, fence = text.split("\n"), [], False
    indents = [len(m.group(1)) for l in lines if (m := LIST.match(l)) and m.group(1)]
    unit = min(indents) if indents else 4
    prev_list = False
    for line in lines:
        if line.lstrip().startswith(("```", "~~~")):
            fence = not fence
        if not fence and re.match(r"^ {4,}<(img|p|div)\b", line):
            line = line.lstrip(" ")  # deeply indented HTML would otherwise become a code block
        m = None if fence else LIST.match(line)
        if m:
            if out and out[-1].strip() and not prev_list:
                out.append("")
            level = round(len(m.group(1)) / unit)
            line = " " * (4 * level) + line.lstrip(" ")
        prev_list = bool(m) or (prev_list and line.startswith(" ") and line.strip() != "")
        out.append(line)
    return "\n".join(out)


def render_md(text):
    text = normalize_lists(text)
    return markdown.markdown(text, extensions=["extra", "toc", "sane_lists"], output_format="html")


def render_ipynb(path):
    nb = json.loads(path.read_text(encoding="utf-8"))
    out = []
    for c in nb.get("cells", []):
        src = "".join(c.get("source", []))
        if c.get("cell_type") == "markdown":
            out.append(render_md(src))
        elif c.get("cell_type") == "code" and src.strip() and not src.lstrip().startswith("%%"):
            out.append(f'<pre><code class="language-python">{html.escape(src)}</code></pre>')
        elif src.lstrip().startswith("%%writefile"):
            out.append(f'<pre><code class="language-python">{html.escape(src.split(chr(10), 1)[-1])}</code></pre>')
    return "\n".join(out)


def fix_urls(body, page):
    base = page["src"].parent

    def resolve(url):
        if re.match(r"^[a-z]+:|^#|^//", url, re.I):
            return None
        path, _, frag = url.partition("#")
        target = (base / urllib.parse.unquote(path)).resolve() if path else None
        return target, frag

    def img(m):
        url = html.unescape(m.group(2))
        host = urllib.parse.urlsplit(url).hostname
        if host == "camo.githubusercontent.com":  # GitHub's image proxy: the last segment is the hex-encoded URL
            try:
                url = bytes.fromhex(url.rstrip("/").rsplit("/", 1)[-1]).decode()
                host = urllib.parse.urlsplit(url).hostname
            except ValueError:
                pass
        if host in REMOTE_HOSTS:
            local = fetch_remote(url)
            return f'{m.group(1)}{html.escape(image_out(local, page["out"]))}"' if local else m.group(0)
        r = resolve(url)
        if r and r[0] and r[0].is_file():
            return f'{m.group(1)}{html.escape(image_out(r[0], page["out"]))}"'
        return m.group(0)

    def link(m):
        attrs_before, url, attrs_after, inner = m.groups()
        r = resolve(html.unescape(url))
        if not r or not r[0]:
            return m.group(0)
        target, frag = r
        if target.is_dir():
            target = next((target / n for n in ("Readme.md", "README.md") if (target / n).exists()), target)
        out = src_to_out.get(target)
        if out:
            new = os.path.relpath(OUT / out, (OUT / page["out"]).parent) + ("#" + frag if frag else "")
        elif target.exists() and target.is_relative_to(PRIMER):
            new = PRIMER_GITHUB + urllib.parse.quote(str(target.relative_to(PRIMER))) + ("#" + frag if frag else "")
        else:
            return inner  # the target exists nowhere: keep the text, drop the dead link
        return f'<a{attrs_before} href="{html.escape(new)}"{attrs_after}>{inner}</a>'

    body = re.sub(r'(<img[^>]*?\ssrc=")([^"]+)"', img, body)
    body = re.sub(r'<a([^>]*?)\shref="([^"]+)"([^>]*)>(.*?)</a>', link, body, flags=re.S)
    return body.replace("<img ", '<img loading="lazy" ')


PAGE = """<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<link href="https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;700&family=JetBrains+Mono:wght@400&display=swap" rel="stylesheet" media="print" onload="this.media='all'">
<link rel="stylesheet" href="{root}lib.css"></head>
<body>
<div class="site-top"><a href="{root}../">Interview prep</a><a href="{root}../system-design/">System design</a><a href="{root}../dsa/">DSA</a><a href="{root}../behavioural/">Behavioural</a><a href="{root}../practice/">Practice</a><a href="{root}" aria-current="page">Library</a></div>
<header class="band"><p class="crumb"><a href="{root}">Library</a> / {section} / {group}</p><h1>{title}</h1></header>
<main class="band doc">{body}</main>
<div class="band readbar"><button type="button" class="readbtn" id="readbtn" data-page="{key}">Mark as read</button></div>
<nav class="band pn">{prev}{next}</nav>
<script src="{root}lib.js"></script>
</body></html>
"""

CSS = """:root{color-scheme:light dark;--bg:light-dark(#fff,#1a1a19);--ink:light-dark(#111,#ececea);--mute:light-dark(#5a5a57,#a5a5a0);--plane:light-dark(#d8d8d4,#2c2c2a);--soft:light-dark(#efefec,#232322);--y:#ffe600}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.65 "Hanken Grotesk",system-ui,sans-serif;overflow-x:clip}
a{color:inherit;text-underline-offset:3px}
.band{padding-inline:max(5vw,16px);max-width:860px;margin-inline:auto}
.site-top{display:flex;flex-wrap:wrap;gap:2px 4px;padding:6px max(5vw,16px);background:#111;font:500 14px/1.4 "Hanken Grotesk",system-ui,sans-serif}
.site-top a{color:#ececea;text-decoration:none;padding:8px 10px}.site-top a:first-child{margin-right:auto;padding-left:0}
.site-top a[aria-current]{background:var(--y);color:#111}
header.band{padding-top:28px}.crumb{font-size:14px;color:var(--mute);margin:0 0 8px}
h1,h2,h3,h4{font-weight:500;line-height:1.15}h1{font-size:clamp(30px,6vw,44px);margin:0 0 8px}
.doc h1{font-size:30px;margin-top:1.4em}.doc h2{font-size:26px;margin-top:1.6em}.doc h3{font-size:21px;margin-top:1.4em}
.doc img{max-width:100%;height:auto;display:block;margin:12px 0;background:#fff;border:1px solid var(--plane)}
pre{background:var(--soft);padding:12px 14px;overflow-x:auto;font:13.5px/1.5 "JetBrains Mono",ui-monospace,monospace;border-left:4px solid var(--ink)}
code{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:.88em;background:var(--soft);padding:1px 4px}pre code{background:none;padding:0;font-size:inherit}
table{border-collapse:collapse;display:block;overflow-x:auto;max-width:100%;font-size:15px}th,td{border:1px solid var(--plane);padding:6px 8px;text-align:left;vertical-align:top}th{font-weight:500}
blockquote{margin:1em 0;padding:4px 14px;border-left:4px solid var(--y);background:var(--soft)}
hr{border:0;border-top:1px solid var(--plane)}
.pn{display:flex;justify-content:space-between;gap:12px;padding-block:28px 48px;border-top:1px solid var(--plane);margin-top:32px}
.pn a{display:block;max-width:48%;text-decoration:none}.pn a span{display:block;font-size:13px;color:var(--mute)}.pn a:last-child{text-align:right;margin-left:auto}
.lib h2{font-size:26px;margin:32px 0 8px}.lib details{border-top:1px solid var(--plane)}.lib summary{padding:12px 0;cursor:pointer;font-weight:500}
.lib ul{list-style:none;padding:0 0 12px;margin:0}.lib li a{display:block;padding:8px 0;text-decoration:none;border-bottom:1px solid var(--soft)}
input[type=search]{display:block;font:inherit;width:100%;padding:10px 12px;border:1px solid var(--ink);background:var(--bg);color:var(--ink);margin:8px 0 4px}
.note{font-size:14px;color:var(--mute)}
.readbar{padding-block:8px}.readbtn{font:inherit;font-size:15px;min-height:48px;padding:8px 18px;border:2px solid var(--ink);background:var(--bg);color:var(--ink);cursor:pointer}
.readbtn.on{background:var(--y);color:#111;border-color:#111}
.lib a.read{color:var(--mute)}.lib a.read::after{content:"  ✓";color:var(--ink)}
.cont{display:block;border:2px solid var(--ink);padding:12px 14px;margin:8px 0;text-decoration:none;font-weight:500}.cont .note{display:block;font-weight:400}
.hits .hit{display:grid;gap:2px;padding:12px 0;border-bottom:1px solid var(--plane);text-decoration:none}.hits b{font-weight:500}
mark{background:var(--y);color:#111}
"""


def build_page(i, p):
    root = os.path.relpath(OUT, (OUT / p["out"]).parent) + "/"
    root = "" if root == "./" else root
    if p["kind"] == "md":
        text = p["src"].read_text(encoding="utf-8", errors="replace")
        text = re.sub(r"\A\s*#\s+.+\n", "", text, count=1)  # the title is shown in the header
        body = render_md(text)
    else:
        body = render_ipynb(p["src"])
    body = fix_urls(body, p)
    same = [q for q in pages if q["section"] == p["section"]]
    k = same.index(p)

    def nav(q, label):
        if not q:
            return ""
        rel = os.path.relpath(OUT / q["out"], (OUT / p["out"]).parent)
        return f'<a href="{html.escape(rel)}"><span>{label}</span>{html.escape(q["title"])}</a>'

    out = PAGE.format(title=html.escape(p["title"]), root=root, key=html.escape(p["out"]), section=html.escape(p["section"]),
                      group=html.escape(p["group"]), body=body,
                      prev=nav(same[k - 1] if k > 0 else None, "Previous"),
                      next=nav(same[k + 1] if k + 1 < len(same) else None, "Next"))
    dest = OUT / p["out"]
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(out, encoding="utf-8")


def build_search():
    """search.js: every page's plain text, loaded only when the user searches."""
    docs = []
    for p in pages:
        body = (OUT / p["out"]).read_text(encoding="utf-8")
        body = body[body.find('<main'):body.find('</main>')]
        body = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", body, flags=re.S)
        text = html.unescape(re.sub(r"<[^>]+>", " ", body))
        docs.append({"u": p["out"], "t": p["title"], "s": p["section"], "x": re.sub(r"\s+", " ", text).strip()})
    (OUT / "search.js").write_text("window.LIB_SEARCH=" + json.dumps(docs, ensure_ascii=False) + ";", encoding="utf-8")


LIBJS = r"""// Library: read marks, continue reading, full-text search (search.js loads on first use).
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
"""


def build_index():
    parts = []
    for section in dict.fromkeys(p["section"] for p in pages):
        parts.append(f"<h2>{html.escape(section)}</h2>")
        for group in dict.fromkeys(p["group"] for p in pages if p["section"] == section):
            items = [p for p in pages if p["section"] == section and p["group"] == group]
            lis = "".join(f'<li><a href="{html.escape(p["out"])}" data-page="{html.escape(p["out"])}">{html.escape(p["title"])}</a></li>' for p in items)
            parts.append(f"<details><summary>{html.escape(group)} <span class=\"note\" data-count>· {len(items)}</span></summary><ul>{lis}</ul></details>")
    body = f"""<p class="note">Everything here, diagrams included, is stored in the app and readable offline.</p>
<div id="cont"></div>
<label for="q" class="note">Search every page</label><input type="search" id="q" placeholder="e.g. consistent hashing, monotonic stack, idempotency">
<div id="hits" class="hits" aria-live="polite"></div>
<div class="lib" id="lib">{''.join(parts)}</div>"""
    page = PAGE.format(title="Library", root="", key="", section="", group="", body=body, prev="", next="")
    page = page.replace('<div class="band readbar"><button type="button" class="readbtn" id="readbtn" data-page="">Mark as read</button></div>\n', "")
    page = page.replace('<p class="crumb"><a href="">Library</a> /  / </p>', '<p class="crumb">Read offline</p>')
    (OUT / "index.html").write_text(page, encoding="utf-8")


def main():
    for d in (NOTES, PRIMER, GUIDES, LISTS):
        if not d.exists():
            sys.exit(f"missing source folder: {d}")
    OUT.mkdir(parents=True, exist_ok=True)
    # Drop old pages; keep converted images (img/) as a cache.
    for child in OUT.iterdir():
        if child.name != "img":
            shutil.rmtree(child) if child.is_dir() else child.unlink()
    (OUT / "lib.css").write_text(CSS, encoding="utf-8")
    (OUT / "lib.js").write_text(LIBJS, encoding="utf-8")
    for i, p in enumerate(pages):
        build_page(i, p)
    build_index()
    build_search()
    wanted = {dest for _, dest in jobs}
    with ThreadPoolExecutor(8) as ex:
        list(ex.map(convert, {d: (s, d) for s, d in jobs}.values()))
    for f in (OUT / "img").rglob("*"):
        if f.is_file() and f not in wanted:
            f.unlink()
    size = sum(f.stat().st_size for f in OUT.rglob("*") if f.is_file())
    print(f"library: {len(pages)} pages, {len(wanted)} images, {size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
