#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

python_command="${MICROSCOPY_PYTHON:-python3}"
if [[ "$python_command" != /* ]]; then
  python_command="$(command -v "$python_command" || true)"
fi
if [[ -z "$python_command" || ! -x "$python_command" ]]; then
  echo "Set MICROSCOPY_PYTHON to an executable Python with requirements-images.txt and requirements-ui.txt installed." >&2
  exit 2
fi

scratch="$(mktemp -d "${TMPDIR:-/tmp}/microscopy-ui-responsive.XXXXXX")"
inspector_pid=""
cleanup() {
  if [[ -n "$inspector_pid" ]] && kill -0 "$inspector_pid" 2>/dev/null; then
    kill -TERM "$inspector_pid" 2>/dev/null || true
    for _ in $(seq 1 20); do
      kill -0 "$inspector_pid" 2>/dev/null || break
      sleep 0.25
    done
    if kill -0 "$inspector_pid" 2>/dev/null; then
      kill -KILL "$inspector_pid" 2>/dev/null || true
    fi
    wait "$inspector_pid" 2>/dev/null || true
  fi
  rm -rf "$scratch"
}
trap cleanup EXIT

"$python_command" -B - "$scratch/public-synthetic.tiff" <<'PY'
import sys
import numpy as np
import tifffile

y, x = np.mgrid[:128, :128]
image = (1800 + 220 * np.cos(2 * np.pi * x / 16)
         + 110 * np.cos(2 * np.pi * y / 32)).astype(np.uint16)
tifffile.imwrite(sys.argv[1], image, photometric="minisblack", metadata=None)
PY

node dist/tools/researcher_inspector.mjs \
  --source "$scratch/public-synthetic.tiff" \
  --workspace "$scratch/workspace" \
  --python "$python_command" >"$scratch/inspector.log" 2>&1 &
inspector_pid=$!

panel_url=""
for _ in $(seq 1 90); do
  panel_url="$(grep -Eo 'http://[^[:space:]]+' "$scratch/inspector.log" 2>/dev/null | tail -n 1 || true)"
  if [[ -n "$panel_url" ]]; then
    break
  fi
  if ! kill -0 "$inspector_pid" 2>/dev/null; then
    break
  fi
  sleep 1
done

if [[ -z "$panel_url" ]]; then
  echo "The isolated Inspector did not provide a loopback URL; local URL values are suppressed." >&2
  sed -E 's#http://[^[:space:]]+#<loopback-url>#g' "$scratch/inspector.log" | tail -n 40 >&2
  exit 1
fi

MICROSCOPY_PANEL_URL="$panel_url" "$python_command" -B tests/ui-responsive-smoke.py
