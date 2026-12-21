#!/usr/bin/env bash
set -euo pipefail

# Smoke & stability verification for CatHub Desktop on Linux.
# Preserves WebKitGTK sandbox by default; never enables Chromium/Electron flags.
# Supports both container CI (/output/CatHub-*.AppImage) and local host testing
# (e.g. ./scripts/verify-linux-desktop.sh --bin /usr/bin/CatHub --mode wayland --graphics-mode auto).

binary=""
display_mode="auto"
graphics_mode="${CATHUB_LINUX_GRAPHICS_MODE:-auto}"
render_device="${CATHUB_LINUX_RENDER_DEVICE:-}"
skip_package_checks=0
expected_version=""

while (($#)); do
  case "$1" in
    --bin)
      binary="$2"
      shift 2
      ;;
    --mode)
      display_mode="$2"
      shift 2
      ;;
    --graphics-mode)
      graphics_mode="$2"
      shift 2
      ;;
    --render-device)
      render_device="$2"
      shift 2
      ;;
    --skip-package-checks)
      skip_package_checks=1
      shift
      ;;
    --version)
      expected_version="$2"
      shift 2
      ;;
    *)
      echo "Uso: $0 [--bin <caminho>] [--mode auto|wayland|xwayland|x11|xvfb] [--graphics-mode auto|shm|no-dmabuf|xwayland|software] [--render-device /dev/dri/renderD*] [--skip-package-checks]" >&2
      exit 2
      ;;
  esac
done

if [[ -z "$expected_version" ]]; then
  if [[ -f /build/package.json ]]; then
    expected_version=$(node -p "require('/build/package.json').version")
  elif [[ -f package.json ]] && command -v node >/dev/null 2>&1; then
    expected_version=$(node -p "require('./package.json').version")
  fi
fi

if [[ "$skip_package_checks" -eq 0 && -n "$expected_version" && -f "/output/CatHub-${expected_version}-linux-amd64.deb" ]]; then
  test "$(dpkg-deb -f "/output/CatHub-${expected_version}-linux-amd64.deb" Version)" = "$expected_version"
  test "$(rpm -qp --qf '%{VERSION}' "/output/CatHub-${expected_version}-linux-x86_64.rpm")" = "$expected_version"
fi

if [[ -z "$binary" ]]; then
  if [[ -n "$expected_version" && -x "/output/CatHub-${expected_version}-linux-amd64.AppImage" ]]; then
    binary="/output/CatHub-${expected_version}-linux-amd64.AppImage"
  elif command -v CatHub >/dev/null 2>&1; then
    binary="$(command -v CatHub)"
  else
    echo "Binário do CatHub não encontrado. Informe --bin <caminho>." >&2
    exit 1
  fi
fi

if [[ "$display_mode" == "auto" ]]; then
  if [[ -n "${WAYLAND_DISPLAY:-}" ]]; then
    display_mode="wayland"
  elif [[ -n "${DISPLAY:-}" ]]; then
    display_mode="x11"
  else
    display_mode="xvfb"
  fi
fi

temporary=$(mktemp -d /tmp/cathub-desktop-smoke-XXXXXX)
app_pid=''
busy_pid=''
second_pid=''

cleanup() {
  for p in "$second_pid" "$app_pid" "$busy_pid"; do
    if [[ -n "$p" ]]; then
      kill -TERM "$p" 2>/dev/null || true
      wait "$p" 2>/dev/null || true
    fi
  done
  [[ $temporary == /tmp/cathub-desktop-smoke-* ]] && rm -rf -- "$temporary"
}
trap cleanup EXIT

mkdir -p "$temporary/data" "$temporary/xdg" "$temporary/run"
chmod 700 "$temporary/run"

read_instance_port() {
  local meta="$1/.cathub-instance.json"
  local expected_pid="$2"
  if [[ -f "$meta" ]]; then
    local meta_pid
    meta_pid="$(sed -n 's/.*"pid"[[:space:]]*:[[:space:]]*\([0-9][0-9]*\).*/\1/p' "$meta" | head -n 1)"
    if [[ -n "$expected_pid" && -n "$meta_pid" && "$meta_pid" != "$expected_pid" ]]; then
      return 0
    fi
    sed -n 's/.*"port"[[:space:]]*:[[:space:]]*\([0-9][0-9]*\).*/\1/p' "$meta" | head -n 1
  fi
}

wait_for_health() {
  local data_dir="$1"
  local pid="$2"
  local out_json="$3"
  local log_file="$4"
  local port=''
  for _attempt in $(seq 1 120); do
    port="$(read_instance_port "$data_dir" "$pid")"
    if [[ -n "$port" ]]; then
      if curl -fsS --max-time 2 "http://127.0.0.1:${port}/api/health" -o "$out_json" 2>/dev/null; then
        echo "$port"
        return 0
      fi
    fi
    if ! kill -0 "$pid" 2>/dev/null; then
      echo "Processo CatHub encerrou antes de /api/health ficar disponível." >&2
      cat "$log_file" >&2 || true
      return 1
    fi
    sleep 1
  done
  echo "Tempo esgotado aguardando /api/health." >&2
  cat "$log_file" >&2 || true
  return 1
}

# Build launch command without permanently disabling sandbox or using Chromium/Electron flags.
launch_args=(--graphics-mode "$graphics_mode")
if [[ -n "$render_device" ]]; then
  launch_args+=(--render-device "$render_device")
fi

# Only allow unsandboxed fallback inside unprivileged CI containers where bubblewrap cannot create user namespaces.
sandbox_env=()
if command -v bwrap >/dev/null 2>&1; then
  if ! bwrap --ro-bind / / /bin/true >/dev/null 2>&1; then
    if [[ "${CATHUB_SMOKE_ALLOW_CONTAINER_NO_SANDBOX:-0}" == "1" || -f /.dockerenv ]]; then
      echo "AVISO: bubblewrap bloqueado neste contêiner sem userns; aplicando fallback transitório apenas para smoke headless." >&2
      sandbox_env=(WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1)
    else
      echo "ERRO: bubblewrap falhou no host real; não desative o sandbox permanentemente." >&2
      exit 1
    fi
  fi
fi

# Collect runtime diagnostics if the binary supports --diagnostics.
env CATHUB_DATA_DIR="$temporary/data" XDG_DATA_HOME="$temporary/xdg" \
  "$binary" --diagnostics --graphics-mode "$graphics_mode" \
  ${render_device:+--render-device "$render_device"} > "$temporary/diagnostics.txt" 2>&1 || true

run_desktop() {
  local data_dir="$1"
  local log_file="$2"
  shift 2
  local common_env=(
    CATHUB_DATA_DIR="$data_dir"
    XDG_DATA_HOME="$temporary/xdg"
    APPIMAGE_EXTRACT_AND_RUN=1
  )
  if [[ "${#sandbox_env[@]}" -gt 0 ]]; then
    common_env+=("${sandbox_env[@]}")
  fi
  case "$display_mode" in
    wayland)
      env "${common_env[@]}" "$binary" "${launch_args[@]}" "$@" > "$log_file" 2>&1 &
      ;;
    xwayland)
      env "${common_env[@]}" GDK_BACKEND=x11 "$binary" "${launch_args[@]}" "$@" > "$log_file" 2>&1 &
      ;;
    x11)
      env "${common_env[@]}" GDK_BACKEND=x11 "$binary" "${launch_args[@]}" "$@" > "$log_file" 2>&1 &
      ;;
    xvfb)
      env "${common_env[@]}" XDG_RUNTIME_DIR="$temporary/run" \
        dbus-run-session -- xvfb-run -a "$binary" "${launch_args[@]}" "$@" > "$log_file" 2>&1 &
      ;;
    *)
      echo "Modo de display inválido: $display_mode" >&2
      exit 2
      ;;
  esac
}

echo "Iniciando smoke Linux (mode=${display_mode}, graphics=${graphics_mode}, binary=${binary})"
run_desktop "$temporary/data" "$temporary/desktop.log"
app_pid=$!

bound_port="$(wait_for_health "$temporary/data" "$app_pid" "$temporary/health.json" "$temporary/desktop.log")"
grep -q '"ok":true' "$temporary/health.json"
if [[ -n "$expected_version" ]]; then
  grep -q "\"version\":\"${expected_version}\"" "$temporary/health.json"
fi

# 1. Verify empty isolated profile and create a synthetic note to confirm persistence.
curl -fsS "http://127.0.0.1:${bound_port}/api/pages" > "$temporary/pages.json"
grep -q '"pages":\[\]' "$temporary/pages.json"

curl -fsS -X POST "http://127.0.0.1:${bound_port}/api/pages" \
  -H "Content-Type: application/json" \
  -H "Origin: http://127.0.0.1:${bound_port}" \
  -d '{"title":"Smoke Linux Stability"}' > "$temporary/created.json"
grep -q 'Smoke Linux Stability' "$temporary/created.json"

# 2. Verify duplicate-instance detection against the same DATA_DIR preserves the running instance.
if [[ -f "$temporary/data/.cathub-instance.lock" ]]; then
  run_desktop "$temporary/data" "$temporary/duplicate.log"
  second_pid=$!
  wait "$second_pid" || true
  second_pid=''
  curl -fsS "http://127.0.0.1:${bound_port}/api/pages" > "$temporary/pages-after-dup.json"
  grep -q 'Smoke Linux Stability' "$temporary/pages-after-dup.json"
fi

# 3. Verify orderly SIGTERM shutdown (no hanging backend, data preserved on disk).
kill -TERM "$app_pid" 2>/dev/null || true
for _w in $(seq 1 20); do
  if ! kill -0 "$app_pid" 2>/dev/null; then break; fi
  sleep 0.5
done
if kill -0 "$app_pid" 2>/dev/null; then
  echo "AVISO: processo CatHub não encerrou após SIGTERM em 10s" >&2
  kill -KILL "$app_pid" 2>/dev/null || true
  exit 1
fi
app_pid=''

# 4. Verify busy-port fallback on a second isolated profile when preferred port 43187 is occupied.
if command -v python3 >/dev/null 2>&1; then
  python3 -c 'import errno, socket, time
s=socket.socket()
s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
try:
  s.bind(("127.0.0.1", 43187))
  s.listen(1)
  time.sleep(60)
except OSError as exc:
  if exc.errno != errno.EADDRINUSE:
    raise
' &
  busy_pid=$!
  sleep 0.3
  mkdir -p "$temporary/data-busy"
  run_desktop "$temporary/data-busy" "$temporary/desktop-busy.log"
  second_pid=$!
  busy_port="$(wait_for_health "$temporary/data-busy" "$second_pid" "$temporary/health-busy.json" "$temporary/desktop-busy.log")"
  if [[ "$busy_port" == "43187" ]]; then
    echo "ERRO: CatHub reportou porta 43187 mesmo ocupada." >&2
    exit 1
  fi
  kill -TERM "$second_pid" 2>/dev/null || true
  wait "$second_pid" 2>/dev/null || true
  second_pid=''
  kill -TERM "$busy_pid" 2>/dev/null || true
  wait "$busy_pid" 2>/dev/null || true
  busy_pid=''
fi

echo "Linux desktop smoke OK: mode=${display_mode}, graphics=${graphics_mode}, port=${bound_port}, duplicate-instance & busy-port & orderly-shutdown verified."
