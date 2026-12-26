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
cp "$SRC/index.html" "$SRC/icon.svg" "$DEST/"
# The website's own library (no System Design Interview notes) is not copied: the app's
# is built below. sw.js, the manifest and the sitemap are for the website only.
for d in system-design dsa behavioural practice common data companies search privacy icons; do
  cp -R "$SRC/$d" "$DEST/"
done
find "$DEST" -name '*.cpp' -delete   # the C++ template sources are for the repo, not the app
cp "$HERE/app-links.js" "$DEST/"
cp -R "$HERE/app-site" "$DEST/app"   # app-only scripts: platform.js, extras.js and page modules

# Load the web font without blocking: offline, pages show at once in the system font.
find "$DEST" -name '*.html' ! -path "$DEST/library/*" -exec perl -0pi -e \
  's{<link href="(https://fonts\.googleapis\.com/[^"]+)" rel="stylesheet">}{<link href="$1" rel="stylesheet" media="print" onload="this.media=\x27all\x27">}g' {} +
perl -0pi -e 's{</body>}{<script src="app-links.js" defer></script>\n</body>}' "$DEST/index.html"
for d in system-design dsa behavioural; do
  perl -0pi -e 's{</body>}{<script src="../app-links.js" defer></script>\n</body>}' "$DEST/$d/index.html"
done
# Every page gets the app's platform functions just before the shared code reads them,
# and the app-only extras (backup, widget numbers, ...) at the end.
find "$DEST" -name '*.html' ! -path "$DEST/library/*" ! -path "$DEST/app/*" | while read -r f; do
  rel=$(dirname "${f#"$DEST"/}" | awk -F/ '$0=="."{print "";next}{s="";for(i=1;i<=NF;i++)s=s"../";print s}')
  REL="$rel" perl -0pi -e '
    s{(<script src="$ENV{REL}common/lw\.js"></script>)}{<script src="$ENV{REL}app/platform.js"></script>\n$1};
    s{</body>}{<script src="$ENV{REL}app/extras.js" defer></script>\n</body>};
  ' "$f"
done
# A page that loads the shared code must load platform.js first.
missing=$(grep -L 'app/platform.js' $(grep -rl 'common/lw\.js' "$DEST" --include='*.html' | grep -v "$DEST/library/") || true)
[ -z "$missing" ] || { echo "platform.js missing from: $missing" >&2; exit 1; }
echo "Copied site from $SRC"

python3 "$HERE/build-library.py"
