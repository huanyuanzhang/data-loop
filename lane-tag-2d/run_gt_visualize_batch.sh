#!/usr/bin/env bash
# Batch: for every dataset in a list file, generate per-frame GT_HDMAP_V3 labels
# via generate_map_gt.py, then render the visualization video via
# batch_visualize_gt.py (which calls visualize_gt_hdmap_v3.py + ffmpeg).
#
# Usage:
#   ./run_gt_visualize_batch.sh [--force] <list.txt> [success_log] [fail_log]
#
# Options:
#   --force      re-generate everything, ignoring success log and existing outputs
#                (default: skip datasets already finished; a dataset is finished
#                when it is in the success log, or both GT_HDMAP_V3/manifest.json
#                and the <dataset>.mp4 video already exist)
#
# Env overrides:
#   FORCE        set to 1, same effect as --force
#   PARALLEL     number of datasets processed in parallel (default: 4)
#   PYTHON_BIN   python executable (default: python3 from PATH)
#   CLIPS_SUBDIR clips directory name inside each dataset (default: clips_200x100)
#   WORKERS      per-dataset parallel workers for frame rendering (default: 4)
#   FPS          output video frame rate (default: 10)
#   CRF          H.264 CRF quality, lower is better/larger (default: 25)
#   KEEP_PNGS    set to 1 to keep intermediate per-frame PNGs (default: delete)

set -uo pipefail

FORCE="${FORCE:-0}"
if [[ "${1:-}" == "--force" ]]; then
  FORCE=1
  shift
fi

LIST_FILE="${1:?usage: $0 [--force] <list.txt> [success_log] [fail_log]}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SUCCESS_LOG="${2:-$LIST_FILE.gt_visualize_success.txt}"
FAIL_LOG="${3:-$LIST_FILE.gt_visualize_failed.txt}"

PARALLEL="${PARALLEL:-4}"
PYTHON_BIN="${PYTHON_BIN:-python3}"
CLIPS_SUBDIR="${CLIPS_SUBDIR:-clips_200x100}"
WORKERS="${WORKERS:-4}"
FPS="${FPS:-10}"
CRF="${CRF:-25}"
KEEP_PNGS="${KEEP_PNGS:-0}"
GEN_GT_PY="$SCRIPT_DIR/generate_map_gt.py"
BATCH_VIS_PY="$SCRIPT_DIR/batch_visualize_gt.py"

[[ -f "$LIST_FILE" ]] || { echo "list file not found: $LIST_FILE" >&2; exit 1; }
touch "$SUCCESS_LOG" "$FAIL_LOG"

STATUS_DIR="$(mktemp -d)"
trap 'rm -rf "$STATUS_DIR"' EXIT

already_succeeded() {
  grep -Fqx "$1" "$SUCCESS_LOG"
}

keep_pngs_args=()
if [[ "$KEEP_PNGS" == "1" ]]; then
  keep_pngs_args+=(--keep-pngs)
fi

process_one() {
  local dataset_dir="$1"
  local id
  id="$(printf '%s' "$dataset_dir" | sha1sum | cut -c1-16)"
  local log="$STATUS_DIR/$id.log"
  local clips_dir="$dataset_dir/$CLIPS_SUBDIR"
  local merged_json="$clips_dir/merged_lanes.json"
  local gt_manifest="$dataset_dir/GT_HDMAP_V3/manifest.json"
  local video="$dataset_dir/$(basename "$dataset_dir").mp4"

  if [[ ! -f "$merged_json" ]]; then
    printf '%s\tmissing %s\n' "$dataset_dir" "$merged_json" >> "$FAIL_LOG"
    echo "fail_no_merged" > "$STATUS_DIR/$id.status"
    printf '[fail] %s (no merged_lanes.json)\n' "$dataset_dir" >&2
    return
  fi

  if [[ "$FORCE" != "1" ]]; then
    if already_succeeded "$dataset_dir"; then
      echo "skip_log" > "$STATUS_DIR/$id.status"
      printf '[skip] %s (in success log)\n' "$dataset_dir"
      return
    fi
    if [[ -f "$gt_manifest" && -f "$video" ]]; then
      printf '%s\n' "$dataset_dir" >> "$SUCCESS_LOG"
      echo "skip_done" > "$STATUS_DIR/$id.status"
      printf '[skip] %s (outputs exist)\n' "$dataset_dir"
      return
    fi
  fi

  # Resume per step: regenerate GT only when missing (or --force).
  if [[ "$FORCE" == "1" || ! -f "$gt_manifest" ]]; then
    printf '[gt] %s\n' "$dataset_dir"
    if ! "$PYTHON_BIN" "$GEN_GT_PY" \
        --clips-dir "$clips_dir" \
        --merged-json "$merged_json" \
        --overwrite >> "$log" 2>&1; then
      {
        printf '%s\tgenerate_map_gt failed\n' "$dataset_dir"
        tail -n 20 "$log"
      } >> "$FAIL_LOG"
      echo "fail_gt" > "$STATUS_DIR/$id.status"
      printf '[fail] %s (generate_map_gt)\n' "$dataset_dir" >&2
      return
    fi
  else
    printf '[gt] %s (exists, skip)\n' "$dataset_dir"
  fi

  # Resume per step: render video only when missing (or --force).
  if [[ "$FORCE" == "1" || ! -f "$video" ]]; then
    printf '[vis] %s\n' "$dataset_dir"
    if ! PYTHON_BIN="$PYTHON_BIN" "$PYTHON_BIN" "$BATCH_VIS_PY" \
        --dataset-root "$dataset_dir" \
        --workers "$WORKERS" \
        --fps "$FPS" \
        --crf "$CRF" \
        "${keep_pngs_args[@]}" >> "$log" 2>&1; then
      {
        printf '%s\tbatch_visualize_gt failed\n' "$dataset_dir"
        tail -n 20 "$log"
      } >> "$FAIL_LOG"
      echo "fail_vis" > "$STATUS_DIR/$id.status"
      printf '[fail] %s (batch_visualize_gt)\n' "$dataset_dir" >&2
      return
    fi
  else
    printf '[vis] %s (exists, skip)\n' "$dataset_dir"
  fi

  printf '%s\n' "$dataset_dir" >> "$SUCCESS_LOG"
  echo "success" > "$STATUS_DIR/$id.status"
  printf '[ok] %s\n' "$dataset_dir"
}

total=0
# Read the list on a dedicated fd (3) so background jobs (e.g. ffmpeg, which
# consumes stdin) cannot eat the list while it is being iterated.
while IFS= read -r dataset_dir <&3 || [[ -n "$dataset_dir" ]]; do
  dataset_dir="${dataset_dir%$'\r'}"
  [[ -z "$dataset_dir" ]] && continue
  total=$((total + 1))
  process_one "$dataset_dir" < /dev/null &
  while (( $(jobs -rp | wc -l) >= PARALLEL )); do
    wait -n
  done
done 3< "$LIST_FILE"
wait

count_status() {
  find "$STATUS_DIR" -name '*.status' -exec grep -l "^$1\$" {} + 2>/dev/null | wc -l
}

printf 'done total=%d success=%d skip=%d fail=%d\n' \
  "$total" \
  "$(count_status success)" \
  "$(( $(count_status skip_log) + $(count_status skip_done) ))" \
  "$(( $(count_status fail_no_merged) + $(count_status fail_gt) + $(count_status fail_vis) ))"
