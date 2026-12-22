#!/usr/bin/env bash
# Status line: shows directory, git branch, model name, and context usage
input=$(cat)

model=$(echo "$input" | jq -r '.model.display_name')
used=$(echo "$input" | jq -r '.context_window.used_percentage // empty')
cwd=$(echo "$input" | jq -r '.workspace.current_dir')

# Shorten directory to last 2 path components
dir_display=$(echo "$cwd" | awk -F'/' '{if(NF>=3) print $(NF-1)"/"$(NF); else print $0}')

# Get git branch (skip optional locks)
branch=$(git -C "$cwd" branch --show-current 2>/dev/null)

# Build directory + branch segment
if [ -n "$branch" ]; then
  dir_part="$dir_display [$branch]"
else
  dir_part="$dir_display"
fi

# Build model + context segment
ctx_part=""
if [ -n "$used" ]; then
  ctx_part=" $(printf '%.0f%%' "$used")"
fi

echo "$dir_part  |  $model$ctx_part"