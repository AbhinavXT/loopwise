#!/bin/sh
# Copy the Loopwise website into the app's assets and (re)build the reading library.
# Usage: scripts/sync-site.sh [path-to-interview-prep-repo]
set -eu
SRC="${1:-$HOME/abh/codehall/learn/sysdesign/interview-prep}"
HERE="$(cd "$(dirname "$0")" && pwd)"
DEST="$HERE/../app/src/main/assets/site"
[ -f "$SRC/index.html" ] || { echo "No site at $SRC" >&2; exit 1; }
mkdir -p "$DEST"
# Replace the site; library/ is rebuilt below (its converted images are kept as a cache).
find "$DEST" -mindepth 1 -maxdepth 1 ! -name library -exec rm -rf {} +
cp "$SRC/index.html" "$DEST/"
for d in system-design dsa behavioural practice common data; do
  cp -R "$SRC/$d" "$DEST/"
done
find "$DEST" -name '*.cpp' -delete   # the C++ template sources are for the repo, not the app
cp "$HERE/app-links.js" "$DEST/"
cp -R "$HERE/app-site" "$DEST/app"   # app-only scripts and pages (extras.js, stats/)

find "$DEST" -name '*.html' ! -path "$DEST/library/*" | while read -r f; do
  perl -0pi -e '
    # Load the web font without blocking: offline, pages show at once in the system font.
    s{<link href="(https://fonts\.googleapis\.com/[^"]+)" rel="stylesheet">}{<link href="$1" rel="stylesheet" media="print" onload="this.media=\x27all\x27">}g;
    # Add Library to the shared top bar, at the same depth as the Behavioural link.
    s{(<a href="((?:\.\./)*)behavioural/"[^>]*>Behavioural</a>)}{$1<a href="$2library/">Library</a>};
  ' "$f"
done
# Practice belongs after Library in the bar: move it to the end.
find "$DEST" -name '*.html' ! -path "$DEST/library/*" -exec perl -0pi -e 's{(<a href="(?:\.\./)*practice/"[^>]*>Practice</a>)(<a href="(?:\.\./)*library/">Library</a>)}{$2$1}' {} +
perl -0pi -e 's{</body>}{<script src="app-links.js" defer></script>\n</body>}' "$DEST/index.html"
for d in system-design dsa behavioural; do
  perl -0pi -e 's{</body>}{<script src="../app-links.js" defer></script>\n</body>}' "$DEST/$d/index.html"
done
# Every page loads the app-only extras (backup, widget numbers, recording, ...), and pages
# with flashcards also load the Library's deck right after data/cards.js.
find "$DEST" -name '*.html' ! -path "$DEST/library/*" ! -path "$DEST/app/*" | while read -r f; do
  rel=$(dirname "${f#"$DEST"/}" | awk -F/ '$0=="."{print "";next}{s="";for(i=1;i<=NF;i++)s=s"../";print s}')
  REL="$rel" perl -0pi -e '
    s{(<script src="$ENV{REL}data/cards\.js"></script>)}{$1\n<script src="$ENV{REL}library/cards.js"></script>};
    s{</body>}{<script src="$ENV{REL}app/extras.js" defer></script>\n</body>};
  ' "$f"
done
echo "Copied site from $SRC"

python3 "$HERE/build-library.py"
