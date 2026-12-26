#!/usr/bin/env python3
"""Download the open-licensed system design reading that the library mirrors.

Writes SOURCE_ROOT/reading/mirrors/ (default ~/abh/codehall/learn/sysdesign), which
build-library.py turns into library pages, each with its credit and licence. Only
sources whose licence allows redistribution are listed here; everything else the
course links to gets our own notes (reading/notes/) instead.

  kafka/   Apache Kafka docs, design section            Apache-2.0
  vllm/    vLLM design docs (PagedAttention, prefix caching, architecture)  Apache-2.0
  triton/  NVIDIA Triton Inference Server, batchers      BSD-3-Clause
  sre/     Google SRE book, chapters 4, 21, 22           CC BY-NC-ND 4.0 (verbatim; Loopwise is free)
  karan/   Karan Pratap Singh, System Design course      CC BY-NC-ND 4.0 (verbatim)

Usage: scripts/fetch-reading.py [SOURCE_ROOT]
"""
import pathlib, re, sys, urllib.request

ROOT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else pathlib.Path.home() / "abh/codehall/learn/sysdesign")
OUT = ROOT / "reading/mirrors"
UA = {"User-Agent": "Mozilla/5.0"}


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return r.read()


def save(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data if isinstance(data, bytes) else data.encode("utf-8"))


def raw(repo, branch, path):
    return get(f"https://raw.githubusercontent.com/{repo}/{branch}/{path}").decode("utf-8")


def kafka():
    md = raw("apache/kafka", "trunk", "docs/design/design.md")
    for n in set(re.findall(r"/\{version\}/images/([\w.-]+)", md)):
        save(OUT / "kafka/images" / n, get(f"https://raw.githubusercontent.com/apache/kafka/trunk/docs/images/{n}"))
    md = re.sub(r"\(/\{version\}/images/", "(images/", md)
    # Links into the rest of the Kafka docs go to the live site.
    md = re.sub(r"\]\(/\{version\}/", "](https://kafka.apache.org/documentation/", md)
    md = re.sub(r'href="/\{version\}/', 'href="https://kafka.apache.org/documentation/', md)
    save(OUT / "kafka/design.md", md)


def vllm():
    for name in ("paged_attention", "prefix_caching", "arch_overview"):
        md = raw("vllm-project/vllm", "main", f"docs/design/{name}.md")
        for p in set(re.findall(r"\]\((\.\./assets/[^)\s]+)\)", md)):
            save(OUT / "vllm" / p[3:], get(f"https://raw.githubusercontent.com/vllm-project/vllm/main/docs/{p[3:]}"))
        save(OUT / f"vllm/design/{name}.md", md)


def triton():
    save(OUT / "triton/batcher.md", raw("triton-inference-server/server", "main", "docs/user_guide/batcher.md"))


def karan():
    save(OUT / "karan/README.md", raw("karanpratapsingh/system-design", "main", "README.md"))


def sre():
    for slug in ("service-level-objectives", "handling-overload", "addressing-cascading-failures"):
        page = get(f"https://sre.google/sre-book/{slug}/").decode("utf-8")
        # The chapter is everything in #content before the footer (some chapters wrap it
        # in a <section>, some don't); drop the two </div> that close #content and #maia-main.
        mark = '<div class="content" id="content">'
        start, foot = page.find(mark), page.find('<div class="footer">')
        if start < 0 or foot < 0:
            sys.exit(f"sre: chapter body not found in {slug}")
        body = page[start + len(mark):foot].rstrip()
        for _ in range(2):
            body = re.sub(r"</div>\s*\Z", "", body).rstrip()

        def img(mm):
            src = mm.group(1)
            name = src.rsplit("/", 1)[-1]
            save(OUT / "sre/img" / name, get("https://sre.google" + src))
            return f'src="img/{name}"'

        body = re.sub(r'src="(/img/[^"]+)"', img, body)
        body = re.sub(r'href="/', 'href="https://sre.google/', body)
        save(OUT / f"sre/{slug}.html", body)


if __name__ == "__main__":
    for f in (kafka, vllm, triton, karan, sre):
        f()
        print("fetched", f.__name__)
