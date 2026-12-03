#!/usr/bin/env bash
set -euo pipefail
version=$(node -p "require('/build/package.json').version")
test "$(dpkg-deb -f "/output/CatHub-${version}-linux-amd64.deb" Version)" = "$version"
test "$(rpm -qp --qf '%{VERSION}' "/output/CatHub-${version}-linux-x86_64.rpm")" = "$version"
temporary=$(mktemp -d /tmp/cathub-desktop-smoke-XXXXXX)
app_pid=''
cleanup() {
  if [[ -n $app_pid ]]; then kill "$app_pid" 2>/dev/null || true; wait "$app_pid" 2>/dev/null || true; fi
  [[ $temporary == /tmp/cathub-desktop-smoke-* ]] && rm -rf -- "$temporary"
}
trap cleanup EXIT
mkdir -p "$temporary/run"
chmod 700 "$temporary/run"
export CATHUB_DATA_DIR="$temporary/data"
export XDG_DATA_HOME="$temporary/xdg"
export XDG_RUNTIME_DIR="$temporary/run"
export WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1
export WEBKIT_DISABLE_DMABUF_RENDERER=1
export APPIMAGE_EXTRACT_AND_RUN=1
dbus-run-session -- xvfb-run -a "/output/CatHub-${version}-linux-amd64.AppImage" > "$temporary/desktop.log" 2>&1 &
app_pid=$!
for attempt in $(seq 1 120); do
  if curl -fsS http://127.0.0.1:43187/api/health -o "$temporary/health.json" 2>/dev/null; then break; fi
  if ! kill -0 "$app_pid" 2>/dev/null; then cat "$temporary/desktop.log"; exit 1; fi
  sleep 1
done
node -e 'const assert = require("node:assert/strict"); const fs = require("node:fs"); const result = JSON.parse(fs.readFileSync(process.argv[1])); assert.equal(result.version, process.argv[2]); assert.equal(result.ok, true); console.log(`Linux AppImage started successfully: CatHub ${result.version}`)' "$temporary/health.json" "$version"
curl -fsS http://127.0.0.1:43187/api/pages > "$temporary/pages.json"
node -e 'const assert = require("node:assert/strict"); const fs = require("node:fs"); assert.equal(JSON.parse(fs.readFileSync(process.argv[1])).pages.length, 0)' "$temporary/pages.json"
echo 'Linux desktop smoke OK: DEB/RPM versions, real AppImage launch and isolated fresh profile.'
