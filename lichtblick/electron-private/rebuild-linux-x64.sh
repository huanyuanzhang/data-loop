#!/usr/bin/env bash

set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${repo_root}"

# shellcheck disable=SC1091
source "${repo_root}/electron-private/build-config.env"
if [[ -n "${LICHTBLICK_ELECTRON_DEPOT_TOOLS}" ]]; then
  export PATH="${LICHTBLICK_ELECTRON_DEPOT_TOOLS}:${PATH}"
fi
exec "${repo_root}/scripts/build-electron-h265.sh"
