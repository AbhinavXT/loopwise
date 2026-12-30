#!/usr/bin/env python3
"""Build the in-app reading library from local Markdown sources.

Writes app/src/main/assets/site/library/: one HTML page per Markdown file, in the
courses' style, plus images converted to WebP (max 1400 px wide), search.js (full
text), cards.js (a flashcard per chapter-notes section) and pages.js (page list). Images that are
already converted are kept, so re-runs are quick.

Usage: scripts/build-library.py [--site WEBSITE_REPO] [SOURCE_ROOT]
SOURCE_ROOT defaults to ~/abh/codehall/learn/sysdesign and must contain
system-design-notes/, system-design-primer/, dsa/patterns/ and reading/.

reading/notes/ holds our own notes on the course's weekly reading (papers, blogs, docs),
written in our own words, each with a front matter list of its sources. reading/basics/ holds our
beginner courses, shown first, in the order of COURSES below. reading/mirrors/
holds open-licensed docs fetched by scripts/fetch-reading.py; each page carries its credit
and licence (MIRRORS below).

--site builds the public library into WEBSITE_REPO/library instead: the System Design
Primer (CC BY 4.0, credited on every page), the reading notes and mirrors, and the DSA
guides, without the System Design Interview notes, which summarise paid books and stay in the app.
"""
import html, html.parser, json, os, pathlib, re, shutil, subprocess, sys, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

import markdown

APP = pathlib.Path(__file__).resolve().parent.parent
ARGS = sys.argv[1:]
SITE = None
if ARGS[:1] == ["--site"]:
    SITE = pathlib.Path(ARGS[1]).expanduser().resolve()
    ARGS = ARGS[2:]
OUT = SITE / "library" if SITE else APP / "app/src/main/assets/site/library"
SRC = pathlib.Path(ARGS[0] if ARGS else pathlib.Path.home() / "abh/codehall/learn/sysdesign")
NOTES, PRIMER, GUIDES, LISTS = SRC / "system-design-notes", SRC / "system-design-primer", SRC / "dsa/patterns/dsa_guide_v2", SRC / "dsa/patterns/lists"
READING = SRC / "reading"
IMG_EXT = {".png", ".jpg", ".jpeg"}
CACHE = APP / ".cache/remote-images"   # diagrams the primer hosts on Imgur, fetched once
REMOTE_HOSTS = {"i.imgur.com", "imgur.com", "raw.githubusercontent.com"}  # the last: the mirrored course's diagrams
PRIMER_GITHUB = "https://github.com/donnemartin/system-design-primer/blob/master/"

pages = []          # dicts: src, out (relative to OUT), title, section, group, kind
src_to_out = {}     # resolved source path -> out path


def first_heading(text, fallback):
    m = re.search(r"^#\s+(.+?)\s*#*\s*$", text, re.M)
    t = re.sub(r"[*_`]|\[([^\]]*)\]\([^)]*\)", r"\1", m.group(1)) if m else fallback
    return t.strip() or fallback


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def add(src, out, section, group, title=None, kind="md", **extra):
    text = src.read_text(encoding="utf-8", errors="replace") if kind == "md" else ""
    p = dict(src=src, out=out, section=section, group=group, kind=kind,
             title=title or first_heading(text, src.stem.replace("_", " ")), **extra)
    pages.append(p)
    src_to_out[src.resolve()] = out
    return p


def front_matter(text):
    """The simple front matter of a reading note: "key: value" lines, and a "sources:"
    list of "- Title | URL" lines."""
    m = re.match(r"\A---\s*\n(.*?)\n---\s*\n", text, re.S)
    meta, key = {"sources": []}, None
    for line in (m.group(1).split("\n") if m else []):
        if re.match(r"^\s+-\s+", line) and key == "sources":
            t, _, u = re.sub(r"^\s+-\s+", "", line).rpartition(" | ")
            meta["sources"].append((t.strip(), u.strip()))
        elif ":" in line:
            key, _, v = line.partition(":")
            key = key.strip()
            if v.strip():
                meta[key] = v.strip()
    return meta


# The course's twelve weeks (system-design/index.html), for grouping the reading notes.
WEEKS = ["Framework and estimation", "Building blocks: traffic, caching, queues", "Data: storage, replication, partitioning",
         "Consistency, consensus, transactions", "Case studies I: URL shortener, crawler, notifications",
         "Case studies II: feeds, chat, search", "Case studies III: video and files", "Case studies IV: location and contention",
         "Data infrastructure", "Money and correctness", "AI infrastructure", "Mocks and the senior bar"]

# Open-licensed docs mirrored by scripts/fetch-reading.py: (source, out, group, title, credit key, kind).
MIRRORS = [
    ("karan/README.md", "mirror/karan/index.html", "System Design course (Karan Pratap Singh)", "System Design: the complete course", "karan", "md"),
    ("kafka/design.md", "mirror/kafka/design.html", "Apache Kafka", "Kafka design", "kafka", "md"),
    ("vllm/design/paged_attention.md", "mirror/vllm/paged-attention.html", "vLLM", None, "vllm", "md"),
    ("vllm/design/prefix_caching.md", "mirror/vllm/prefix-caching.html", "vLLM", None, "vllm", "md"),
    ("vllm/design/arch_overview.md", "mirror/vllm/architecture.html", "vLLM", None, "vllm", "md"),
    ("triton/batcher.md", "mirror/triton/batchers.html", "NVIDIA Triton Inference Server", "Batchers", "triton", "md"),
    ("sre/service-level-objectives.html", "mirror/sre/service-level-objectives.html", "Google SRE book", "Chapter 4: Service Level Objectives", "sre", "html"),
    ("sre/handling-overload.html", "mirror/sre/handling-overload.html", "Google SRE book", "Chapter 21: Handling Overload", "sre", "html"),
    ("sre/addressing-cascading-failures.html", "mirror/sre/addressing-cascading-failures.html", "Google SRE book", "Chapter 22: Addressing Cascading Failures", "sre", "html"),
]
APACHE = '<a href="https://www.apache.org/licenses/LICENSE-2.0">Apache License 2.0</a>'
MIRROR_CREDITS = {
    "karan": ('From <a href="https://github.com/karanpratapsingh/system-design">System Design</a> by Karan Pratap Singh, '
              'licensed under <a href="https://creativecommons.org/licenses/by-nc-nd/4.0/">CC BY-NC-ND 4.0</a>. '
              'Text unchanged; converted to this page and its diagrams stored for offline reading. Shared free and without ads.'),
    "kafka": ('From the <a href="https://kafka.apache.org/documentation/#design">Apache Kafka documentation</a>. Apache Kafka, '
              'copyright The Apache Software Foundation; this product includes software developed at The Apache Software Foundation '
              f'(https://www.apache.org/). Licensed under the {APACHE}. Changed: converted to this page; image paths and links to '
              'the rest of the documentation rewritten.'),
    "vllm": ('From the <a href="https://github.com/vllm-project/vllm/tree/main/docs/design">vLLM design documentation</a>, '
             f'copyright the vLLM contributors, licensed under the {APACHE}. Changed: converted to this page, notes restyled, images resized.'),
    "triton": ('From the <a href="https://github.com/triton-inference-server/server/blob/main/docs/user_guide/batcher.md">NVIDIA Triton '
               'Inference Server documentation</a>, copyright NVIDIA CORPORATION &amp; AFFILIATES, licensed under the '
               '<a href="https://github.com/triton-inference-server/server/blob/main/LICENSE">BSD 3-Clause licence</a> (full notice below). '
               'Changed: converted to this page.'),
    "sre": ('From <a href="https://sre.google/sre-book/table-of-contents/">Site Reliability Engineering</a>, edited by Betsy Beyer, '
            'Chris Jones, Jennifer Petoff and Niall Richard Murphy. Copyright © 2017 Google, Inc. Published by O’Reilly Media, Inc. '
            'Licensed under <a href="https://creativecommons.org/licenses/by-nc-nd/4.0/">CC BY-NC-ND 4.0</a>. Text unchanged; '
            'shared free and without ads.'),
}
NOTE_CREDIT = ('<p class="note credit">Written for Loopwise in our own words. The facts, numbers and designs come from the '
               'sources above; read them for the full detail.</p>')


# ---- collect sources ------------------------------------------------------------
# The beginner courses: (section, stage, folder, first number, last number), in reading order.
# " › " in a stage makes a level below it in the Library index.
COURSES = [
    ("System design course", "Stage 1 · The basics", "system-design", 1, 18),
    ("System design course", "Stage 2 · Small problems", "small-problems", 1, 99),
    ("System design course", "Stage 2 · Small problems", "system-design", 19, 19),
    ("System design course", "Stage 3 · Whole systems", "system-design", 20, 20),
    ("System design course", "Stage 3 · Whole systems", "designs", 1, 1),
    ("System design course", "Stage 3 · Whole systems › Easier", "designs", 2, 9),
    ("System design course", "Stage 3 · Whole systems › Medium", "designs", 10, 25),
    ("System design course", "Stage 3 · Whole systems › Harder", "designs", 26, 99),
    ("System design course", "Stage 3 · Whole systems", "system-design", 21, 21),
    ("System design course", "Stage 4 · Going deeper", "system-design", 22, 25),
    ("System design course", "Stage 4 · Going deeper › Research papers", "research", 1, 99),
    ("System design course", "Stage 5 · Other rounds › Machine learning design", "ml-design", 1, 99),
    ("System design course", "Stage 5 · Other rounds › Low-level design", "low-level-design", 1, 99),
    ("System design course", "Glossary, and when to use what", "system-design", 26, 99),
    ("DSA course", "Stage 1 · The basics", "dsa", 1, 8),
    ("DSA course", "Stage 2 · Putting them together", "dsa", 9, 11),
    ("DSA course", "Stage 3 · A whole problem", "dsa", 12, 99),
]
for section, group, folder, first, last in COURSES:
    for f in sorted((READING / "basics" / folder).glob("*.md")):
        if first <= int(f.name[:2]) <= last:
            add(f, f"basics/{folder}/{f.stem}.html", section, group)
for d in ([] if SITE else sorted(NOTES.iterdir())):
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

for f in sorted((READING / "notes").glob("*.md")):
    meta = front_matter(f.read_text(encoding="utf-8"))
    w = meta.get("week", "")
    group = f"Week {w} · {WEEKS[int(w) - 1]}" if w.isdigit() else "Papers and more"
    add(f, f"reading/{f.stem}.html", "System design reading notes", group, title=meta.get("title"),
        sources=meta["sources"], week=w)
for src, out, group, title, credit, kind in MIRRORS:
    add(READING / "mirrors" / src, out, "Open-licensed references", group, title=title, kind=kind, credit=credit)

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
    parts = urllib.parse.urlsplit(url)
    name = pathlib.PurePosixPath(parts.path).name
    if parts.hostname not in ("i.imgur.com", "imgur.com"):  # GitHub paths repeat file names in different folders
        name = slug(parts.path.rsplit(".", 1)[0])[-90:] + pathlib.PurePosixPath(parts.path).suffix
    dest = CACHE / name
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


ADMONITION = re.compile(r'^!!! *(\w+)(?: +"([^"]*)")?\n((?:(?: {4}.*)?\n)+)', re.M)


def admonitions(text):
    """MkDocs '!!! note "Title"' blocks (vLLM's docs) as quoted notes."""
    def one(m):
        body = re.sub(r"^ {4}", "", m.group(3), flags=re.M).strip("\n")
        return f'<blockquote markdown="1">\n**{m.group(2) or m.group(1).capitalize()}**\n\n{body}\n\n</blockquote>\n\n'
    return ADMONITION.sub(one, text)


def render_md(text):
    text = normalize_lists(admonitions(text))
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
<link rel="stylesheet" href="{root}lib.css"><link rel="stylesheet" href="{root}../common/shell.css"></head>
<body>
<div class="site-top"><a href="{root}../">Interview prep</a><a href="{root}../system-design/">System design</a><a href="{root}../dsa/">DSA</a><a href="{root}../behavioural/">Behavioural</a><a href="{root}" aria-current="page">Library</a><a href="{root}../practice/">Practice</a><a href="{root}../search/">Search</a></div>
<script src="{root}../common/shell.js"></script>
<header class="band"><p class="crumb"><a href="{root}">Library</a> / {section} / {group}</p><h1>{title}</h1></header>
<main class="band doc">{body}</main>
<div class="band readbar"><button type="button" class="readbtn" id="readbtn" data-page="{key}">Mark as read</button></div>
<nav class="band pn">{prev}{next}</nav>
{platform}<script src="{root}../common/lw.js"></script>
<script src="{root}../common/ai.js"></script>
<script src="{root}lib.js"></script>
<script src="{root}learn.js"></script>
{extras}</body></html>
"""
EXTRAS = "" if SITE else '<script src="{root}../app/extras.js" defer></script>\n'
# The app's platform functions (LW.P), which common/lw.js picks up as it loads.
PLATFORM = "" if SITE else '<script src="{root}../app/platform.js"></script>\n'
PRIMER_CREDIT = ('<p class="note credit">From <a href="https://github.com/donnemartin/system-design-primer">The System Design Primer</a> by Donne Martin and contributors, '
                 'licensed under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. Changed: converted to this page, images resized.</p>')

CSS = """.credit{margin-top:28px;border-top:1px solid var(--plane);padding-top:10px}
:root{color-scheme:light dark;--bg:light-dark(#fff,#1a1a19);--ink:light-dark(#111,#ececea);--mute:light-dark(#5a5a57,#a5a5a0);--plane:light-dark(#d8d8d4,#2c2c2a);--soft:light-dark(#efefec,#232322);--line:light-dark(#b4b4ae,#50504c);--y:#ffe600}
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
.libbar{display:flex;justify-content:flex-end}.libbar button{font:inherit;font-size:14px;min-height:44px;padding:4px 0;border:0;background:none;color:var(--ink);text-decoration:underline;text-underline-offset:3px;cursor:pointer}
input[type=search]{display:block;font:inherit;width:100%;padding:10px 12px;border:1px solid var(--ink);background:var(--bg);color:var(--ink);margin:8px 0 4px}
.note{font-size:14px;color:var(--mute)}
.readbar{padding-block:8px}.readbtn{font:inherit;font-size:15px;min-height:48px;padding:8px 18px;border:2px solid var(--ink);background:var(--bg);color:var(--ink);cursor:pointer}
.readbtn.on{background:var(--y);color:#111;border-color:#111}
.cont{display:block;border:2px solid var(--ink);padding:12px 14px;margin:8px 0;text-decoration:none;font-weight:500}.cont .note{display:block;font-weight:400}
.hits .hit{display:grid;gap:2px;padding:12px 0;border-bottom:1px solid var(--plane);text-decoration:none}.hits b{font-weight:500}
mark{background:var(--y);color:#111}
html[data-width=narrow] .band{max-width:640px}html[data-width=wide] .band{max-width:1200px}
.tools{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 0}.tools button,.aa button{font:inherit;font-size:14px;min-height:40px;padding:4px 12px;border:1px solid var(--ink);background:var(--bg);color:var(--ink);cursor:pointer}
.tools button[aria-pressed=true]{background:var(--y);color:#111;border-color:#111}
.aa{display:grid;gap:8px;margin-top:10px;padding:10px 12px;background:var(--soft);font-size:14px}.aa[hidden]{display:none}.aa div{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.aa span{min-width:4.5em;text-align:center}
.aa button[aria-pressed=true]{background:var(--ink);color:var(--bg)}
.notes{padding-block:8px 4px}.notes textarea{display:block;width:100%;min-height:110px;font:inherit;font-size:16px;padding:10px 12px;border:1px solid var(--ink);background:var(--bg);color:var(--ink);margin-top:4px;resize:vertical}
.resume{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:5;max-width:min(92vw,560px);font:inherit;font-size:15px;padding:10px 16px;border:2px solid #111;background:var(--y);color:#111;cursor:pointer;box-shadow:0 2px 10px #0004}
.doc img{cursor:zoom-in}
.zoom{position:fixed;inset:0;z-index:20;background:#111;touch-action:none;overflow:hidden}.zoom img{position:absolute;left:0;top:0;transform-origin:0 0;max-width:none;background:#fff;user-select:none;-webkit-user-drag:none}
.zoom .zx{position:absolute;top:10px;right:10px;width:48px;height:48px;font-size:22px;border:2px solid #ececea;background:#111;color:#ececea;cursor:pointer}
.zoom .zh{position:absolute;left:50%;bottom:12px;transform:translateX(-50%);margin:0;padding:4px 10px;background:#111d;color:#ececea;font-size:13px;white-space:nowrap;pointer-events:none}
mark.hl{background:light-dark(#fff3a0,#5c5200);color:inherit;padding:0 1px;cursor:pointer}
.hlbtn{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:6;font:inherit;font-size:15px;padding:10px 18px;border:2px solid #111;background:var(--y);color:#111;cursor:pointer;box-shadow:0 2px 10px #0004}
.hlbtn.ex{bottom:72px;background:var(--bg);color:var(--ink);border-color:var(--ink)}
.expanel{position:fixed;left:0;right:0;bottom:0;max-height:60vh;overflow-y:auto;z-index:7;background:var(--bg);border-top:3px solid var(--ink);padding:12px max(5vw,16px) 20px;box-shadow:0 -4px 18px #0003}
.expanel[hidden]{display:none}.exhead{display:flex;justify-content:space-between;align-items:center;max-width:860px;margin:0 auto}.exclose{font:inherit;border:1px solid var(--ink);background:var(--bg);color:var(--ink);min-width:44px;min-height:44px;cursor:pointer}
.exbody{max-width:860px;margin:0 auto}.exbody .aifb{border-left:4px solid var(--y);padding:4px 0 4px 14px;margin-top:8px}.exbody h4{margin:10px 0 2px;font-size:17px}
.speaking{background:light-dark(#fff8c4,#3a3500);outline:4px solid light-dark(#fff8c4,#3a3500)}
.toc{margin-block:8px 20px;padding:0;font-size:15px;line-height:1.4}.toc summary{padding:11px 14px;font-weight:500;cursor:pointer;border:1px solid var(--line);border-radius:var(--r)}.toc[open] summary{margin-bottom:8px}
.toc a{display:block;padding:6px 12px;text-decoration:none;color:var(--mute);border-left:2px solid var(--line)}.toc a.sub{padding-left:26px}.toc a:hover{color:var(--ink)}.toc a.on{color:var(--ink);border-left-color:var(--fill);font-weight:500}
@media (max-width:1279px){.toc{margin-inline:clamp(16px,4vw,48px)}}
@media (min-width:1280px){html.hastoc:not([data-width=wide]) body{padding-right:272px}html.hastoc body>.site-top{margin-right:-272px}html[data-width=wide].hastoc body>.site-top{margin-right:0}html[data-width=wide] .toc{display:none}
.toc{position:fixed;top:calc(var(--bar) + 24px);bottom:16px;right:20px;width:244px;margin:0;overflow:auto;font-size:14px;scrollbar-width:thin}.toc summary{border:0;padding:0 0 8px;list-style:none;pointer-events:none}.toc summary::-webkit-details-marker{display:none}}
"""


def build_page(i, p):
    root = os.path.relpath(OUT, (OUT / p["out"]).parent) + "/"
    root = "" if root == "./" else root
    if p["kind"] == "md":
        text = p["src"].read_text(encoding="utf-8", errors="replace")
        if SITE and p["out"].startswith("basics/"):  # the website has no chapter notes to point to
            text = re.sub(r"(, or | and )?\[chapter [^\]]*\]\(<[^>]*>\)(, or | and )?", "", text)
            text = re.sub(r"^(Go deeper|Compare with the full version): *\.$", "", text, flags=re.M)
        text = re.sub(r"\A\ufeff?---\s*\n.*?\n---\s*\n", "", text, count=1, flags=re.S)  # YAML front matter: blog metadata, not text
        licence = ""
        if p.get("credit"):  # a mirrored doc's licence header comment, shown with its credit
            m = re.match(r"\A\s*<!--(.*?)-->", text, re.S)
            if m and "copyright" in m.group(1).lower():
                notice = re.sub(r"^#\s?", "", m.group(1).strip("\n"), flags=re.M)
                licence = f'<details class="note"><summary>Licence notice</summary><pre>{html.escape(notice)}</pre></details>'
                text = text[m.end():]
        text = re.sub(r"\A\s*#\s+.+\n", "", text, count=1)  # the title is shown in the header
        body = render_md(text)
    elif p["kind"] == "html":
        licence = ""
        body = re.sub(r"<h1[^>]*>.*?</h1>", "", p["src"].read_text(encoding="utf-8"), count=1, flags=re.S)
    else:
        licence = ""
        body = render_ipynb(p["src"])
    if p.get("credit"):
        body = body + f'<p class="note credit">{MIRROR_CREDITS[p["credit"]]}</p>' + licence
    elif p.get("sources") is not None:  # a reading note: its sources (links to library pages resolve below), then the credit
        lis = "".join(f'<li><a href="{html.escape(u)}">{html.escape(t)}</a></li>' for t, u in p["sources"])
        body = body + (f'<h2 id="sources">Sources and further reading</h2><ul>{lis}</ul>' if lis else "") + NOTE_CREDIT
    body = fix_urls(body, p)
    if p["section"] in ("System design course", "System design notes", "System design reading notes") or (p["section"] == "System design primer" and p["group"] != "Object-oriented design"):
        section_cards(p, body)
    same = [q for q in pages if q["section"] == p["section"]]
    k = same.index(p)

    def nav(q, label):
        if not q:
            return ""
        rel = os.path.relpath(OUT / q["out"], (OUT / p["out"]).parent)
        return f'<a href="{html.escape(rel)}"><span>{label}</span>{html.escape(q["title"])}</a>'

    if p["section"] == "System design primer":
        body = body + PRIMER_CREDIT
    out = PAGE.format(title=html.escape(p["title"]), root=root, key=html.escape(p["out"]), section=html.escape(p["section"]),
                      group=html.escape(p["group"]), body=body, extras=EXTRAS.format(root=root), platform=PLATFORM.format(root=root),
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


class CardText(html.parser.HTMLParser):
    """The start of a section as flashcard-sized HTML: paragraphs and lists only, no
    images, tables or code, links reduced to their text, cut after about LIMIT chars."""
    KEEP = {"p", "ul", "ol", "li", "b", "strong", "em", "i", "code", "br"}
    SKIP = {"pre", "table", "script", "style", "figure", "img", "svg"}
    LIMIT = 480

    def __init__(self, limit=None):
        super().__init__()
        self.out, self.open, self.skip, self.text, self.done = [], [], 0, 0, False
        if limit:
            self.LIMIT = limit

    def handle_starttag(self, tag, attrs):
        if self.done:
            return
        if tag in self.SKIP:
            self.skip += tag != "img"
            return
        if self.skip:
            return
        # Stop at a block boundary once there is enough.
        if tag in ("p", "li", "ul", "ol") and self.text >= self.LIMIT:
            self.done = True
            return
        if tag in self.KEEP:
            self.out.append(f"<{tag}>")
            if tag != "br":
                self.open.append(tag)

    def handle_endtag(self, tag):
        if tag in self.SKIP and tag != "img":
            self.skip = max(0, self.skip - 1)
            return
        if self.done or self.skip or tag not in self.KEEP or tag not in self.open:
            return
        while self.open:
            t = self.open.pop()
            self.out.append(f"</{t}>")
            if t == tag:
                break

    def handle_data(self, data):
        if self.done or self.skip:
            return
        if self.text + len(data) > self.LIMIT + 250:
            data = data[: max(0, self.LIMIT + 250 - self.text)].rsplit(" ", 1)[0] + "…"
            self.done = True
        self.out.append(html.escape(data, quote=False))
        self.text += len(data.strip())

    def result(self):
        return "".join(self.out) + "".join(f"</{t}>" for t in reversed(self.open))


cards = []   # (page out, front, back, kind): kind "s" a section card, "t" a term card,
             # "x" a section card replaced by its term cards (kept only if already studied)
# A list item that names a thing and says what it is: "<li><strong>CDN:</strong> caches …</li>".
TERM = re.compile(r"<li>\s*<(?:strong|b)>([^<]{2,60}?)</(?:strong|b)>\s*[:\-–—]?\s*((?:(?!<li>|<ul>|<ol>|</li>).){25,420})</li>", re.S)
# Headings about the source itself (its repo, credits, reading lists), not about system design.
NOT_A_CARD = re.compile(r"(?i)^(motivation|learn (how|from)|prep for|anki|coding resource|contributing|index of|study guide|source\(s\)|"
                        r"system design interview questions|object-oriented design interview|system design topics: start|review the scalability|"
                        r"next steps|sources and further reading|appendix|additional system design|real world architectures|company engineering|under development|credits|contact|license)")


def section_cards(p, body):
    """Flashcards for each section of a chapter. A section that lists named things ("<b>CDN:</b>
    caches static files …") gets one card per thing: "What does it say about CDN?". Any other
    section gets one card: "Chapter: heading" → its key points."""
    chapter = re.sub(r"^\d+\.\s*", "", p["title"])
    parts = re.split(r"(<h[2-4][^>]*>.*?</h[2-4]>)", body, flags=re.S)
    seen = set()
    for i in range(1, len(parts), 2):
        head = html.unescape(re.sub(r"<[^>]+>", "", parts[i])).strip()
        head = re.sub(r"^(Step \d+\s*[:.-]\s*|\d+[.)]\s+)", "", head).strip()
        if not head or head.lower() in seen or NOT_A_CARD.match(head):
            continue
        ct = CardText()
        ct.feed(parts[i + 1] if i + 1 < len(parts) else "")
        back = re.sub(r"\s+", " ", ct.result()).strip()
        back = re.sub(r"<(p|li|ul|ol)>\s*</\1>", "", back)
        if len(re.sub(r"<[^>]+>", "", back)) < 60:
            continue  # a heading that only introduces subsections
        seen.add(head.lower())
        full = CardText(limit=20000)
        full.feed(parts[i + 1] if i + 1 < len(parts) else "")
        terms = [(t.strip().rstrip(":").strip(), d.strip()) for t, d in TERM.findall(re.sub(r"\s+", " ", full.result()))]
        terms = [(t, d) for t, d in dict(terms).items() if t and len(re.sub(r"<[^>]+>", "", d)) >= 25]
        many = len(terms) >= 2
        cards.append((p["out"], f"{html.escape(chapter)}: <b>{html.escape(head)}</b>. What are the key points?", back, "x" if many else "s"))
        for t, d in terms[:8] if many else []:
            cards.append((p["out"], f'<span class="trap">{html.escape(chapter)} › {html.escape(head)}</span><br>What does it say about <b>{html.escape(t)}</b>?',
                          f"<p><b>{html.escape(t)}</b>: {d}</p>", "t"))


def build_cards():
    """cards.js: loaded on the practice pages after data/cards.js. Adds the Library deck (cards of
    every chapter the user has marked as read, or the AI's quiz cards for it), the user's
    highlights, and their recall gaps (from recall checks and blurts, see learn.js)."""
    if not cards:
        print("warning: no Library cards", file=sys.stderr)
    data = json.dumps([[o, f, b, k] for o, f, b, k in cards], ensure_ascii=False, separators=(",", ":"))
    js = f"""// Generated by build-library.py: flashcards for each section of the system design chapters (and of the primer).
// Loaded after data/cards.js; the deck holds the chapters you have marked as read in the Library.
(() => {{
  const C = {data};
  let lib = {{}};
  try {{ lib = JSON.parse(localStorage.getItem('lw-lib-v1')) || {{}}; }} catch (e) {{}}
  const read = lib.read || {{}}, qc = lib.qc || {{}}, gaps = lib.gaps || {{}};
  // A card you have already studied stays, even where newer cards replace it: the same id as LW.decks().
  let srs = {{}};
  try {{ srs = (JSON.parse(localStorage.getItem('lw-cards-v1')) || {{}}).cards || {{}}; }} catch (e) {{}}
  const hash = s => {{ let h = 5381; for (const c of String(s)) h = (h * 33 + c.charCodeAt(0)) >>> 0; return h.toString(36); }};
  const studied = (deck, f) => !!srs[deck + ':' + hash(String(f).replace(/<[^>]+>/g, ''))];
  // The AI's quiz cards replace a page's built-in ones.
  const mine = C.filter(c => read[c[0]] && ((!qc[c[0]] && c[3] !== 'x') || studied('library', c[1]))).map(c => [c[1], c[2]]);
  Object.entries(qc).forEach(([page, q]) => (q.cards || []).forEach(c => mine.push(c)));
  const n = new Set([...C.filter(c => read[c[0]]).map(c => c[0]), ...Object.keys(qc)]).size;
  (window.LW_CARDS = window.LW_CARDS || []).push({{ id: 'library', area: 'design', cards: mine,
    name: n ? `Library: the ${{n}} page${{n === 1 ? '' : 's'}} you've read` : 'Library chapters (mark a chapter as read to add its cards)' }});
  // Your recall gaps: sections you couldn't recall, and what your blurts missed or got wrong.
  const gl = Object.values(gaps).sort((a, b) => a.at - b.at).map(g => [g.f, g.b]);
  window.LW_CARDS.push({{ id: 'recall', area: 'design', cards: gl,
    name: gl.length ? `Your recall gaps (${{gl.length}})` : 'Your recall gaps (from recall checks and blurts in the Library)' }});
  // Your highlights as cards: the key words of each highlight blanked out, to recall.
  const hl = lib.hl || {{}};
  const esc = s => String(s).replace(/[&<>"]/g, c => ({{ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }}[c]));
  const STOP = new Set('about above after again against because before being below between could doing during further having other should their there these those through under until where which while would your yours itself'.split(' '));
  const cards = [];
  for (const page of Object.values(hl)) for (const h of page.list || []) {{
    const t = h.t.replace(/\\s+/g, ' ').trim(); if (t.length < 12) continue;
    // Blank the two longest distinct words of five letters or more (not common words).
    const words = [...new Set(t.match(/[A-Za-z][A-Za-z0-9-]{{4,}}/g) || [])].filter(w => !STOP.has(w.toLowerCase())).sort((a, b) => b.length - a.length).slice(0, t.length > 120 ? 3 : 2);
    if (!words.length) continue;
    const re = new RegExp('\\\\b(' + words.map(w => w.replace(/-/g, '\\\\-')).join('|') + ')\\\\b', 'g');
    const shown = t.length > 320 ? t.slice(0, 320) + '…' : t;
    cards.push([`<span class="trap">${{esc(page.title)}}</span><br>${{esc(shown).replace(re, '_____')}}`, esc(shown).replace(re, '<b>$1</b>') + (h.n ? `<br><span class="trap">${{esc(h.n)}}</span>` : '')]);
  }}
  window.LW_CARDS.push({{ id: 'highlights', area: 'design', cards,
    name: cards.length ? `Your Library highlights (${{cards.length}})` : 'Your Library highlights (select text in the Library and tap Highlight)' }});
}})();
"""
    (OUT / "cards.js").write_text(js, encoding="utf-8")


def build_pages_list():
    """pages.js: every page's path and section, for the app's stats page."""
    (OUT / "pages.js").write_text("window.LIB_PAGES=" + json.dumps([{"u": p["out"], "s": p["section"]} for p in pages], ensure_ascii=False, separators=(",", ":")) + ";", encoding="utf-8")


LIBJS = r"""// Library: read marks, bookmarks, notes, highlights, reading position, read aloud,
// diagram zoom, text size and width, contents sidebar on wide screens, continue reading,
// full-text search (search.js loads on first use).
(() => {
  const K = 'lw-lib-v1';
  const st = (() => { try { return JSON.parse(localStorage.getItem(K)) || {}; } catch (e) { return {}; } })();
  for (const f of ['read', 'marks', 'notes', 'pos', 'prefs', 'hl']) st[f] = st[f] || {};
  const save = () => { try { localStorage.setItem(K, JSON.stringify(st)); } catch (e) {} };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  window.LWLib = { st, save };   // learn.js (recall checks, blurts, reviews) shares this state
  const app = window.LoopwiseApp;
  // Read aloud: Android's text-to-speech in the app, the browser's own speech elsewhere.
  // Both report back through window.onLoopwiseSpeech(event, id).
  const tts = app ? { speak: (t, id, r) => app.speak(t, id, r), stop: () => app.stopSpeaking() }
    : window.speechSynthesis ? {
      speak(t, id, r) {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(t); u.rate = r; u.lang = 'en-US';
        u.onend = () => window.onLoopwiseSpeech && window.onLoopwiseSpeech('done', id);
        u.onerror = e => { if (!/interrupted|canceled/.test(e.error) && window.onLoopwiseSpeech) window.onLoopwiseSpeech('error', id); };
        speechSynthesis.speak(u);
      },
      stop: () => speechSynthesis.cancel() } : null;
  // Text size: the app's WebView zoom, or the page's own zoom in a browser.
  const zoomGet = () => app ? app.getTextZoom() : (st.prefs.zoom || 100);
  const zoomSet = v => { if (app) app.setTextZoom(v); else { st.prefs.zoom = v; save(); applyZoom(); } };
  const applyZoom = () => { const d = document.querySelector('main.doc'); if (d && !app) d.style.zoom = (st.prefs.zoom || 100) / 100; };
  applyZoom();
  document.documentElement.dataset.width = st.prefs.width || 'normal';
  const btn = document.getElementById('readbtn');
  if (btn) article(); else index();

  function article() {
    const key = btn.dataset.page, title = document.title, doc = document.querySelector('main.doc');
    const prev = st.pos[key];
    st.last = { page: key, title, at: Date.now(), anchor: (prev && prev.a) || '' }; save();
    const paint = () => { const r = !!st.read[key]; btn.textContent = r ? 'Read ✓  (tap to unmark)' : 'Mark as read'; btn.classList.toggle('on', r); };
    btn.onclick = () => {
      if (st.read[key]) delete st.read[key]; else st.read[key] = new Date().toISOString().slice(0, 10);
      save(); paint();
      dispatchEvent(new CustomEvent('lw-lib-read', { detail: { key, read: !!st.read[key] } }));
    };
    paint();

    // Tools under the title: bookmark, notes, text size and width.
    document.querySelector('header.band').insertAdjacentHTML('beforeend',
      `<div class="tools"><button type="button" id="markbtn"></button><button type="button" id="notesbtn">Notes</button><button type="button" id="aabtn" aria-expanded="false" aria-controls="aa">Aa</button>${tts ? '<button type="button" id="listen" aria-pressed="false">Listen</button>' : ''}</div>
      <div class="aa" id="aa" hidden><div>Text size <button type="button" data-z="-10" aria-label="Smaller text">A−</button><span id="zv"></span><button type="button" data-z="10" aria-label="Larger text">A+</button></div>
      <div>Width <button type="button" data-w="narrow">Narrow</button><button type="button" data-w="normal">Normal</button><button type="button" data-w="wide">Wide</button></div>
      ${tts ? '<div>Listening speed <button type="button" data-r="0.8">0.8×</button><button type="button" data-r="1">1×</button><button type="button" data-r="1.25">1.25×</button><button type="button" data-r="1.5">1.5×</button></div>' : ''}</div>`);
    const mark = document.getElementById('markbtn');
    const paintMark = () => { const m = !!st.marks[key]; mark.textContent = m ? '★ Bookmarked' : '☆ Bookmark'; mark.setAttribute('aria-pressed', m); };
    mark.onclick = () => { if (st.marks[key]) delete st.marks[key]; else st.marks[key] = { title, at: Date.now() }; save(); paintMark(); };
    paintMark();
    const aa = document.getElementById('aa'), aab = document.getElementById('aabtn');
    aab.onclick = () => { aa.hidden = !aa.hidden; aab.setAttribute('aria-expanded', !aa.hidden); };
    const paintAa = () => {
      aa.querySelectorAll('[data-w]').forEach(b => b.setAttribute('aria-pressed', b.dataset.w === (st.prefs.width || 'normal')));
      aa.querySelectorAll('[data-r]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.r === (st.prefs.rate || 1)));
      const zv = document.getElementById('zv'); if (zv) zv.textContent = zoomGet() + '%';
    };
    aa.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.w) { st.prefs.width = b.dataset.w; document.documentElement.dataset.width = b.dataset.w; save(); }
      if (b.dataset.r) { st.prefs.rate = +b.dataset.r; save(); }
      if (b.dataset.z) zoomSet(Math.max(70, Math.min(200, zoomGet() + +b.dataset.z)));
      setTimeout(paintAa, 50);
    });
    paintAa();

    // Notes on this page, saved as you type.
    document.querySelector('.readbar').insertAdjacentHTML('afterend',
      `<div class="band notes"><label for="note" class="note">Your notes on this page</label><textarea id="note" placeholder="Key points, questions, what to revisit"></textarea><span class="note" id="noteSaved"></span></div>`);
    const note = document.getElementById('note'), saved = document.getElementById('noteSaved');
    note.value = (st.notes[key] && st.notes[key].t) || '';
    let nt = null;
    note.addEventListener('input', () => { clearTimeout(nt); saved.textContent = ''; nt = setTimeout(() => {
      const t = note.value.trim();
      if (t) st.notes[key] = { t: note.value, title, at: Date.now() }; else delete st.notes[key];
      save(); saved.textContent = 'Saved';
    }, 600); });
    document.getElementById('notesbtn').onclick = () => { note.scrollIntoView({ behavior: 'smooth', block: 'center' }); note.focus({ preventScroll: true }); };

    // Reading position: the last heading above the top of the screen.
    const heads = [...doc.querySelectorAll('h1[id],h2[id],h3[id],h4[id]')];
    // Contents: beside the page on wide screens, a closed box above it otherwise.
    const tocHeads = heads.filter(h => /^H[23]$/.test(h.tagName));
    const toc = tocHeads.length >= 3 ? Object.assign(document.createElement('details'), { className: 'toc' }) : null;
    if (toc) {
      doc.before(toc); document.documentElement.classList.add('hastoc');
      const wide = matchMedia('(min-width:1280px)'), fit = () => { toc.open = wide.matches; };
      fit(); wide.addEventListener('change', fit);
      toc.addEventListener('click', e => { if (e.target.closest('a') && !wide.matches) toc.open = false; });
    }
    if (toc) toc.innerHTML = '<summary>On this page</summary>' + tocHeads.map(h => `<a href="#${esc(h.id)}" class="${h.tagName === 'H3' ? 'sub' : ''}">${esc(h.textContent.trim())}</a>`).join('');
    let pt = null;
    addEventListener('scroll', () => {
      if (pt) return;
      pt = setTimeout(() => {
        pt = null;
        const old = st.pos[key];
        if (scrollY < 300) { if (!old) return; delete st.pos[key]; st.last.anchor = ''; save(); return; }
        let h = null;
        for (const x of heads) { if (x.getBoundingClientRect().top <= 90) h = x; else break; }
        const a = h ? h.id : '';
        toc?.querySelectorAll('a').forEach(l => l.classList.toggle('on', l.hash === '#' + a));
        if (old && old.a === a && (a || Math.abs(old.y - scrollY) < 500)) return;
        st.pos[key] = { a, y: Math.round(scrollY), t: h ? h.textContent.trim().slice(0, 80) : '' };
        st.last.anchor = a; save();
      }, 800);
    }, { passive: true });
    if (prev && !location.hash) {
      const chip = Object.assign(document.createElement('button'), { type: 'button', className: 'resume' });
      chip.textContent = `Continue from “${prev.t || 'where you stopped'}” ↓`;
      chip.onclick = () => { const t = prev.a && document.getElementById(prev.a); if (t) t.scrollIntoView(); else scrollTo(0, prev.y); chip.remove(); };
      setTimeout(() => { if (scrollY > 300) return; document.body.append(chip); setTimeout(() => chip.remove(), 12000); }, 400);
    }

    // Diagrams: tap to view full screen; pinch, drag and double-tap to zoom; Back closes.
    doc.addEventListener('click', e => { const img = e.target.closest('img'); if (img && !img.closest('a')) zoom(img); });

    highlights(key, title, doc);
    if (tts) readAloud(doc);
  }

  // Highlights: select text, tap Highlight. Each is saved as its text with a little context
  // either side, and found again when the page opens; tap one to remove it.
  function highlights(key, title, doc) {
    const list = () => (st.hl[key] && st.hl[key].list) || [];
    const setList = l => { if (l.length) st.hl[key] = { title, at: Date.now(), list: l }; else delete st.hl[key]; save(); };
    const nodes = () => { const w = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT), out = []; let n, pos = 0; while ((n = w.nextNode())) { out.push([n, pos]); pos += n.data.length; } return out; };
    const textOf = ns => ns.map(([n]) => n.data).join('');
    function wrap(start, end, id) {
      for (const [n, pos] of nodes()) {
        const a = Math.max(start, pos), b = Math.min(end, pos + n.data.length);
        if (a >= b || !n.data.slice(a - pos, b - pos).trim()) continue;
        const r = document.createRange(); r.setStart(n, a - pos); r.setEnd(n, b - pos);
        const m = Object.assign(document.createElement('mark'), { className: 'hl' }); m.dataset.hl = id;
        r.surroundContents(m);
      }
    }
    function apply(h) {
      const text = textOf(nodes());
      let best = -1, i = text.indexOf(h.t);
      while (i >= 0) { if (best < 0 || text.slice(Math.max(0, i - h.p.length), i) === h.p) { best = i; if (text.slice(Math.max(0, i - h.p.length), i) === h.p) break; } i = text.indexOf(h.t, i + 1); }
      if (best >= 0) wrap(best, best + h.t.length, h.id);
    }
    list().forEach(apply);
    const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'hlbtn', hidden: true });
    document.body.append(btn);
    // Explain the selected passage with the AI (Claude, Gemini, …), when the user has added a key.
    const AI = window.LW && window.LW.AI, ai = () => AI && AI.configured(), who = () => (AI && AI.name ? AI.name() : 'Claude');
    const ex = Object.assign(document.createElement('button'), { type: 'button', className: 'hlbtn ex', hidden: true, textContent: 'Explain' });
    const panel = Object.assign(document.createElement('div'), { className: 'expanel', hidden: true });
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Explanation');
    panel.innerHTML = '<div class="exhead"><b></b><button type="button" class="exclose" aria-label="Close">✕</button></div><div class="exbody"></div>';
    document.body.append(ex, panel);
    panel.querySelector('.exclose').onclick = () => { panel.hidden = true; };
    ex.addEventListener('mousedown', e => e.preventDefault());
    ex.onclick = () => {
      const passage = getSelection().toString().trim().slice(0, 3000); if (!passage) return;
      ex.hidden = btn.hidden = true; panel.hidden = false; panel.querySelector('.exhead b').textContent = `${who()} explains`;
      AI.explain(panel.querySelector('.exbody'), { topic: title, passage, kind: 'passage' });
    };
    let pending = null;
    document.addEventListener('selectionchange', () => { clearTimeout(pending); pending = setTimeout(() => {
      const sel = getSelection(), r = sel.rangeCount && sel.getRangeAt(0);
      if (!r || r.collapsed || !doc.contains(r.commonAncestorContainer) || sel.toString().trim().length < 3) { if (btn.dataset.mode === 'add') btn.hidden = true; ex.hidden = true; return; }
      btn.dataset.mode = 'add'; btn.textContent = 'Highlight'; btn.hidden = false; ex.hidden = !ai(); ex.textContent = `Explain with ${who()}`;
    }, 250); });
    btn.addEventListener('mousedown', e => e.preventDefault());   // keep the selection
    btn.onclick = () => {
      if (btn.dataset.mode === 'remove') {
        const id = btn.dataset.id;
        doc.querySelectorAll(`mark.hl[data-hl="${id}"]`).forEach(m => m.replaceWith(...m.childNodes));
        doc.normalize(); setList(list().filter(h => h.id !== id)); btn.hidden = true; return;
      }
      const sel = getSelection(); if (!sel.rangeCount) return;
      const r = sel.getRangeAt(0), pre = document.createRange();
      pre.setStart(doc, 0); pre.setEnd(r.startContainer, r.startOffset);
      const text = textOf(nodes()), start = pre.toString().length, end = start + r.toString().length;
      const h = { id: 'h' + Date.now(), t: text.slice(start, end), p: text.slice(Math.max(0, start - 30), start), s: text.slice(end, end + 30), at: Date.now() };
      sel.removeAllRanges(); btn.hidden = true;
      if (!h.t.trim()) return;
      wrap(start, end, h.id); setList([...list(), h]);
    };
    doc.addEventListener('click', e => {
      const m = e.target.closest('mark.hl');
      if (!m) { if (btn.dataset.mode === 'remove') btn.hidden = true; return; }
      btn.dataset.mode = 'remove'; btn.dataset.id = m.dataset.hl; btn.textContent = 'Remove highlight'; btn.hidden = false;
    });
  }

  // Read aloud with Android's text-to-speech, a paragraph at a time from where you are.
  function readAloud(doc) {
    const btn = document.getElementById('listen');
    const blocks = [...doc.querySelectorAll('p,h1,h2,h3,h4,li,blockquote')].filter(el => !el.closest('pre,table') && !el.querySelector('p,li') && el.innerText.trim());
    let i = -1, on = false;
    const mark = () => blocks.forEach((b, k) => b.classList.toggle('speaking', on && k === i));
    const next = () => {
      i++;
      if (!on || i >= blocks.length) return stop();
      mark();
      const r = blocks[i].getBoundingClientRect();
      if (r.top < 0 || r.bottom > innerHeight) blocks[i].scrollIntoView({ block: 'center', behavior: 'smooth' });
      tts.speak(blocks[i].innerText.replace(/\s+/g, ' ').trim(), 'lib-' + i, st.prefs.rate || 1);
    };
    const stop = () => { on = false; tts.stop(); mark(); btn.textContent = 'Listen'; btn.setAttribute('aria-pressed', 'false'); };
    window.onLoopwiseSpeech = (ev, id) => { if (!on || id !== 'lib-' + i) return; if (ev === 'done') next(); if (ev === 'error') stop(); };
    btn.onclick = () => {
      if (on) return stop();
      on = true; btn.textContent = 'Stop'; btn.setAttribute('aria-pressed', 'true');
      const first = blocks.findIndex(b => b.getBoundingClientRect().bottom > 80);
      i = (first < 0 ? 0 : first) - 1; next();
    };
    addEventListener('pagehide', () => { if (on) tts.stop(); });
  }

  function zoom(src) {
    const z = document.createElement('div');
    z.className = 'zoom';
    z.innerHTML = '<img alt=""><button type="button" class="zx" aria-label="Close">✕</button><p class="zh">Pinch or double-tap to zoom · Back to close</p>';
    const im = z.querySelector('img');
    im.alt = src.alt; im.src = src.currentSrc || src.src;
    document.body.append(z); document.body.style.overflow = 'hidden';
    // Cover what is actually on screen: the visual viewport can sit below the layout one.
    const vv = window.visualViewport;
    const place = () => { if (vv) Object.assign(z.style, { inset: 'auto', top: vv.offsetTop + 'px', left: vv.offsetLeft + 'px', width: vv.width + 'px', height: vv.height + 'px' }); };
    place();
    history.pushState({ zoom: 1 }, '');
    let s = 1, x = 0, y = 0, fit = 1, base = null, lastTap = 0;
    const pts = new Map();
    const at = e => { const r = z.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const apply = () => { im.style.transform = `translate(${x}px,${y}px) scale(${s})`; };
    const reset = () => {
      const W = z.clientWidth, H = z.clientHeight, w = im.naturalWidth || 1, h = im.naturalHeight || 1;
      im.style.width = w + 'px'; fit = Math.min(W / w, H / h); s = fit; x = (W - w * s) / 2; y = (H - h * s) / 2; apply();
    };
    im.complete ? reset() : (im.onload = reset);
    const rebase = () => {
      const p = [...pts.values()];
      base = { s, x, y, p: p.map(q => ({ ...q })), d: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0,
        c: p.length > 1 ? { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 } : p[0] };
    };
    const scaleAt = (ns, cx, cy, from) => { ns = Math.max(fit * 0.8, Math.min(fit * 10, ns)); x = cx - (cx - from.x) * ns / from.s; y = cy - (cy - from.y) * ns / from.s; s = ns; };
    z.addEventListener('pointerdown', e => {
      if (e.target.closest('.zx')) return;
      z.setPointerCapture(e.pointerId); pts.set(e.pointerId, at(e)); rebase();
      if (pts.size === 1) {
        if (Date.now() - lastTap < 300) { const t = at(e); scaleAt(s > fit * 1.5 ? fit : fit * 2.5, t.x, t.y, { s, x, y }); if (s === fit) reset(); apply(); lastTap = 0; }
        else lastTap = Date.now();
      }
    });
    z.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId) || !base) return;
      pts.set(e.pointerId, at(e));
      const p = [...pts.values()];
      if (p.length > 1 && base.d) {
        const c = { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 };
        scaleAt(base.s * Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) / base.d, base.c.x, base.c.y, base);
        x += c.x - base.c.x; y += c.y - base.c.y;
      } else if (p.length === 1 && base.p.length === 1) {
        x = base.x + p[0].x - base.p[0].x; y = base.y + p[0].y - base.p[0].y;
      }
      apply();
    });
    const up = e => { pts.delete(e.pointerId); if (s < fit) reset(); rebase(); };
    z.addEventListener('pointerup', up); z.addEventListener('pointercancel', up);
    vv?.addEventListener('resize', place);
    const close = () => { vv?.removeEventListener('resize', place); removeEventListener('popstate', close); removeEventListener('keydown', key); z.remove(); document.body.style.overflow = ''; };
    const key = e => { if (e.key === 'Escape') history.back(); };
    addEventListener('popstate', close); addEventListener('keydown', key);
    z.querySelector('.zx').onclick = () => history.back();
  }

  function index() {
    const params = new URLSearchParams(location.search);
    // Launcher shortcut "Continue reading".
    if (params.has('continue') && st.last) { location.replace(st.last.page + (st.last.anchor ? '#' + st.last.anchor : '')); return; }
    document.querySelectorAll('#lib a[data-page]').forEach(a => { if (st.read[a.dataset.page]) a.classList.add('read'); });
    document.querySelectorAll('#lib details').forEach(d => {
      const all = d.querySelectorAll('a[data-page]').length, read = d.querySelectorAll('a.read').length;
      const c = d.querySelector('[data-count]');
      c.textContent = read === all ? '✓ all read' : `${read}/${all}`; c.title = `${read} of ${all} pages read`;
    });
    // The tree opens as you left it; the first time, at the page you read last, or at the first course.
    // The key has no lw- prefix, so it stays out of backups and sync.
    const dets = [...document.querySelectorAll('#lib details')], OPEN = 'lib-open';
    let open = null;
    try { open = JSON.parse(localStorage.getItem(OPEN)); } catch (e) {}
    const here = st.last && [...document.querySelectorAll('#lib a[data-page]')].find(a => a.dataset.page === st.last.page);
    if (here) here.classList.add('here');
    if (Array.isArray(open)) dets.forEach(d => { d.open = open.includes(d.dataset.k); });
    else if (here) for (let d = here.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
    else if (dets[0]) dets[0].open = true;
    const all = document.getElementById('liball');
    const label = () => { all.textContent = dets.some(d => d.open) ? 'Close all' : 'Open all'; };
    const keep = () => { label(); try { localStorage.setItem(OPEN, JSON.stringify(dets.filter(d => d.open).map(d => d.dataset.k))); } catch (e) {} };
    label();
    all.onclick = () => { const to = !dets.some(d => d.open); dets.forEach(d => { d.open = to; }); keep(); };
    // On click, not on toggle: opening them above fires toggle too.
    dets.forEach(d => d.firstElementChild.addEventListener('click', () => setTimeout(keep)));
    const total = document.querySelectorAll('#lib a[data-page]').length, read = document.querySelectorAll('#lib a.read').length;
    const marks = Object.entries(st.marks).sort((a, b) => b[1].at - a[1].at);
    const notes = Object.entries(st.notes).sort((a, b) => b[1].at - a[1].at);
    const hls = Object.entries(st.hl).filter(([, h]) => h.list && h.list.length).sort((a, b) => b[1].at - a[1].at);
    const cont = document.getElementById('cont');
    if (cont) cont.innerHTML = (st.last ? `<a class="cont" href="${esc(st.last.page + (st.last.anchor ? '#' + st.last.anchor : ''))}"><span class="note">Continue reading</span>${esc(st.last.title)}</a>` : '') +
      `<p class="note">${read} of ${total} pages read.</p>` +
      (marks.length || notes.length || hls.length ? `<div class="mine">` +
        (marks.length ? `<h2>Bookmarks</h2><ul>${marks.map(([k, m]) => `<li><a href="${esc(k)}">${esc(m.title)}</a></li>`).join('')}</ul>` : '') +
        (notes.length ? `<h2>Your notes</h2><ul>${notes.map(([k, n]) => `<li><a href="${esc(k)}">${esc(n.title)}<span class="note">${esc(n.t.trim().replace(/\s+/g, ' ').slice(0, 140))}${n.t.trim().length > 140 ? '…' : ''}</span></a></li>`).join('')}</ul>` : '') +
        (hls.length ? `<h2>Highlights</h2><ul>${hls.map(([k, h]) => `<li><a href="${esc(k)}">${esc(h.title)}${h.list.slice(0, 3).map(x => `<span class="note">“${esc(x.t.trim().slice(0, 160))}”</span>`).join('')}${h.list.length > 3 ? `<span class="note">and ${h.list.length - 3} more</span>` : ''}</a></li>`).join('')}</ul>` : '') +
        `</div>` : '');
    const q = document.getElementById('q'), hits = document.getElementById('hits');
    if (params.has('search')) { q.scrollIntoView({ block: 'center' }); q.focus(); }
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
  }
})();
"""


ABOUT = {  # one line under each section's name in the index
    "System design course": "From the first basics, through small problems, to 36 whole systems",
    "DSA course": "The structures one by one, then together, then a whole problem",
    "System design notes": "28 chapters with diagrams",
    "System design primer": "Donne Martin's guide, with worked designs",
    "System design reading notes": "The 12-week course's papers and blogs in ten minutes each",
    "Open-licensed references": "Google SRE book, Kafka, vLLM, Triton and a complete free course",
    "DSA guides": "14 patterns, about seven parts each",
    "Pattern guides and checklists": "Longer guides and problem lists",
}


def leaf(p):
    """A page in the tree: {n: number, t: name, u: address}. The number stands apart, and words that
    only repeat the folder's name go: "Small problem 7: an endless list" is 7, "An endless list"."""
    m = re.match(r"(?:(?:Small problem|Research|ML design|Low-level design|.*? — Part) )?(\d+)[.:] (.*)", p["title"])
    no, name = m.groups() if m else ("", p["title"])
    if p["out"].startswith("basics/system-design/") and p["group"] != "Stage 1 · The basics":
        no = ""  # lesson 19 after small problem 14 reads as a mistake
    return {**({"n": no} if no else {}), "t": name[:1].upper() + name[1:], "u": p["out"], "full": p["title"]}


def folder(items):
    """What a folder holds. items: (path below this folder, page), in reading order."""
    kids = []
    for path, p in items:
        if not path:
            kids.append(leaf(p))
        # All pages of the subfolder, wherever they come: a stage may have pages before and after it.
        elif not any("k" in k and k["t"] == path[0] for k in kids):
            kids.append({"t": path[0], "k": folder([(q[1:], x) for q, x in items if q[:1] == path[:1]])})
    return kids


def sections():
    """The whole Library as a tree: section, then stage or topic, then pages."""
    out = []
    for section in dict.fromkeys(p["section"] for p in pages):
        mine = [p for p in pages if p["section"] == section]
        # A folder that would hold a single page is left out: the page stands in its place.
        only = {g for g in {p["group"] for p in mine} if sum(p["group"] == g for p in mine) == 1 and not re.match("Stage|Week", g)}
        one = len({p["group"] for p in mine}) == 1
        out.append({"t": section, "a": "dsa" if re.match("DSA|Pattern", section) else "system-design",
                    "k": folder([([] if one or p["group"] in only else p["group"].split(" › "), p) for p in mine])})
    return out


def pages_in(node):
    return 1 if "u" in node else sum(pages_in(k) for k in node["k"])


def branch(node, key=""):
    """A node of the tree as HTML, for the Library index."""
    e = html.escape
    if "u" in node:
        no = f'<span class="no">{node["n"]}</span>' if "n" in node else ""
        return f'<a href="{e(node["u"])}" data-page="{e(node["u"])}" data-title="{e(node["full"])}">{no}<span class="nm">{e(node["t"])}</span></a>'
    about = f'<span class="note">{e(ABOUT[node["t"]])}</span>' if not key and node["t"] in ABOUT else ""
    key = f'{key}/{node["t"]}' if key else node["t"]
    return (f'<details data-k="{e(key)}"><summary><span class="nm">{e(node["t"])}{about}</span><span class="ct" data-count>{pages_in(node)}</span></summary>'
            f'<ul>{"".join("<li>" + branch(k, key) + "</li>" for k in node["k"])}</ul></details>')


def build_nav():
    """nav.js: the tree for the sidebar (common/shell.js)."""
    def slim(n):
        return {k: [slim(x) for x in v] if k == "k" else v for k, v in n.items() if k != "full"}
    (OUT / "nav.js").write_text("window.LW_NAV=" + json.dumps([slim(n) for n in sections()], ensure_ascii=False, separators=(",", ":")) + ";", encoding="utf-8")


def build_index():
    parts = [branch(n) for n in sections()]
    intro = ("Free reading: a system design course from the basics to whole systems, a DSA course, notes on the system design course's papers and blogs, The System Design Primer (CC BY 4.0, by Donne Martin "
             "and contributors), open-licensed references (Kafka, vLLM, Triton, the Google SRE book, Karan Pratap Singh's course) and DSA pattern guides. "
             "Pages you open are kept for offline reading. The Android app also has chapter notes on the System Design Interview books."
             if SITE else "Everything here, diagrams included, is stored in the app and readable offline.")
    body = f"""<div id="cont"></div>
<label for="q" class="note">Search every page</label><input type="search" id="q" placeholder="e.g. consistent hashing, monotonic stack, idempotency">
<div id="hits" class="hits" aria-live="polite"></div>
<div id="lib"><div class="libbar"><button type="button" id="liball">Open all</button></div><div class="tree big">{''.join(parts)}</div></div>
<p class="note">{intro}</p>"""
    page = PAGE.format(title="Library", root="", key="", section="", group="", body=body, prev="", next="", extras=EXTRAS.format(root=""), platform=PLATFORM.format(root=""))
    page = page.replace('<div class="band readbar"><button type="button" class="readbtn" id="readbtn" data-page="">Mark as read</button></div>\n', "")
    page = page.replace('<p class="crumb"><a href="">Library</a> /  / </p>', '<p class="crumb">Read offline</p>')
    (OUT / "index.html").write_text(page, encoding="utf-8")


def main():
    for d in ((PRIMER, GUIDES, LISTS, READING) if SITE else (NOTES, PRIMER, GUIDES, LISTS, READING)):
        if not d.exists():
            sys.exit(f"missing source folder: {d}")
    OUT.mkdir(parents=True, exist_ok=True)
    # Drop old pages; keep converted images (img/) as a cache.
    for child in OUT.iterdir():
        if child.name != "img":
            shutil.rmtree(child) if child.is_dir() else child.unlink()
    (OUT / "lib.css").write_text(CSS, encoding="utf-8")
    (OUT / "lib.js").write_text(LIBJS, encoding="utf-8")
    shutil.copy(APP / "scripts/library/learn.js", OUT / "learn.js")
    for i, p in enumerate(pages):
        build_page(i, p)
    build_index()
    build_search()
    build_cards()
    build_pages_list()
    build_nav()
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
