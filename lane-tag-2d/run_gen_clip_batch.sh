#!/usr/bin/env bash

set -uo pipefail

ROOT_DIR="${1:-/mnt/seaweedfs/wangjingbo/offline_map}"
SUCCESS_LOG="${2:-$ROOT_DIR/success.txt}"
FAIL_LOG="${3:-$ROOT_DIR/gen_clip_failed.txt}"
WORKERS="${WORKERS:-8}"
DATASET_FILTER="${DATASET_FILTER:-}"
MAX_DATASETS="${MAX_DATASETS:-0}"
PYTHON_BIN="${PYTHON_BIN:-/home/wangjingbo/.local/share/mamba/envs/torch/bin/python}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
GEN_CLIP_PY="$SCRIPT_DIR/gen_clip.py"

mkdir -p "$(dirname "$SUCCESS_LOG")"
touch "$SUCCESS_LOG" "$FAIL_LOG"

is_valid_dataset() {
  local dataset_dir="$1"
  [[ -d "$dataset_dir/frames" && -f "$dataset_dir/meta.json" ]]
}

already_succeeded() {
  local dataset_dir="$1"
  grep -Fqx "$dataset_dir" "$SUCCESS_LOG"
}

dataset_count=0
success_count=0
skip_count=0
fail_count=0

while IFS= read -r -d '' dataset_dir; do
  if ! is_valid_dataset "$dataset_dir"; then
    continue
  fi

  dataset_name="$(basename "$dataset_dir")"
  if [[ -n "$DATASET_FILTER" && "$dataset_name" != *"$DATASET_FILTER"* ]]; then
    continue
  fi

  dataset_count=$((dataset_count + 1))

  if [[ "$MAX_DATASETS" -gt 0 && "$dataset_count" -gt "$MAX_DATASETS" ]]; then
    break
  fi

  if already_succeeded "$dataset_dir"; then
    skip_count=$((skip_count + 1))
    printf '[%d] skip %s\n' "$dataset_count" "$dataset_dir"
    continue
  fi

  outdir="$dataset_dir/clips_200x100"
  printf '[%d] start %s -> %s\n' "$dataset_count" "$dataset_dir" "$outdir"

  if "$PYTHON_BIN" "$GEN_CLIP_PY" --root "$dataset_dir" --outdir "$outdir" --workers "$WORKERS"; then
    printf '%s\n' "$dataset_dir" >> "$SUCCESS_LOG"
    success_count=$((success_count + 1))
    printf '[%d] success %s\n' "$dataset_count" "$dataset_dir"
  else
    printf '%s\n' "$dataset_dir" >> "$FAIL_LOG"
    fail_count=$((fail_count + 1))
    printf '[%d] fail %s\n' "$dataset_count" "$dataset_dir" >&2
  fi
done < <(find "$ROOT_DIR" -mindepth 1 -maxdepth 1 -type d -print0 | sort -z)

printf 'done total=%d success=%d skip=%d fail=%d\n' "$dataset_count" "$success_count" "$skip_count" "$fail_count"