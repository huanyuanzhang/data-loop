#!/usr/bin/env bash
# Batch: merge clip lanes via merge_clip_2.py, then visualize merged
# lanes/curbs/groups via visualize_lane_overlays.py for every dataset in a list file.
#
# Usage:
#   ./run_merge_visualize_batch.sh [--force] <list.txt> [success_log] [fail_log]
#
# Options:
#   --force      re-run datasets already recorded in the success log (default: skip them)
#
# Env overrides:
#   FORCE        set to 1, same effect as --force
#   PYTHON_BIN   python executable (default: python3 from PATH)
#   VIEW_STEM    full-map view stem for overlays (default: mapillary_bev)
#   CLIPS_SUBDIR clips directory name inside each dataset (default: clips_200x100)

set -uo pipefail

FORCE="${FORCE:-0}"
if [[ "${1:-}" == "--force" ]]; then
  FORCE=1
  shift
fi

LIST_FILE="${1:?usage: $0 [--force] <list.txt> [success_log] [fail_log]}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SUCCESS_LOG="${2:-$LIST_FILE.merge_visualize_success.txt}"
FAIL_LOG="${3:-$LIST_FILE.merge_visualize_failed.txt}"

PYTHON_BIN="${PYTHON_BIN:-python3}"
VIEW_STEM="${VIEW_STEM:-mapillary_bev}"
CLIPS_SUBDIR="${CLIPS_SUBDIR:-clips_200x100}"
MERGE_PY="$SCRIPT_DIR/merge_clip_2.py"
VIS_PY="$SCRIPT_DIR/visualize_lane_overlays.py"

[[ -f "$LIST_FILE" ]] || { echo "list file not found: $LIST_FILE" >&2; exit 1; }
touch "$SUCCESS_LOG" "$FAIL_LOG"

already_succeeded() {
  grep -Fqx "$1" "$SUCCESS_LOG"
}

total=0
success_count=0
skip_count=0
fail_count=0

while IFS= read -r dataset_dir || [[ -n "$dataset_dir" ]]; do
  dataset_dir="${dataset_dir%$'\r'}"
  [[ -z "$dataset_dir" ]] && continue
  total=$((total + 1))

  if [[ "$FORCE" != "1" ]] && already_succeeded "$dataset_dir"; then
    skip_count=$((skip_count + 1))
    printf '[%d] skip %s\n' "$total" "$dataset_dir"
    continue
  fi

  clips_dir="$dataset_dir/$CLIPS_SUBDIR"
  if [[ ! -d "$clips_dir" ]]; then
    printf '%s\tmissing %s\n' "$dataset_dir" "$clips_dir" >> "$FAIL_LOG"
    fail_count=$((fail_count + 1))
    printf '[%d] fail %s (no clips dir)\n' "$total" "$dataset_dir" >&2
    continue
  fi

  merged_json="$clips_dir/merged_lanes.json"
  printf '[%d] merge %s\n' "$total" "$clips_dir"
  if ! "$PYTHON_BIN" "$MERGE_PY" --clips-dir "$clips_dir" --out "$merged_json"; then
    printf '%s\tmerge failed\n' "$dataset_dir" >> "$FAIL_LOG"
    fail_count=$((fail_count + 1))
    printf '[%d] fail %s (merge)\n' "$total" "$dataset_dir" >&2
    continue
  fi

  vis_failed=0
  for target in lanes curbs groups; do
    printf '[%d] visualize %s target=%s\n' "$total" "$clips_dir" "$target"
    if ! "$PYTHON_BIN" "$VIS_PY" merged \
        --clips-dir "$clips_dir" \
        --merged-json "$merged_json" \
        --view-stem "$VIEW_STEM" \
        --target "$target"; then
      vis_failed=1
      break
    fi
  done

  if [[ "$vis_failed" -ne 0 ]]; then
    printf '%s\tvisualize failed\n' "$dataset_dir" >> "$FAIL_LOG"
    fail_count=$((fail_count + 1))
    printf '[%d] fail %s (visualize)\n' "$total" "$dataset_dir" >&2
    continue
  fi

  printf '%s\n' "$dataset_dir" >> "$SUCCESS_LOG"
  success_count=$((success_count + 1))
  printf '[%d] success %s\n' "$total" "$dataset_dir"
done < "$LIST_FILE"

printf 'done total=%d success=%d skip=%d fail=%d\n' "$total" "$success_count" "$skip_count" "$fail_count"
