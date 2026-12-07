#!/usr/bin/env bash
# Runs the browser tests for wwwroot/js (canvas.js, ingest.js, guestdb.js) in headless Chromium.
# They test the JavaScript only. They cannot test the C# or Blazor side, or Supabase.
#
#   tools/browser-tests/run.sh            run everything
#   tools/browser-tests/run.sh text       run test files whose name contains "text"
#
# Needs Node, Playwright and a Chromium. Point these at yours if they are not in the default places:
#   PW_MODULES=/path/to/node_modules   CHROME_PATH=/path/to/chrome
set -u
here="$(cd "$(dirname "$0")" && pwd)"
www="$here/../../wwwroot"
port=8765

# The test pages need to be served next to wwwroot's css and js, so copy them in for the run.
cp "$here"/pages/*.html "$www"/
trap 'for f in "$here"/pages/*.html; do rm -f "$www/$(basename "$f")"; done; kill $server 2>/dev/null' EXIT
(cd "$www" && python3 -m http.server $port >/dev/null 2>&1) & server=$!
sleep 1

status=0
for t in "$here"/*${1:-}*.test.mjs; do
  echo "== $(basename "$t")"
  node "$t" 2>&1 | grep -E "FAIL|passed" || status=1
done
exit $status
