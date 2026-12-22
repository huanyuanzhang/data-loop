#!/usr/bin/env bash

# Validate the long-term documentation contract for one Lichtblick feature.
# Usage: bash scripts/check-feature-docs.sh <feature-slug>
set -euo pipefail

feature="${1:-}"
if [[ -z "$feature" || "$feature" == *"/"* || "$feature" == "." || "$feature" == ".." ]]; then
  echo "Usage: bash scripts/check-feature-docs.sh <feature-slug>" >&2
  exit 2
fi

feature_dir="docs/features/$feature"
readme="$feature_dir/README.md"
design="$feature_dir/design.md"
implementation="$feature_dir/impl.md"

for required_file in "$readme" "$design" "$implementation"; do
  if [[ ! -f "$required_file" ]]; then
    echo "Missing required feature document: $required_file" >&2
    exit 1
  fi
done

if [[ "$(head -n 1 "$readme")" != "---" ]] || ! sed -n '2,80p' "$readme" | rg -q '^---$'; then
  echo "README must begin with YAML frontmatter: $readme" >&2
  exit 1
fi

for field in status owner source_paths last_updated; do
  if ! rg -q "^${field}:" "$readme"; then
    echo "README frontmatter is missing '$field': $readme" >&2
    exit 1
  fi
done

if ! awk '
  /^source_paths:/ { in_source_paths = 1; next }
  in_source_paths && /^  - / { found = 1 }
  in_source_paths && /^[^[:space:]]/ { exit }
  END { exit(found ? 0 : 1) }
' "$readme"; then
  echo "README frontmatter must include at least one source_paths entry: $readme" >&2
  exit 1
fi

if ! rg -q '^last_updated: [0-9]{4}-[0-9]{2}-[0-9]{2}$' "$readme"; then
  echo "README last_updated must use YYYY-MM-DD: $readme" >&2
  exit 1
fi

if ! rg -q "\[design\.md\]" "$readme" || ! rg -q "\[impl\.md\]" "$readme"; then
  echo "README must link to design.md and impl.md: $readme" >&2
  exit 1
fi

if ! rg -q "\[README\.md\]" "$design" || ! rg -q "\[README\.md\]" "$implementation"; then
  echo "design.md and impl.md must link back to README.md: $feature_dir" >&2
  exit 1
fi

if ! rg -F -q "[${feature}](./features/${feature}/)" docs/INDEX.md; then
  echo "Feature is missing from docs/INDEX.md: $feature" >&2
  exit 1
fi

# User-guide contract (see docs/features/user-help-docs-site/README.md):
# every feature must be registered in the coverage matrix as either
#   | <feature> | page | docs/user-guide/<section>/<file>.md |
# or
#   | <feature> | skip | <reason> |
coverage="docs/features/user-help-docs-site/coverage.md"
if [[ ! -f "$coverage" ]]; then
  echo "Missing coverage matrix: $coverage" >&2
  exit 1
fi

coverage_row=$(rg "^\|[[:space:]]*${feature}[[:space:]]*\|" "$coverage" || true)
if [[ -z "$coverage_row" ]]; then
  echo "Feature '${feature}' is not registered in ${coverage} (add a 'page' or 'skip' row)" >&2
  exit 1
fi

if printf '%s' "$coverage_row" | rg -q "\|[[:space:]]*skip[[:space:]]*\|[[:space:]]*[^|[:space:]]"; then
  echo "Feature '${feature}' is a non-user feature (skip); user-guide entry not required"
elif printf '%s' "$coverage_row" | rg -q "\|[[:space:]]*page[[:space:]]*\|"; then
  guide_entry=$(rg -l "^feature_id:[[:space:]]*${feature}[[:space:]]*$" docs/user-guide --glob '*.md' || true)
  if [[ -z "$guide_entry" ]]; then
    echo "No docs/user-guide/ entry with 'feature_id: ${feature}' found" >&2
    exit 1
  fi
  if ! rg -q "user-guide" "$readme"; then
    echo "Feature README is missing a user-guide backlink: $readme" >&2
    exit 1
  fi
  echo "User-guide entry: $guide_entry"
else
  echo "Coverage row for '${feature}' must use 'page' or 'skip' as the disposition column" >&2
  exit 1
fi

echo "Feature documentation is complete: $feature"
