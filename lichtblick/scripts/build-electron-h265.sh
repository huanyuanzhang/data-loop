#!/usr/bin/env bash

set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source_dir="${LICHTBLICK_ELECTRON_SOURCE_DIR:-${repo_root}/.cache/electron-h265/src}"
dist_dir="${LICHTBLICK_ELECTRON_DIST:-${repo_root}/electron-dist}"
build_name="${LICHTBLICK_ELECTRON_BUILD_NAME:-Release}"
electron_version="${LICHTBLICK_ELECTRON_VERSION:-43.2.0}"
build_dir="${source_dir}/out/${build_name}"
target_cpu="${LICHTBLICK_ELECTRON_TARGET_CPU:-x64}"

for command_name in gn unzip strings grep find sha256sum; do
  command -v "${command_name}" >/dev/null 2>&1 || {
    echo "missing required command: ${command_name}" >&2
    exit 1
  }
done

[[ -f "${source_dir}/electron/DEPS" ]] || {
  echo "Electron source checkout is missing: ${source_dir}" >&2
  exit 1
}

gn_args=(
  'import("//electron/build/args/release.gn")'
  'proprietary_codecs=true'
  'ffmpeg_branding="Chrome"'
  # Electron's generic release args must not decide whether Linux gets the
  # optional HEVC parser/platform decoder. Keep these explicit so a Chromium
  # source update cannot silently produce an H.265-capable API backed only by
  # software or by no platform decoder at all.
  'enable_hevc_parser_and_hw_decoder=true'
  'enable_platform_hevc=true'
  'use_vaapi=true'
  # ANGLE GL backend lets ANGLE use the system GL instead of Vulkan. On
  # systems where the Vulkan driver is unavailable or misconfigured (e.g.
  # NVIDIA ICD points to libGLX_nvidia.so.0), the GL backend provides the
  # rendering path needed for VA-API decoded frames to reach the display.
  'angle_enable_gl=true'
  # The Electron PGO profile is normally downloaded by the Node/Yarn hook.
  # Keep this reproducible custom build independent of that optional profile.
  'chrome_pgo_phase=0'
  'v8_builtins_profiling_log_file=""'
  "override_electron_version=\"${electron_version}\""
)

if [[ -n "${LICHTBLICK_ELECTRON_TARGET_CPU:-}" ]]; then
  gn_args+=("target_cpu=\"${target_cpu}\"")
fi

if [[ -n "${LICHTBLICK_ELECTRON_EXTRA_GN_ARGS:-}" ]]; then
  # Extra args are intentionally supplied by the build environment so the
  # same script can be used for Linux x64/arm64 and future target builds.
  read -r -a extra_gn_args <<<"${LICHTBLICK_ELECTRON_EXTRA_GN_ARGS}"
  gn_args+=("${extra_gn_args[@]}")
fi

mkdir -p "${dist_dir}"
cd "${source_dir}"

# depot_tools may expose a Python ninja wrapper that requires a newer Python
# than the build host provides. Chromium's checkout includes a native Ninja
# binary; prefer it whenever it is available.
ninja_command="ninja"
if [[ -x "${source_dir}/third_party/ninja/ninja" ]]; then
  ninja_command="${source_dir}/third_party/ninja/ninja"
elif ! command -v "${ninja_command}" >/dev/null 2>&1; then
  echo "missing required command: ninja" >&2
  exit 1
fi

# Electron's X11 GPU initialization can query Ozone runtime properties before
# Chromium's asynchronous GBM probe completes. Apply the small source patch
# that makes this probe synchronous when native pixmaps are requested. Keep
# the patch in the repository so a rebuild on the dedicated machine remains
# reproducible; an already-applied patch is accepted.
patch_dir="${repo_root}/electron-private/patches"
if [[ -d "${patch_dir}" ]]; then
  required_patches=(
    "0001-synchronous-x11-gbm-init.patch"
    "0004-fallback-x11-gbm-to-render-node.patch"
    "0007-fallback-to-libyuv-for-vaapi-output.patch"
    "0008-use-mappable-gbm-output-for-libyuv.patch"
    "0011-map-vaapi-libyuv-input.patch"
    "0012-create-vaapi-image-mapping-wrapper.patch"
  )
  for patch_name in "${required_patches[@]}"; do
    [[ -f "${patch_dir}/${patch_name}" ]] || {
      echo "missing required Chromium H.265 patch: ${patch_name}" >&2
      exit 1
    }
  done

  while IFS= read -r patch_file; do
    if git apply --check "${patch_file}"; then
      git apply "${patch_file}"
    elif git apply --reverse --check "${patch_file}"; then
      :
    else
      echo "Electron source does not accept patch: ${patch_file}" >&2
      exit 1
    fi
  done < <(find "${patch_dir}" -maxdepth 1 -type f -name '*.patch' -print | sort)
fi

gn gen "${build_dir}" --args="${gn_args[*]}"
"${ninja_command}" -C "${build_dir}" electron:electron_dist_zip

artifacts=()
if [[ -f "${build_dir}/dist.zip" ]]; then
  artifacts=("${build_dir}/dist.zip")
else
  shopt -s nullglob
  artifacts=("${build_dir}"/electron-v*.zip)
  shopt -u nullglob
fi
if (( ${#artifacts[@]} == 0 )); then
  echo "Electron distribution zip was not produced in ${build_dir}" >&2
  exit 1
fi

copied_artifact_name=""
for artifact in "${artifacts[@]}"; do
  artifact_name="$(basename "${artifact}")"
  if [[ "${artifact_name}" == "dist.zip" ]]; then
    artifact_name="electron-v${electron_version}-linux-${target_cpu}.zip"
  fi

  # A successful electron:electron_dist_zip target alone does not prove that
  # Chromium compiled the Linux HEVC VA-API delegate. Reject a mismatched or
  # accidentally reused standard Electron archive before it reaches packaging.
  delegate_object=""
  while IFS= read -r candidate; do
    if [[ -n "${candidate}" ]]; then
      delegate_object="${candidate}"
      break
    fi
  done < <(find "${build_dir}/obj" -type f -name "h265_vaapi_video_decoder_delegate.o" -print)
  delegate_marker_count=0
  if [[ -n "${delegate_object}" ]]; then
    delegate_marker_count=$(strings "${delegate_object}" | grep -F "H265VaapiVideoDecoderDelegate" | wc -l)
  fi
  vaapi_symbol_count=$(unzip -p "${artifact}" electron | strings | grep -F "VaapiVideoDecoder" | wc -l)
  hevc_binary_marker_count=$(unzip -p "${artifact}" electron | strings | grep -E -i "hevc|h265" | wc -l)
  if (( delegate_marker_count == 0 || vaapi_symbol_count == 0 || hevc_binary_marker_count == 0 )); then
    echo "Electron artifact/build output does not contain the Chromium HEVC VA-API decoder: ${artifact}" >&2
    exit 1
  fi

  cp -f "${artifact}" "${dist_dir}/${artifact_name}"
  copied_artifact_name="${artifact_name}"
done

artifact_hash_line="$(sha256sum "${dist_dir}/${copied_artifact_name}")"
artifact_sha256="${artifact_hash_line%% *}"

{
  echo "electron_version=${electron_version}"
  echo "platform=linux"
  echo "arch=${target_cpu}"
  echo "source_commit=$(git -C "${source_dir}/electron" rev-parse HEAD 2>/dev/null || echo unknown)"
  echo "chromium_commit=$(git -C "${source_dir}" rev-parse HEAD 2>/dev/null || echo unknown)"
  echo "gn_args=${gn_args[*]}"
  chromium_patches=""
  while IFS= read -r patch_file; do
    patch_name="$(basename "${patch_file}")"
    chromium_patches+="${chromium_patches:+,}${patch_name}"
  done < <(find "${patch_dir}" -maxdepth 1 -type f -name '*.patch' -print | sort)
  echo "chromium_patches=${chromium_patches}"
  echo "hevc_vaapi_delegate_compiled=true"
  echo "sha256=${artifact_sha256}"
  echo "built_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
} >"${dist_dir}/manifest.txt"

(cd "${dist_dir}" && sha256sum electron-v*.zip >SHA256SUMS)

echo "Electron artifacts written to ${dist_dir}"
cat "${dist_dir}/manifest.txt"
