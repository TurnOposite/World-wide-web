#!/usr/bin/env bash
#
# Radio Tower — full self-test.
#
# This is the script the build agent runs to answer "is the platform still
# working?". It goes further than `npm test`: it boots a real server against a
# generated music library, exercises the HTTP surface with curl, and — if a
# browser is available — drives the website, against that server too.
#
#   bash scripts/build-test.sh              # everything
#   bash scripts/build-test.sh --no-browser # skip the browser checks
#   bash scripts/build-test.sh --keep       # leave the server running
#
# Exit code 0 = the tower is sound. Non-zero = something is broken; the output
# says what.

set -uo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
ROOT="$PWD"

PORT="${TEST_PORT:-8199}"
FIXTURE_DIR="$(mktemp -d)"
KEEP=0
DO_BROWSER=1
SERVER_PID=""
FAILURES=0
STAGE=0

for arg in "$@"; do
  case "$arg" in
    --no-browser) DO_BROWSER=0 ;;
    --keep) KEEP=1 ;;
  esac
done

# ---------------------------------------------------------------- reporting --
green() { printf '\033[0;32m%s\033[0m' "$1"; }
red()   { printf '\033[0;31m%s\033[0m' "$1"; }
dim()   { printf '\033[2m%s\033[0m' "$1"; }

stage() { STAGE=$((STAGE+1)); printf '\n\033[1;33m[%d] %s\033[0m\n' "$STAGE" "$1"; }
ok()    { printf '  %s %s\n' "$(green '✓')" "$1"; }
bad()   { printf '  %s %s\n' "$(red '✗')" "$1"; FAILURES=$((FAILURES+1)); }
info()  { printf '  %s\n' "$(dim "$1")"; }

cleanup() {
  if [[ -n "$SERVER_PID" && $KEEP -eq 0 ]]; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  [[ $KEEP -eq 0 ]] && rm -rf "$FIXTURE_DIR"
}
trap cleanup EXIT

printf '\n\033[1m  Radio Tower — self test\033[0m\n'
info "$(date -u '+%Y-%m-%dT%H:%M:%SZ')  ·  $ROOT"

# ------------------------------------------------------- 1. static analysis --
stage "Toolchain and syntax"

if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
  if [[ "$NODE_MAJOR" -ge 22 ]]; then ok "node $(node -v)"; else bad "node $(node -v) — need >= 22 (Node 20 reached end of life 2026-04-30)"; fi
else
  bad "node is not installed"; exit 1
fi

SYNTAX_FAIL=0
while IFS= read -r f; do
  node --check "$f" 2>/dev/null || { bad "syntax error in $f"; SYNTAX_FAIL=1; }
done < <(find server public scripts tests -name '*.js' -o -name '*.mjs' 2>/dev/null | grep -v node_modules)
[[ $SYNTAX_FAIL -eq 0 ]] && ok "all JavaScript parses"

# Shell that runs unattended on the tower (deploy/cloud: first boot, install,
# the nightly update) and this script itself: a bad edit that does not even
# parse should never reach the server silently. Until 2026-11-10 this line
# read the Pi's installers; they are in archive/pi-kit/ now, kept, not run.
SHELL_SYNTAX_FAIL=0
while IFS= read -r f; do
  bash -n "$f" 2>/dev/null || { bad "syntax error in $f"; SHELL_SYNTAX_FAIL=1; }
done < <(find scripts deploy -name '*.sh' 2>/dev/null)
[[ $SHELL_SYNTAX_FAIL -eq 0 ]] && ok "all shell scripts parse"

if [[ -d node_modules ]]; then
  ok "dependencies installed"
else
  info "installing dependencies…"
  npm install --no-audit --no-fund >/dev/null 2>&1 && ok "dependencies installed" || bad "npm install failed"
fi

# --------------------------------------------------------- 2. unit + api ----
stage "Test suite"
TEST_OUT="$(npm test 2>&1)"
# node:test's default reporter is version- and TTY-dependent: some
# combinations emit TAP ("# pass N" / "# fail N"), current Node (confirmed:
# v24.19.0, non-TTY, piped) emits the "spec" reporter's summary instead,
# whose marker is the Unicode glyph U+2139 ("info source") rather than "#".
# Matching only the TAP form made this stage report "test suite failed" on a
# suite that was actually 129/129, unconditionally, on this Node version -- a
# false negative baked into the check itself, not a real failure. awk instead
# of `grep -P '\K'` here on purpose: this sandbox's grep refuses `-P` outside
# a locale it recognises as UTF-8 even when LC_CTYPE=C.UTF-8 is set, and awk
# needs no Unicode-aware matching at all -- "fail N" / "pass N" at end of
# line is enough regardless of what marker byte(s) precede it.
FAIL_COUNT="$(awk '/ fail [0-9]+$/{n=$NF} END{print n}' <<<"$TEST_OUT")"
if [[ "$FAIL_COUNT" == "0" ]]; then
  PASSED="$(awk '/ pass [0-9]+$/{n=$NF} END{print n}' <<<"$TEST_OUT")"
  ok "${PASSED} tests passed"
  # A skip is not a pass (2026-11-17: 28 skipped unseen on a laptop without ffmpeg). Say how many, and why.
  SKIPPED="$(awk '/ skipped [0-9]+$/{n=$NF} END{print n}' <<<"$TEST_OUT")"
  if [[ -n "$SKIPPED" && "$SKIPPED" != "0" ]]; then
    printf '  %s %s\n' "$(red '!')" "${SKIPPED} tests SKIPPED, not passed:"
    grep -E '# SKIP|ffmpeg not found' <<<"$TEST_OUT" | sort -u | head -5 | sed 's/^/      /'
  fi
else
  bad "test suite failed"
  grep -E 'not ok|AssertionError|fail [0-9]' <<<"$TEST_OUT" | head -20 | sed 's/^/      /'
fi

# ------------------------------------------------------ 3. live server run --
stage "Live server"

if command -v ffmpeg >/dev/null 2>&1; then
  for spec in "01 Carrier Wave:220:9" "02 Night Shift:277:12" "03 Tower Light:330:7" "04 Low Band:165:15"; do
    IFS=':' read -r name freq dur <<<"$spec"
    ffmpeg -hide_banner -loglevel error -y -f lavfi -i "sine=frequency=${freq}:duration=${dur}" \
      -metadata "title=${name#* }" -metadata "artist=Self Test" -metadata "album=Fixtures" \
      -b:a 128k "$FIXTURE_DIR/${name}.mp3" 2>/dev/null
  done
  ok "generated $(ls "$FIXTURE_DIR" | wc -l) fixture tracks"
  # One film for the Archive's Projection (site/data/projection.json's first): three seconds of test card and tone.
  mkdir -p "$FIXTURE_DIR/videos/whos-in-my-food"
  ffmpeg -hide_banner -loglevel error -y -f lavfi -i "testsrc2=size=320x180:rate=25:duration=3" -f lavfi -i "sine=frequency=330:duration=3" \
    -c:v libx264 -preset veryfast -crf 34 -pix_fmt yuv420p -c:a aac -b:a 48k -shortest "$FIXTURE_DIR/videos/whos-in-my-food/e1-the-newcomers.mp4" 2>/dev/null \
    && ok "generated a fixture film" || info "no fixture film (ffmpeg could not make one)"
  # Their tempo, as library/tempo.mjs would write it (BACKLOG W2): two slow, one easy, one fast, for Ondes' repertoire
  # to filter (the smoke's tower stage). Sine tones have no beat; the numbers are given, by the tower's own ids.
  node -e '
const crypto = require("crypto");
const id = (p) => crypto.createHash("sha1").update(p).digest("hex").slice(0, 12);
const bpm = { "01 Carrier Wave.mp3": 80, "02 Night Shift.mp3": 84, "03 Tower Light.mp3": 100, "04 Low Band.mp3": 132 };
const tracks = Object.fromEntries(Object.entries(bpm).map(([p, b]) => [id(p), b]));
require("fs").writeFileSync(process.argv[1], JSON.stringify({ tracks }));
' "$FIXTURE_DIR/.tempo.json"
else
  info "ffmpeg missing — running against an empty library"
fi

json() { curl -fsS "http://127.0.0.1:$PORT$1" 2>/dev/null; }

# field <key> [key...]  — walk a JSON object from stdin. Prints '' for a
# missing or null value so callers can test with [[ -n ... ]]. Node, not
# python3: node is the one thing this project can count on everywhere —
# Windows ships python as `python`, if at all.
field() {
  node -e '
let d;
try { d = JSON.parse(require("fs").readFileSync(0, "utf8")); } catch { process.exit(0); }
for (const k of process.argv.slice(1)) {
  if (d === null || d === undefined || typeof d !== "object") { d = null; break; }
  d = Array.isArray(d) ? d[Number(k)] : d[k];
}
process.stdout.write(d === null || d === undefined ? "" : String(d));
' "$@" 2>/dev/null
}

# calc <awk expression> — arithmetic and comparisons without python. The
# parentheses matter: after a bare `print`, awk reads `>` as a redirection.
calc() { awk "BEGIN { print ($1) }"; }

# The line's notifications (2026-11-16): the site stage plays the push service itself, on this port. The tower is
# told it may call that one address (TELEGRAPH_PUSH_ALLOW — never set on a real tower) and not to wait a minute
# between notifications.
PUSH_STUB_PORT="${TEST_PUSH_PORT:-$((PORT + 1))}"

# STATION_KEY is set here so the browser stage can exercise the queue editor.
# In production leaving it unset is the safe default (the write endpoints
# return 503 and the editor hides itself); the self-test is the one place we
# want the other branch covered. QUEUE_LOCK_SECONDS=20 against 7-15s fixture
# tracks guarantees both states are present at once: the next slot is always
# inside the fence, and later ones are always outside it.
MUSIC_DIR="$FIXTURE_DIR" \
CACHE_FILE="$FIXTURE_DIR/.cache/library.json" \
PORT="$PORT" \
AUTO_RESCAN_MINUTES=0 GEOIP=0 VIDEOS_DIR="$FIXTURE_DIR/videos" \
STATION_NAME="Self Test Tower" \
STATION_KEY="selftest-key" \
TEMPO_FILE="$FIXTURE_DIR/.tempo.json" \
QUEUE_LOCK_SECONDS=20 \
TELEGRAPH_PUSH_ALLOW="http://127.0.0.1:$PUSH_STUB_PORT" TELEGRAPH_NOTIFY_GAP_SECONDS=0 \
STATION_LAT=10.5 STATION_LON=-20.25 STATION_PLACE="Self Test Point" STATION_TZ=Etc/GMT+1 \
  node server/index.js > "$FIXTURE_DIR/server.log" 2>&1 &
SERVER_PID=$!

# The port now opens before the first scan finishes (that's the point of
# roadmap #2 — a large library no longer leaves the site unreachable while it
# scans). So "the port answers" and "the station is ready to test" are no
# longer the same moment: wait past the `scanning` warm-up state too, or the
# checks below race the fixture scan and fail intermittently depending on how
# fast metadata parsing happens to run.
# The budget here was 40 x 0.25s = 10 seconds, which is a performance
# assumption rather than a correctness one — and on 2026-08-19 it stopped
# holding. Importing `express` and `music-metadata` takes 12-13s when the repo
# sits on a mounted (9p) filesystem, versus 0.20s on local disk, so the server
# had not finished `import`ing before the loop gave up. It passed intermittently
# only because a preceding `npm test` left the page cache warm. Same lesson as
# tests/boot.test.js: a readiness wait should wait for readiness, and a Pi Zero
# 2 W reading node_modules off an SD card deserves the same patience.
#
# Cheap on a genuine failure regardless: a server that dies is noticed straight
# away rather than after the full budget.
SERVER_READY=0
for i in $(seq 1 240); do
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    bad "server process exited during startup"
    sed 's/^/      /' "$FIXTURE_DIR/server.log"
    exit 1
  fi
  PROBE="$(curl -fsS "http://127.0.0.1:$PORT/api/health" 2>/dev/null)"
  if [[ -n "$PROBE" ]] && [[ "$(field status <<<"$PROBE")" != "scanning" ]]; then
    SERVER_READY=1
    break
  fi
  sleep 0.5
done
if [[ $SERVER_READY -eq 0 ]]; then
  bad "server never became healthy within 120s"
  sed 's/^/      /' "$FIXTURE_DIR/server.log"
  exit 1
fi
ok "server up on :$PORT (pid $SERVER_PID)"

# --------------------------------------------------------- 4. HTTP surface --
stage "HTTP surface"

HEALTH="$(json /api/health)"
[[ "$(field ok <<<"$HEALTH")" == "true" ]] && ok "/api/health reports ok" || bad "/api/health not ok: $HEALTH"
TRACKS="$(field tracks <<<"$HEALTH")"
info "library: ${TRACKS} tracks, cycle $(field cycleSeconds <<<"$HEALTH")s, rss $(field memoryMb <<<"$HEALTH")MB"

STATION="$(json /api/station)"
TRACK_ID="$(field onAir id <<<"$STATION")"
if [[ -n "$TRACK_ID" ]]; then
  ok "/api/station has something on air ($(field onAir title <<<"$STATION"))"
else
  bad "/api/station reports dead air"
fi

grep -q 'relPath' <<<"$STATION" && bad "filesystem paths leaked in /api/station" || ok "no filesystem paths in the payload"

# Sync check: two reads a second apart must advance, not restart.
O1="$(field onAir offset <<<"$(json /api/station)")"
sleep 1.2
S2="$(json /api/station)"
O2="$(field onAir offset <<<"$S2")"
if [[ -n "$O1" && -n "$O2" ]]; then
  ADVANCED="$(calc "(($O2 - $O1) > 0.8 && ($O2 - $O1) < 2.5) || $O2 < $O1 ? \"yes\" : \"no\"")"
  [[ "$ADVANCED" == "yes" ]] && ok "station clock advances in real time (${O1}s → ${O2}s)" \
                             || bad "station clock is wrong (${O1}s → ${O2}s)"
fi

# Determinism: the same instant must always resolve the same way. The folder
# travels in the environment, not pasted into the code: on Windows, bash
# translates a /tmp/… path for node only in the environment — pasted in, it
# stayed /tmp/…, node could not open it, and this check skipped itself.
DET="$(FIXTURE_DIR="$FIXTURE_DIR" node -e "
const dir=process.env.FIXTURE_DIR;
process.env.MUSIC_DIR=dir;
const {Station}=await import('./server/lib/schedule.js');
const {scanLibrary}=await import('./server/lib/library.js');
const {tracks}=await scanLibrary({musicDir:dir,useCache:false});
if(!tracks.length){console.log('skip');process.exit(0)}
const e=Date.parse('2026-01-01T00:00:00Z');
const a=new Station(tracks,{epoch:e}), b=new Station(tracks.slice(),{epoch:e});
let bad=0;
for(let t=0;t<20000;t+=7){const x=a.at(e+t*1000),y=b.at(e+t*1000);
  if(x.track.id!==y.track.id||Math.abs(x.offset-y.offset)>1e-9)bad++;}
console.log(bad===0?'ok':'diverged '+bad);
" --input-type=module 2>/dev/null)"
case "$DET" in
  ok)   ok "schedule is deterministic across 2857 sample instants" ;;
  skip) info "determinism check skipped (no fixtures)" ;;
  *)    bad "schedule diverged between instances: $DET" ;;
esac

# Range streaming.
if [[ -n "$TRACK_ID" ]]; then
  CODE="$(curl -s -o /dev/null -w '%{http_code}' -H 'Range: bytes=100-199' "http://127.0.0.1:$PORT/api/track/$TRACK_ID/stream")"
  [[ "$CODE" == "206" ]] && ok "range requests return 206" || bad "range request returned $CODE, expected 206"

  LEN="$(curl -s -o /dev/null -w '%{size_download}' -H 'Range: bytes=100-199' "http://127.0.0.1:$PORT/api/track/$TRACK_ID/stream")"
  [[ "$LEN" == "100" ]] && ok "ranged body is exactly the bytes asked for" || bad "ranged body was $LEN bytes, expected 100"

  # The 416 (a range past the end) is tests/api.test.js; every other shape of range, tests/stream.test.js.
fi

# Security.
CODE="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/track/..%2F..%2F..%2Fetc%2Fpasswd/stream")"
[[ "$CODE" =~ ^(400|404)$ ]] && ok "path traversal is refused ($CODE)" || bad "traversal returned $CODE"

CODE="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/")"
[[ "$CODE" == "200" ]] && ok "player page is served" || bad "player page returned $CODE"

# ---------------------------------------------------------- 5. performance --
stage "Performance"
if command -v curl >/dev/null 2>&1; then
  AVG_MS="$(for _ in $(seq 1 20); do
    curl -s -o /dev/null -w '%{time_total}\n' "http://127.0.0.1:$PORT/api/station"
  done | awk '{ s += $1 } END { printf "%.1f", s / NR * 1000 }')"
  UNDER="$(calc "$AVG_MS < 100 ? \"yes\" : \"no\"")"
  [[ "$UNDER" == "yes" ]] && ok "/api/station averages ${AVG_MS}ms over 20 calls" \
                          || bad "/api/station is slow: ${AVG_MS}ms average"
fi
RSS="$(field memoryMb <<<"$(json /api/health)")"
if [[ -n "$RSS" ]]; then
  [[ "$RSS" -lt 250 ]] && ok "resident memory ${RSS}MB (fits a Pi Zero 2 W)" || bad "resident memory ${RSS}MB is high for a Pi"
fi

# ------------------------------------------------- which browser, for 6 and 7 --
# Until 2026-11-25 a stage of its own drove the Pi-era player in public/ here (scripts/browser-smoke.mjs). That
# player is retired (archive/pi-player-2026-11-25/); its checks of the tower itself — a listener in step with the
# tower's own stream, the rollover, a booth move the tower records, « Back to the station clock » — are the site
# smoke's `tower` part now, in the stage below. What stays here is finding a browser for the two stages that drive one.
if [[ $DO_BROWSER -eq 1 ]]; then
  if node -e "import('playwright').then(()=>process.exit(0)).catch(()=>process.exit(1))" 2>/dev/null; then
    # Playwright pins an exact Chromium revision per release and refuses to
    # launch anything else. A machine can easily have a perfectly good
    # Chromium on disk — a different Playwright install's download, a system
    # package — under a version that doesn't match. Rather than re-download,
    # look for one and hand it to the smokes as TOWER_BROWSER_EXECUTABLE.
    # First hit wins; if nothing is found Playwright falls back to its own
    # managed download path, so this is additive, not a requirement.
    if [[ -z "${TOWER_BROWSER_EXECUTABLE:-}" ]]; then
      for candidate in \
        "${CHROME_PATH:-}" \
        "${PLAYWRIGHT_BROWSERS_PATH:-}/chromium"/*/chrome-linux/chrome \
        "${PLAYWRIGHT_BROWSERS_PATH:-}"/chromium-*/chrome-linux/chrome \
        "${PLAYWRIGHT_BROWSERS_PATH:-}"/chromium_headless_shell-*/chrome-linux/headless_shell \
        /opt/pw-browsers/chromium-*/chrome-linux/chrome \
        /opt/pw-browsers/chromium_headless_shell-*/chrome-linux/headless_shell \
        "$HOME"/.cache/ms-playwright/chromium-*/chrome-linux/chrome \
        "$HOME"/.cache/ms-playwright/chromium_headless_shell-*/chrome-linux/headless_shell \
        /usr/bin/chromium-browser /usr/bin/chromium /usr/bin/google-chrome \
        "/c/Program Files/Google/Chrome/Application/chrome.exe" \
        "/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" \
      ; do
        [[ -x "$candidate" ]] && { export TOWER_BROWSER_EXECUTABLE="$candidate"; break; }
      done
    fi
  fi
fi

# ------------------------------------------------------- 6. the static site --
# The cloud half (docs/CLOUD.md): the same station computed in the browser,
# served as static files. Generated inputs must match their sources, then a
# real browser drives the site — and, pointed at the server started above,
# the same front end in tower mode.
stage "Static site"
for chk in "site-sync.mjs --check" "site-texts.mjs --check" "site-collections.mjs --check" "cloud-library.mjs check"; do
  # shellcheck disable=SC2086
  if OUT="$(node scripts/$chk 2>&1)"; then ok "$(tail -1 <<<"$OUT" | sed 's/^ *✓ *//')"; else bad "$(tail -1 <<<"$OUT" | sed 's/^ *✗ *//')"; fi
done
if [[ $DO_BROWSER -eq 1 ]] && node -e "import('playwright').then(()=>process.exit(0)).catch(()=>process.exit(1))" 2>/dev/null; then
  [[ -n "${TOWER_BROWSER_EXECUTABLE:-}" ]] && info "using browser: $TOWER_BROWSER_EXECUTABLE"
  # On GitHub the parts that need no live server run in jobs of their own (ci.yml); here, unset, all of them run.
  [[ -n "${SITE_SMOKE_ONLY:-}" ]] && info "site smoke: only $SITE_SMOKE_ONLY (SITE_SMOKE_ONLY; the other parts run elsewhere)"
  if TOWER_PUSH_STUB="http://127.0.0.1:$PUSH_STUB_PORT" node scripts/site-smoke.mjs "http://127.0.0.1:$PORT" 2>&1 | sed 's/^/  /'; then
    ok "the site plays, syncs, reorders and renders in a real browser"
  else
    bad "site smoke test failed"
  fi
else
  info "site browser checks skipped (--no-browser, or playwright missing)"
fi

# ---------------------------------------------------------- 7. the Atelier ---
# The map as data (docs/ATELIER.md): site/data/layout.json must hold, and the
# world, the versions of the past, the short links and the Atelier itself are
# driven in a real browser — with the server above for an old page in tower mode.
stage "Atelier"
if OUT="$(node scripts/site-layout.mjs check 2>&1)"; then ok "$(tail -1 <<<"$OUT" | sed 's/^ *✓ *//')"; else bad "the map does not hold: $(grep -m1 '✗' <<<"$OUT" | sed 's/^ *✗ *//')"; fi
if [[ $DO_BROWSER -eq 1 ]] && node -e "import('playwright').then(()=>process.exit(0)).catch(()=>process.exit(1))" 2>/dev/null; then
  if node scripts/atelier-smoke.mjs "http://127.0.0.1:$PORT" 2>&1 | sed 's/^/  /'; then
    ok "the map, the past, the short links and the Atelier work in a real browser"
  else
    bad "atelier smoke test failed"
  fi
else
  info "atelier browser checks skipped (--no-browser, or playwright missing)"
fi

# ------------------------------------------------------------------ verdict --
stage "Verdict"
if [[ $FAILURES -eq 0 ]]; then
  printf '  %s the tower is sound\n\n' "$(green '✓')"
  exit 0
else
  printf '  %s %d check(s) failed\n\n' "$(red '✗')" "$FAILURES"
  exit 1
fi
