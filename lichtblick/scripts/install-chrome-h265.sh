#!/usr/bin/env bash

# SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
# SPDX-License-Identifier: MPL-2.0

set -Eeuo pipefail

readonly INSTALL_DIR="${XDG_BIN_HOME:-${HOME}/.local/bin}"
readonly INSTALL_PATH="${INSTALL_DIR}/lichtblick-chrome-h265"
readonly LEGACY_RUNTIME_DOWNLOADER_PATH="${INSTALL_DIR}/lichtblick-download-chrome-h265-runtime"
readonly DESKTOP_DIR="${XDG_DATA_HOME:-${HOME}/.local/share}/applications"
readonly DESKTOP_PATH="${DESKTOP_DIR}/lichtblick-chrome-h265.desktop"
readonly LEGACY_WAYLAND_DESKTOP="${DESKTOP_DIR}/google-chrome-wayland-h265.desktop"
readonly CONFIG_DIR="${XDG_CONFIG_HOME:-${HOME}/.config}/lichtblick"
readonly CONFIG_PATH="${CONFIG_DIR}/chrome-h265-url"
readonly LIBVA_ROOT_CONFIG_PATH="${CONFIG_DIR}/chrome-h265-libva-root"
readonly RUNTIME_ROOT_CONFIG_PATH="${CONFIG_DIR}/chrome-h265-runtime-root"
readonly LOG_PATH="${CONFIG_DIR}/chrome-h265.log"
readonly BASE_LD_LIBRARY_PATH="${LD_LIBRARY_PATH:-}"
readonly RUNTIME_INSTALL_DIR="${XDG_DATA_HOME:-${HOME}/.local/share}/lichtblick/chrome-h265-runtime"
readonly DEFAULT_URL="${LICHTBLICK_WEB_URL:-http://172.16.4.10:8081/?ds=foxglove-websocket&ds.url=ws://172.16.4.10:8765}"
readonly DEFAULT_BACKEND="${LICHTBLICK_CHROME_BACKEND:-gl}"
readonly CDP_PORT="${LICHTBLICK_CHROME_CDP_PORT:-9222}"
readonly SKIP_VAAPI_CHECK="${LICHTBLICK_CHROME_SKIP_VAAPI_CHECK:-0}"
readonly MULTI_VAAPI="${LICHTBLICK_CHROME_MULTI_VAAPI:-1}"
readonly MIN_CHROME_VAAPI_VERSION="1.17"
readonly MIN_ARROW_LAKE_MEDIA_DRIVER_VERSION="24.3.4"
readonly DISABLE_GPU_DRIVER_BUG_WORKAROUNDS="${LICHTBLICK_CHROME_DISABLE_GPU_DRIVER_BUG_WORKAROUNDS:-0}"
readonly AUTO_DETECT_WEB_URL="${LICHTBLICK_WEB_AUTO_DETECT:-1}"
readonly AUTO_DETECT_IPS=(172.16.4.10 172.16.1.112)
readonly MODERN_VAAPI_REPOSITORY="${LICHTBLICK_MODERN_VAAPI_REPOSITORY:-https://ppa.launchpadcontent.net/savoury1/multimedia/ubuntu}"
readonly INTEL_GPU_REPOSITORY="${LICHTBLICK_INTEL_GPU_REPOSITORY:-https://repositories.intel.com/gpu/ubuntu}"
readonly UBUNTU_REPOSITORY="${LICHTBLICK_UBUNTU_REPOSITORY:-https://archive.ubuntu.com/ubuntu}"
readonly RUNTIME_LIB_DIR_RELATIVE="lib/x86_64-linux-gnu"
readonly RUNTIME_PACKAGE_ARCHITECTURE="amd64"
readonly RUNTIME_PACKAGES=(
  intel-media-va-driver-non-free
  libigdgmm12
  libva2
  libva-drm2
  libva-x11-2
)
readonly UBUNTU_COMPONENTS=(main universe multiverse)

log() {
  printf '[lichtblick-h265] %s\n' "$*"
}

warn() {
  printf '[lichtblick-h265] warning: %s\n' "$*" >&2
}

die() {
  local message="$*"
  printf '[lichtblick-h265] error: %s\n' "$message" >&2
  mkdir -p "$CONFIG_DIR" 2>/dev/null || true
  printf '%s\n' "$(date '+%Y-%m-%d %H:%M:%S') error: ${message}" >> "$LOG_PATH" 2>/dev/null || true
  exit 1
}

set_env_arg() {
  local key="$1"
  local value="$2"
  local index

  for index in "${!env_args[@]}"; do
    if [[ "${env_args[$index]}" == "${key}="* ]]; then
      env_args[$index]="${key}=${value}"
      return 0
    fi
  done
  env_args+=("${key}=${value}")
}

remove_env_arg() {
  local key="$1"
  local index
  local -a filtered=()

  for index in "${!env_args[@]}"; do
    [[ "${env_args[$index]}" == "${key}="* ]] || filtered+=("${env_args[$index]}")
  done
  env_args=("${filtered[@]}")
}

find_chrome() {
  local candidate
  for candidate in google-chrome google-chrome-stable chromium chromium-browser; do
    if command -v "$candidate" >/dev/null 2>&1; then
      command -v "$candidate"
      return 0
    fi
  done
  return 1
}

detect_mode() {
  local requested="${1:-}"
  local uid session session_uid session_type session_state session_remote
  if [[ -n "$requested" ]]; then
    case "$requested" in
      x11|wayland) printf '%s\n' "$requested"; return 0 ;;
      *) die "unsupported display mode: ${requested} (use x11 or wayland)" ;;
    esac
  fi

  # XDG_SESSION_TYPE is authoritative when present. This matters on a
  # Wayland desktop where XWayland also exports DISPLAY.
  case "${XDG_SESSION_TYPE:-}" in
    wayland)
      printf '%s\n' wayland
      return 0
      ;;
    x11)
      printf '%s\n' x11
      return 0
      ;;
  esac

  if [[ -n "${WAYLAND_DISPLAY:-}" ]]; then
    printf '%s\n' wayland
  elif [[ -n "${DISPLAY:-}" ]]; then
    printf '%s\n' x11
  else
    # A terminal opened through SSH does not inherit the graphical session's
    # DISPLAY/XDG_SESSION_TYPE. Ask logind for the user's active local session
    # so installation and --check do not need a mode override.
    if command -v loginctl >/dev/null 2>&1; then
      uid=$(id -u)
      while read -r session session_uid _; do
        [[ "$session_uid" == "$uid" ]] || continue
        session_type=$(loginctl show-session "$session" -p Type --value 2>/dev/null || true)
        session_state=$(loginctl show-session "$session" -p State --value 2>/dev/null || true)
        session_remote=$(loginctl show-session "$session" -p Remote --value 2>/dev/null || true)
        if [[ "$session_state" == "active" && "$session_remote" == "no" ]]; then
          case "$session_type" in
            x11|wayland)
              printf '%s\n' "$session_type"
              return 0
              ;;
          esac
        fi
      done < <(loginctl list-sessions --no-legend 2>/dev/null || true)
    fi

    die "cannot detect graphical session; use --mode=x11 or --mode=wayland only when no local graphical session is available"
  fi
}

require_display() {
  case "$1" in
    wayland)
      [[ -n "${WAYLAND_DISPLAY:-}" ]] || die "WAYLAND_DISPLAY is not set"
      ;;
    x11)
      [[ -n "${DISPLAY:-}" ]] || die "DISPLAY is not set"
      ;;
  esac
}

find_render_node() {
  local node vendor
  shopt -s nullglob
  for node in /dev/dri/renderD*; do
    vendor=$(cat "/sys/class/drm/$(basename "$node")/device/vendor" 2>/dev/null || true)
    # Do not select an NVIDIA render node for VAAPI on hybrid-GPU systems.
    if [[ "$vendor" == "0x8086" || "$vendor" == "0x1002" ]]; then
      printf '%s\n' "$node"
      return 0
    fi
  done
  return 1
}

find_render_nodes() {
  local node vendor
  shopt -s nullglob
  for node in /dev/dri/renderD*; do
    vendor=$(cat "/sys/class/drm/$(basename "$node")/device/vendor" 2>/dev/null || true)
    # NVIDIA render nodes are not valid VAAPI candidates for this launcher.
    if [[ "$vendor" == "0x8086" || "$vendor" == "0x1002" ]]; then
      printf '%s\n' "$node"
    fi
  done
}

driver_for_node() {
  local node="$1"
  local vendor
  vendor=$(cat "/sys/class/drm/$(basename "$node")/device/vendor" 2>/dev/null || true)
  case "$vendor" in
    0x8086) printf '%s\n' iHD ;;
    0x1002) printf '%s\n' radeonsi ;;
    *) return 1 ;;
  esac
}

require_render_node_access() {
  local node="$1"
  local user_name="${USER:-$(id -un)}"
  if [[ ! -r "$node" || ! -w "$node" ]]; then
    die "${node} is not readable/writable by ${user_name}; add the user to the render group with 'sudo usermod -aG render ${user_name}', then log out and back in"
  fi
}

show_error_dialog() {
  local title="$1"
  local message="$2"

  if command -v zenity >/dev/null 2>&1; then
    zenity --error --title="$title" --text="$message" --width=760 >/dev/null 2>&1 || true
    return
  fi
  if command -v kdialog >/dev/null 2>&1; then
    kdialog --title "$title" --error "$message" >/dev/null 2>&1 || true
    return
  fi
  if command -v notify-send >/dev/null 2>&1; then
    notify-send --urgency=critical --app-name="Lichtblick H.265" "$title" \
      "${message:0:1800}" >/dev/null 2>&1 || true
    return
  fi

  warn "$title: $message"
}

insecure_origin_for_url() {
  local url="$1"
  if [[ "$url" =~ ^(http://[^/?#]+) ]]; then
    printf '%s\n' "${BASH_REMATCH[1]}"
  fi
}

candidate_url_for_ip() {
  local ip="$1"
  printf 'http://%s:8081/?ds=foxglove-websocket&ds.url=ws://%s:8765\n' "$ip" "$ip"
}

probe_tcp_port() {
  local host="$1"
  local port="$2"

  if command -v nc >/dev/null 2>&1; then
    nc -z -w 1 "$host" "$port" >/dev/null 2>&1
    return $?
  fi

  if command -v timeout >/dev/null 2>&1; then
    timeout 2 bash -c ": </dev/tcp/${host}/${port}" >/dev/null 2>&1
    return $?
  fi

  return 2
}

probe_web_endpoint() {
  local host="$1"
  local url="$2"
  local http_code ws_status

  if command -v curl >/dev/null 2>&1; then
    http_code=$(curl --silent --output /dev/null --write-out '%{http_code}' \
      --connect-timeout 1 --max-time 2 "$url" 2>/dev/null || true)
    [[ "$http_code" =~ ^[23][0-9][0-9]$ ]] || return 1
  else
    if probe_tcp_port "$host" 8081; then
      :
    else
      case "$?" in
        1) return 1 ;;
        2)
          warn "curl/nc/timeout unavailable; cannot probe web endpoint ${host}:8081"
          return 2
          ;;
      esac
    fi
  fi

  if probe_tcp_port "$host" 8765; then
    ws_status=0
  else
    ws_status=$?
  fi
  case "$ws_status" in
    0) return 0 ;;
    1) return 1 ;;
    2)
      warn "cannot probe WebSocket port ${host}:8765; using HTTP reachability only"
      return 0
      ;;
  esac
}

is_auto_detect_candidate() {
  local configured_url="$1"
  local ip
  for ip in "${AUTO_DETECT_IPS[@]}"; do
    [[ "$configured_url" == "$(candidate_url_for_ip "$ip")" ]] && return 0
  done
  return 1
}

select_web_url() {
  local fallback="${1:-$DEFAULT_URL}"
  local ip candidate

  case "${AUTO_DETECT_WEB_URL,,}" in
    0|false|no|off) printf '%s\n' "$fallback"; return 0 ;;
  esac

  # An explicitly supplied LICHTBLICK_WEB_URL or a custom saved URL wins over
  # the built-in candidates.
  if [[ -n "${LICHTBLICK_WEB_URL:-}" ]] || ! is_auto_detect_candidate "$fallback"; then
    printf '%s\n' "$fallback"
    return 0
  fi

  for ip in "${AUTO_DETECT_IPS[@]}"; do
    candidate=$(candidate_url_for_ip "$ip")
    if probe_web_endpoint "$ip" "$candidate"; then
      if [[ "$candidate" != "$fallback" ]]; then
        warn "auto-selected Lichtblick Web endpoint: ${candidate}"
      fi
      printf '%s\n' "$candidate"
      return 0
    fi
  done

  warn "neither configured Lichtblick Web endpoint is reachable; using ${fallback}"
  printf '%s\n' "$fallback"
}

script_directory() {
  cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd
}

runtime_architecture() {
  local architecture
  architecture=$(dpkg --print-architecture 2>/dev/null || true)
  if [[ -z "$architecture" ]]; then
    case "$(uname -m)" in
      x86_64) architecture=amd64 ;;
      aarch64) architecture=arm64 ;;
      *) architecture=$(uname -m) ;;
    esac
  fi
  printf '%s\n' "$architecture"
}

runtime_bundle_driver_path() {
  local root="$1"
  local candidate
  for candidate in \
    "$root/lib/x86_64-linux-gnu/dri/iHD_drv_video.so" \
    "$root/lib/dri/iHD_drv_video.so"; do
    if [[ -r "$candidate" ]]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  return 1
}

runtime_manifest_value() {
  local manifest="$1"
  local key="$2"
  awk -F= -v key="$key" '$1 == key { print substr($0, length(key) + 2); exit }' "$manifest"
}

target_requires_modern_media_driver() {
  local node pci_id
  [[ "$(os_value ID 2>/dev/null || true):$(os_value VERSION_ID 2>/dev/null || true)" == "ubuntu:24.04" ]] ||
    return 1
  shopt -s nullglob
  for node in /dev/dri/renderD*; do
    pci_id=$(pci_id_for_node "$node" 2>/dev/null || true)
    [[ "$pci_id" == "8086:7d51" ]] && return 0
  done
  return 1
}

runtime_media_driver_version() {
  local manifest="$1"
  local version
  version=$(runtime_manifest_value "$manifest" media_driver_version)
  if [[ -z "$version" ]]; then
    version=$(runtime_manifest_value "$manifest" package_intel-media-va-driver-non-free_version)
  fi
  if [[ -z "$version" ]]; then
    version=$(runtime_manifest_value "$manifest" package_intel-media-driver-non-free_version)
  fi
  if [[ -z "$version" ]]; then
    version=$(runtime_manifest_value "$manifest" media_driver)
    version="${version##*-}"
  fi
  printf '%s\n' "$version"
}

runtime_bundle_matches_target() {
  local root="$1"
  local os_id os_version architecture manifest manifest_format manifest_version manifest_architecture driver_version

  os_id=$(os_value ID 2>/dev/null || true)
  os_version=$(os_value VERSION_ID 2>/dev/null || true)
  architecture=$(runtime_architecture)
  manifest="$root/manifest.txt"
  if [[ ! -r "$manifest" ]]; then
    warn "private VAAPI runtime has no manifest; refusing automatic distro matching: ${root}"
    return 1
  fi

  manifest_version=$(runtime_manifest_value "$manifest" ubuntu_version)
  manifest_architecture=$(runtime_manifest_value "$manifest" architecture)
  if [[ -z "$manifest_version" || -z "$manifest_architecture" ]]; then
    # Bundles produced by the original source-build helper used the directory
    # name as the only reliable deployment metadata. Keep those bundles usable
    # when the name exactly matches this host, while still rejecting an
    # arbitrary private prefix with incomplete metadata.
    manifest_format=$(runtime_manifest_value "$manifest" runtime_format)
    if [[ ( -z "$manifest_format" || "$manifest_format" == 1 ) &&
      "$(basename -- "$root")" == "ubuntu-${os_version}-${architecture}" ]]; then
      warn "accepting legacy VAAPI runtime with matching bundle path: ${root}"
      return 0
    fi
  fi
  if [[ "$os_id" != ubuntu || "$manifest_version" != "$os_version" ||
    "$manifest_architecture" != "$architecture" ]]; then
    warn "ignoring mismatched private VAAPI runtime: ${root} (bundle=${manifest_version:-unknown}/${manifest_architecture:-unknown}, host=${os_id:-unknown}/${os_version:-unknown}/${architecture})"
    return 1
  fi
  if target_requires_modern_media_driver; then
    driver_version=$(runtime_media_driver_version "$manifest")
    if [[ -z "$driver_version" ]] ||
      ! dpkg --compare-versions "$driver_version" ge "$MIN_ARROW_LAKE_MEDIA_DRIVER_VERSION"; then
      warn "ignoring VAAPI runtime without Arrow Lake support: ${root} (media-driver=${driver_version:-unknown}, required>=${MIN_ARROW_LAKE_MEDIA_DRIVER_VERSION})"
      return 1
    fi
  fi
  return 0
}

find_matching_runtime_bundle() {
  local root="$1"
  local os_version architecture candidate

  os_version=$(os_value VERSION_ID 2>/dev/null || true)
  architecture=$(runtime_architecture)
  if runtime_bundle_driver_path "$root" >/dev/null 2>&1; then
    candidate="$root"
  else
    candidate="$root/ubuntu-${os_version}-${architecture}"
  fi
  if runtime_bundle_driver_path "$candidate" >/dev/null 2>&1 &&
    runtime_bundle_matches_target "$candidate"; then
    printf '%s\n' "$candidate"
    return 0
  fi
  return 1
}

resolve_runtime_bundle() {
  local os_id os_version architecture root candidate
  local -a roots=()

  os_id=$(os_value ID 2>/dev/null || true)
  os_version=$(os_value VERSION_ID 2>/dev/null || true)
  architecture=$(runtime_architecture)
  case "${os_id}:${os_version}:${architecture}" in
    ubuntu:20.04:amd64|ubuntu:22.04:amd64|ubuntu:24.04:amd64) ;;
    *) return 1 ;;
  esac

  if [[ -n "${LICHTBLICK_H265_RUNTIME_DIR:-}" ]]; then
    roots+=("$LICHTBLICK_H265_RUNTIME_DIR")
  elif [[ -r "$RUNTIME_ROOT_CONFIG_PATH" ]]; then
    IFS= read -r root < "$RUNTIME_ROOT_CONFIG_PATH" || true
    [[ -n "$root" ]] && roots+=("$root")
  fi
  roots+=("$RUNTIME_INSTALL_DIR" "$(script_directory)/../runtime")

  for root in "${roots[@]}"; do
    if candidate=$(find_matching_runtime_bundle "$root"); then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  return 1
}

resolve_libva_root() {
  local driver="${1:-}"
  local root="${LICHTBLICK_LIBVA_ROOT:-}"
  local candidate

  [[ -z "$driver" || "$driver" == "iHD" ]] || return 1
  if [[ -z "$root" && -r "$LIBVA_ROOT_CONFIG_PATH" ]]; then
    IFS= read -r root < "$LIBVA_ROOT_CONFIG_PATH" || true
  fi
  if [[ -n "$root" ]]; then
    if [[ -d "$root" ]]; then
      if runtime_bundle_driver_path "$root" >/dev/null 2>&1; then
        if runtime_bundle_matches_target "$root"; then
          printf '%s\n' "$root"
          return 0
        fi
        warn "configured private VAAPI runtime does not match the current Ubuntu release; trying the matching bundle"
        root=''
      elif candidate=$(find_matching_runtime_bundle "$root"); then
        printf '%s\n' "$candidate"
        return 0
      else
        # Keep supporting an explicitly supplied custom prefix that predates
        # manifest.txt. Standard downloaded/build bundles always contain a
        # manifest and are validated above.
        if [[ ! -r "$root/manifest.txt" ]]; then
          printf '%s\n' "$root"
          return 0
        fi
        warn "saved private VAAPI runtime does not match the current Ubuntu release; trying the matching bundle"
        root=''
      fi
    fi
    if [[ -n "${LICHTBLICK_LIBVA_ROOT:-}" && -n "$root" ]]; then
      warn "configured private VAAPI prefix does not exist: ${root}"
      return 1
    fi
    warn "saved private VAAPI prefix does not exist; trying the matching bundled runtime"
  fi

  resolve_runtime_bundle
}

libva_lib_dir() {
  local root="$1"
  local candidate
  for candidate in \
    "$root/lib/x86_64-linux-gnu" \
    "$root/lib"; do
    if [[ -d "$candidate" ]]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  return 1
}

libva_driver_dir() {
  local root="$1"
  local candidate
  for candidate in \
    "$root/lib/x86_64-linux-gnu/dri" \
    "$root/lib/dri"; do
    if [[ -d "$candidate" ]]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  return 1
}

pci_id_for_node() {
  local node="$1"
  local vendor device
  vendor=$(cat "/sys/class/drm/$(basename "$node")/device/vendor" 2>/dev/null || true)
  device=$(cat "/sys/class/drm/$(basename "$node")/device/device" 2>/dev/null || true)
  [[ -n "$vendor" && -n "$device" ]] || return 1
  printf '%s:%s\n' "${vendor#0x}" "${device#0x}"
}

os_value() {
  local key="$1"
  [[ -r /etc/os-release ]] || return 1
  sed -n "s/^${key}=//p" /etc/os-release | head -n 1 | tr -d '"'
}

package_version() {
  local package="$1"
  if command -v dpkg-query >/dev/null 2>&1; then
    dpkg-query -W -f='${Version}' "$package" 2>/dev/null || true
  elif command -v rpm >/dev/null 2>&1; then
    rpm -q --qf='%{VERSION}-%{RELEASE}' "$package" 2>/dev/null || true
  fi
}

kernel_version() {
  uname -r | sed 's/-.*//' | head -n 1
}

kernel_meets_version() {
  local required="$1"
  local current current_major current_minor required_major required_minor
  current=$(kernel_version)
  if command -v dpkg >/dev/null 2>&1; then
    dpkg --compare-versions "$current" ge "$required"
    return $?
  fi
  current_major="${current%%.*}"
  current_minor="${current#*.}"
  current_minor="${current_minor%%.*}"
  required_major="${required%%.*}"
  required_minor="${required#*.}"
  if ((current_major > required_major)); then
    return 0
  fi
  ((current_major == required_major && current_minor >= required_minor))
}

media_driver_version() {
  local version
  version=$(package_version intel-media-va-driver)
  if [[ -z "$version" ]]; then
    version=$(package_version intel-media-va-driver-non-free)
  fi
  printf '%s\n' "$version"
}

print_new_intel_gpu_hint() {
  local node="$1"
  local pci_id current_kernel driver_version
  pci_id=$(pci_id_for_node "$node" 2>/dev/null || true)
  [[ "$pci_id" == "8086:7d51" ]] || return 0

  current_kernel=$(kernel_version)
  driver_version=$(media_driver_version)
  warn "detected Intel Arrow Lake GPU (${pci_id}); Ubuntu 24.04 needs Linux kernel >= 6.9 for stable support"
  if ! kernel_meets_version 6.9; then
    warn "current kernel=${current_kernel}; install the HWE kernel and reboot: sudo apt install linux-generic-hwe-24.04"
  fi
  if [[ -z "$driver_version" ]]; then
    warn "Intel media-driver is not installed; install it with: sudo apt install intel-media-va-driver-non-free"
  elif command -v dpkg >/dev/null 2>&1 &&
    ! dpkg --compare-versions "$driver_version" ge "$MIN_ARROW_LAKE_MEDIA_DRIVER_VERSION"; then
    warn "current Intel media-driver=${driver_version}; Arrow Lake needs a newer driver (>= ${MIN_ARROW_LAKE_MEDIA_DRIVER_VERSION})"
    warn "update intel-media-va-driver-non-free or deploy a matching newer private runtime, then reboot"
  fi
}

log_graphics_platform() {
  local node="$1"
  local pci_id os_id os_version driver_version
  pci_id=$(pci_id_for_node "$node" 2>/dev/null || true)
  os_id=$(os_value ID 2>/dev/null || true)
  os_version=$(os_value VERSION_ID 2>/dev/null || true)
  log "OS=${os_id:-unknown} ${os_version:-unknown} GPU=${pci_id:-unknown}"

  if [[ "$pci_id" == 8086:* ]]; then
    driver_version=$(package_version intel-media-va-driver)
    if [[ -n "$driver_version" ]]; then
      log "Intel VAAPI driver=${driver_version}"
    else
      driver_version=$(package_version intel-media-va-driver-non-free)
      [[ -n "$driver_version" ]] && log "Intel VAAPI driver(non-free)=${driver_version}"
    fi
  fi
}

print_vaapi_diagnostics() {
  local output="$1"
  local line
  while IFS= read -r line; do
    [[ -n "$line" ]] && warn "VAAPI: $line"
  done < <(
    printf '%s\n' "$output" |
      grep -Ei 'libva|vaapi|profile|init failed|operation failed|device creation|input/output error|error' |
      tail -n 20 || true
  )
}

vaapi_api_version() {
  local output="$1"
  printf '%s\n' "$output" |
    sed -nE 's/.*VA-API version[^0-9]*([0-9]+\.[0-9]+).*/\1/p' |
    head -n 1
}

vaapi_initialization_failed() {
  local output="$1"
  grep -Eiq \
    'vaInitialize failed|va_openDriver\(\)[[:space:]]*returns[[:space:]]*[1-9]|failed to initialize VA-API|failed to initialize.*VAAPI' \
    <<< "$output"
}

check_chrome_vaapi_version() {
  local output="$1"
  local version major minor required_major required_minor

  version=$(vaapi_api_version "$output" || true)
  if [[ -z "$version" ]]; then
    warn "could not determine the VA-API version; Chrome capability will be verified by the GPU process"
    return 0
  fi

  IFS=. read -r major minor <<< "$version"
  IFS=. read -r required_major required_minor <<< "$MIN_CHROME_VAAPI_VERSION"
  if ((major > required_major || (major == required_major && minor >= required_minor))); then
    return 0
  fi

  warn "VA-API ${version} is too old for current Chrome; Chrome requires at least VA-API ${MIN_CHROME_VAAPI_VERSION}"
  return 1
}

print_upgrade_hint() {
  local node="$1"
  local pci_id os_id os_version driver_version runtime_root
  pci_id=$(pci_id_for_node "$node" 2>/dev/null || true)
  os_id=$(os_value ID 2>/dev/null || true)
  os_version=$(os_value VERSION_ID 2>/dev/null || true)

  print_new_intel_gpu_hint "$node"

  if runtime_root=$(resolve_runtime_bundle); then
    warn "matching private H.265 runtime was selected but VAAPI initialization still failed: ${runtime_root}"
    warn "check the i915 kernel support, render-node permissions, and the bundle's shared-library dependencies"
    return
  fi

  # 8086:46a6 is Alder Lake-P. Ubuntu 20.04 ships the 20.1.1 media driver,
  # whose packaged support list predates Alder Lake and fails during VA init.
  if [[ "$pci_id" == "8086:46a6" && "$os_id" == "ubuntu" && "$os_version" == "20.04" ]]; then
    driver_version=$(package_version intel-media-va-driver)
    warn "detected Intel Alder Lake-P (8086:46a6) with Ubuntu 20.04"
    warn "the installed Focal Intel media driver (${driver_version:-not installed}) cannot initialize this GPU"
    warn "upgrade Ubuntu to 22.04/24.04 or install a newer Intel media-driver backport, then reboot"
  fi
}

intel_vulkan_icd() {
  local candidate
  for candidate in \
    /usr/share/vulkan/icd.d/intel_icd.json \
    /usr/share/vulkan/icd.d/intel_icd.x86_64.json; do
    if [[ -r "$candidate" ]]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  return 1
}

configure_local_libva_env() {
  local driver="${1:-}"
  local root lib_dir driver_dir
  if ! root=$(resolve_libva_root "$driver"); then
    return 1
  fi
  if ! lib_dir=$(libva_lib_dir "$root") || ! driver_dir=$(libva_driver_dir "$root"); then
    warn "configured local VAAPI runtime is incomplete: ${root}"
    return 1
  fi

  set_env_arg LIBVA_DRIVERS_PATH "$driver_dir"
  set_env_arg LD_LIBRARY_PATH "${lib_dir}${BASE_LD_LIBRARY_PATH:+:$BASE_LD_LIBRARY_PATH}"
  [[ -n "$driver" ]] && set_env_arg LIBVA_DRIVER_NAME "$driver"
  log "local VAAPI runtime=${root}"
  return 0
}

check_vaapi() {
  local node="$1"
  local driver="$2"
  local output libva_root libva_lib_dir_path libva_driver_path status=0
  local -a vaapi_env

  log_graphics_platform "$node"

  vaapi_env=(
    "LIBVA_DRIVER_NAME=$driver"
    "LIBVA_DRM_DEVICE=$node"
  )
  if libva_root=$(resolve_libva_root "$driver"); then
    if libva_lib_dir_path=$(libva_lib_dir "$libva_root") &&
      libva_driver_path=$(libva_driver_dir "$libva_root"); then
      vaapi_env+=(
        "LIBVA_DRIVERS_PATH=$libva_driver_path"
        "LD_LIBRARY_PATH=${libva_lib_dir_path}${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
      )
      log "local VAAPI runtime=${libva_root}"
    else
      warn "configured local VAAPI runtime is incomplete: ${libva_root}"
    fi
  fi

  if ! command -v vainfo >/dev/null 2>&1; then
    if command -v ffmpeg >/dev/null 2>&1; then
      if output=$(
        env "${vaapi_env[@]}" \
          ffmpeg -hide_banner -loglevel verbose \
            -init_hw_device "vaapi=va:${node}" \
            -f lavfi -i 'color=c=black:s=16x16:d=0.1' \
            -frames:v 1 -f null - 2>&1
      ); then
        if ! check_chrome_vaapi_version "$output"; then
          print_vaapi_diagnostics "$output"
          print_upgrade_hint "$node"
          return 1
        fi
        warn "vainfo is not installed; VAAPI initialized through ffmpeg, but HEVC profiles were not listed"
        warn "install vainfo for a complete HEVC capability check: sudo apt install vainfo"
        return 0
      fi

      warn "vainfo is not installed and ffmpeg could not initialize VAAPI"
      print_vaapi_diagnostics "$output"
      print_upgrade_hint "$node"
      return 1
    fi

    warn "cannot verify VAAPI: install vainfo (Ubuntu/Debian: sudo apt install vainfo)"
    return 2
  fi

  output=$(env "${vaapi_env[@]}" \
    vainfo --display drm --device "$node" 2>&1) || status=$?
  if ((status != 0)) || vaapi_initialization_failed "$output"; then
    warn "${node} failed to initialize VAAPI (driver=${driver})"
    print_vaapi_diagnostics "$output"
    print_upgrade_hint "$node"
    return 1
  fi
  if ! check_chrome_vaapi_version "$output"; then
    print_vaapi_diagnostics "$output"
    print_upgrade_hint "$node"
    return 1
  fi
  if grep -Eq 'VAProfileHEVC(Main|Main10).*VAEntrypointVLD' <<< "$output"; then
    log "VAAPI HEVC detected: driver=${driver}, device=${node}"
    return 0
  fi

  warn "${node} failed VAAPI HEVC validation"
  print_vaapi_diagnostics "$output"
  print_upgrade_hint "$node"
  return 1
}

ensure_vaapi() {
  local node="$1"
  local driver="$2"
  local status=0
  local requested_node=""

  case "${SKIP_VAAPI_CHECK,,}" in
    1|true|yes)
      warn "VAAPI validation skipped by LICHTBLICK_CHROME_SKIP_VAAPI_CHECK"
      return 0
      ;;
  esac

  # Keep the original single-candidate check below as a compatibility path.
  # The multi-candidate path is additive and can be disabled for diagnostics.
  case "${MULTI_VAAPI,,}" in
    0|false|no)
      ;;
    *)
      if [[ -n "${CHROME_RENDER_NODE_OVERRIDE:-}" ]]; then
        requested_node="$CHROME_RENDER_NODE_OVERRIDE"
      fi
      if select_vaapi_candidate "$requested_node"; then
        configure_selected_libva_env "$VAAPI_SELECTED_DRIVER" "$VAAPI_SELECTED_ROOT" ||
          die "selected VAAPI runtime is incomplete: ${VAAPI_SELECTED_ROOT}"
        return 0
      fi
      die "VAAPI HEVC is unavailable; see ${LOG_PATH} for candidate diagnostics"
      ;;
  esac

  check_vaapi "$node" "$driver" || status=$?
  case "$status" in
    0) return 0 ;;
    1) die "VAAPI HEVC is unavailable; fix the graphics stack before launching Chrome" ;;
    2) warn "VAAPI HEVC could not be verified; Chrome will be started without a complete capability check" ;;
  esac
}

VAAPI_SELECTED_NODE=""
VAAPI_SELECTED_DRIVER=""
VAAPI_SELECTED_ROOT=""
VAAPI_PROBE_REPORT=""
VAAPI_CANDIDATE_ROOTS=()
VAAPI_LAST_FAILED_NODE=""
VAAPI_LAST_FAILED_DRIVER=""
VAAPI_LAST_FAILED_ROOT=""

append_unique_vaapi_root() {
  local root="$1"
  local existing
  [[ -n "$root" ]] || return 0
  for existing in "${VAAPI_CANDIDATE_ROOTS[@]}"; do
    [[ "$existing" == "$root" ]] && return 0
  done
  VAAPI_CANDIDATE_ROOTS+=("$root")
}

vaapi_root_label() {
  local root="$1"
  if [[ "$root" == "/usr" ]]; then
    printf '%s\n' system
  else
    printf '%s\n' "private:${root}"
  fi
}

append_vaapi_failure() {
  local node="$1"
  local driver="$2"
  local root="$3"
  local reason="$4"
  local output="$5"
  local label compact

  VAAPI_LAST_FAILED_NODE="$node"
  VAAPI_LAST_FAILED_DRIVER="$driver"
  VAAPI_LAST_FAILED_ROOT="$root"

  label=$(vaapi_root_label "$root")
  compact=$(printf '%s\n' "$output" | grep -Ei \
    'libva|vaapi|profile|init failed|operation failed|device creation|input/output error|error|failed' |
    tail -n 14 || true)
  if [[ -z "$compact" ]]; then
    compact=$(printf '%s\n' "$output" | tail -n 8 || true)
  fi
  compact="${compact:0:1800}"

  VAAPI_PROBE_REPORT+=$'\n'
  VAAPI_PROBE_REPORT+="[${label}, device=${node}, driver=${driver}] ${reason}"$'\n'
  VAAPI_PROBE_REPORT+="${compact}"$'\n'

  mkdir -p "$CONFIG_DIR" 2>/dev/null || true
  {
    printf '%s\n' "[$(date '+%Y-%m-%d %H:%M:%S')] [${label}, device=${node}, driver=${driver}] ${reason}"
    printf '%s\n' "$compact"
  } >> "$LOG_PATH" 2>/dev/null || true
}

vaapi_probe_command() {
  local node="$1"
  local driver="$2"
  local root="$3"
  local lib_dir driver_dir command

  lib_dir=$(libva_lib_dir "$root" 2>/dev/null || true)
  driver_dir=$(libva_driver_dir "$root" 2>/dev/null || true)
  [[ -n "$node" && -n "$driver" && -n "$lib_dir" && -n "$driver_dir" ]] || return 1

  if [[ "$driver" == auto ]]; then
    printf -v command 'env -u LIBVA_DRIVER_NAME LIBVA_DRM_DEVICE=%q LIBVA_DRIVERS_PATH=%q LD_LIBRARY_PATH=%q vainfo --display drm --device %q' \
      "$node" "$driver_dir" "${lib_dir}${BASE_LD_LIBRARY_PATH:+:$BASE_LD_LIBRARY_PATH}" "$node"
  else
    printf -v command 'env LIBVA_DRIVER_NAME=%q LIBVA_DRM_DEVICE=%q LIBVA_DRIVERS_PATH=%q LD_LIBRARY_PATH=%q vainfo --display drm --device %q' \
      "$driver" "$node" "$driver_dir" "${lib_dir}${BASE_LD_LIBRARY_PATH:+:$BASE_LD_LIBRARY_PATH}" "$node"
  fi
  printf '%s\n' "$command"
}

candidate_vaapi_roots() {
  local driver="$1"
  local root
  VAAPI_CANDIDATE_ROOTS=()

  # An administrator's explicit prefix wins. Otherwise prefer the host's
  # distro-managed stack, which can already be newer than the application
  # bundle, and use a matching private runtime only as a fallback.
  if [[ -n "${LICHTBLICK_LIBVA_ROOT:-}" && -d "$LICHTBLICK_LIBVA_ROOT" ]]; then
    append_unique_vaapi_root "$LICHTBLICK_LIBVA_ROOT"
  fi
  append_unique_vaapi_root /usr
  if root=$(resolve_runtime_bundle 2>/dev/null); then
    append_unique_vaapi_root "$root"
  fi
  if root=$(resolve_libva_root "$driver" 2>/dev/null); then
    append_unique_vaapi_root "$root"
  fi
}

probe_vaapi_candidate() {
  local node="$1"
  local driver="$2"
  local root="$3"
  local output libva_lib_dir_path libva_driver_path reason status=0
  local label
  local -a env_command vaapi_env

  label=$(vaapi_root_label "$root")
  if ! libva_lib_dir_path=$(libva_lib_dir "$root") ||
    ! libva_driver_path=$(libva_driver_dir "$root"); then
    append_vaapi_failure "$node" "$driver" "$root" \
      "VAAPI runtime is incomplete" "lib_dir=${libva_lib_dir_path:-missing}; driver_dir=${libva_driver_path:-missing}"
    return 1
  fi

  vaapi_env=(
    "LIBVA_DRM_DEVICE=$node"
    "LIBVA_DRIVERS_PATH=$libva_driver_path"
    "LD_LIBRARY_PATH=${libva_lib_dir_path}${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
    "LIBVA_MESSAGING_LEVEL=2"
  )
  env_command=(env)
  if [[ "$driver" != auto ]]; then
    vaapi_env+=("LIBVA_DRIVER_NAME=$driver")
  else
    env_command+=(-u LIBVA_DRIVER_NAME -u LICHTBLICK_LIBVA_ROOT)
  fi
  log "testing VAAPI candidate: runtime=${label}, driver=${driver}, device=${node}"

  if command -v vainfo >/dev/null 2>&1; then
    output=$("${env_command[@]}" "${vaapi_env[@]}" vainfo --display drm --device "$node" 2>&1) || status=$?
    if ((status != 0)) || vaapi_initialization_failed "$output"; then
      reason="VA-API driver initialization failed"
      append_vaapi_failure "$node" "$driver" "$root" "$reason" "$output"
      return 1
    fi
    if ! check_chrome_vaapi_version "$output" >/dev/null 2>&1; then
      reason="VA-API version is below Chrome's minimum"
      append_vaapi_failure "$node" "$driver" "$root" "$reason" "$output"
      return 1
    fi
    if grep -Eq 'VAProfileHEVC(Main|Main10).*VAEntrypointVLD' <<< "$output"; then
      log "VAAPI HEVC detected: runtime=${label}, driver=${driver}, device=${node}"
      return 0
    fi
    reason="VAAPI initialized incompletely or HEVC profile is unavailable"
    append_vaapi_failure "$node" "$driver" "$root" "$reason" "$output"
    return 1
  fi

  if command -v ffmpeg >/dev/null 2>&1; then
    if output=$(
      "${env_command[@]}" "${vaapi_env[@]}" \
        ffmpeg -hide_banner -loglevel verbose \
          -init_hw_device "vaapi=va:${node}" \
          -f lavfi -i 'color=c=black:s=16x16:d=0.1' \
          -frames:v 1 -f null - 2>&1
    ); then
      if ! check_chrome_vaapi_version "$output" >/dev/null 2>&1; then
        append_vaapi_failure "$node" "$driver" "$root" \
          "VA-API version is below Chrome's minimum" "$output"
        return 1
      fi
      warn "vainfo is not installed; VAAPI initialized through ffmpeg, but HEVC profiles were not listed"
      warn "install vainfo for a complete HEVC capability check: sudo apt install vainfo"
      log "VAAPI initialized through ffmpeg: runtime=${label}, driver=${driver}, device=${node}"
      return 0
    fi
    append_vaapi_failure "$node" "$driver" "$root" "ffmpeg could not initialize VAAPI" "$output"
    return 1
  fi

  reason="vainfo and ffmpeg are both unavailable"
  append_vaapi_failure "$node" "$driver" "$root" "$reason" "install vainfo or ffmpeg to validate VAAPI"
  return 1
}

select_vaapi_candidate() {
  local requested_node="${1:-}"
  local node driver candidate_driver root
  local skip_validation=0
  local -a nodes=()

  case "${SKIP_VAAPI_CHECK,,}" in
    1|true|yes)
      warn "VAAPI validation skipped by LICHTBLICK_CHROME_SKIP_VAAPI_CHECK"
      skip_validation=1
      ;;
  esac

  VAAPI_SELECTED_NODE=""
  VAAPI_SELECTED_DRIVER=""
  VAAPI_SELECTED_ROOT=""
  VAAPI_PROBE_REPORT=""
  VAAPI_LAST_FAILED_NODE=""
  VAAPI_LAST_FAILED_DRIVER=""
  VAAPI_LAST_FAILED_ROOT=""
  mkdir -p "$CONFIG_DIR" 2>/dev/null || true

  if [[ -n "$requested_node" ]]; then
    nodes+=("$requested_node")
  else
    while IFS= read -r node; do
      [[ -n "$node" ]] && nodes+=("$node")
    done < <(find_render_nodes)
  fi

  if ((${#nodes[@]} == 0)); then
    VAAPI_PROBE_REPORT="No Intel/AMD DRM render node was found under /dev/dri."
  fi

  for node in "${nodes[@]}"; do
    if [[ ! -r "$node" || ! -w "$node" ]]; then
      append_vaapi_failure "$node" unknown /usr \
        "render node is not readable/writable by ${USER:-$(id -un)}" \
        "add the user to the render group and log in again"
      continue
    fi
    driver=$(driver_for_node "$node" || true)
    if [[ -z "$driver" ]]; then
      append_vaapi_failure "$node" unknown /usr "render node vendor is unsupported" ""
      continue
    fi

    candidate_vaapi_roots "$driver"
    for root in "${VAAPI_CANDIDATE_ROOTS[@]}"; do
      candidate_driver="$driver"
      [[ "$root" == /usr ]] && candidate_driver=auto
      if ((skip_validation)) || probe_vaapi_candidate "$node" "$candidate_driver" "$root"; then
        VAAPI_SELECTED_NODE="$node"
        VAAPI_SELECTED_DRIVER="$candidate_driver"
        VAAPI_SELECTED_ROOT="$root"
        return 0
      fi
    done
  done

  local failure_message
  local diagnostic_command
  diagnostic_command=$(vaapi_probe_command \
    "$VAAPI_LAST_FAILED_NODE" "$VAAPI_LAST_FAILED_DRIVER" "$VAAPI_LAST_FAILED_ROOT" || true)
  if [[ -n "$diagnostic_command" ]]; then
    VAAPI_PROBE_REPORT+=$'\n可复制的诊断命令（变量会随命令传给 vainfo）：\n'
    VAAPI_PROBE_REPORT+="${diagnostic_command}"$'\n'
  fi
  print_upgrade_hint "$VAAPI_LAST_FAILED_NODE"
  printf -v failure_message 'Lichtblick H.265 无法初始化 VAAPI，Chrome 不会启动。\n\n%s\n详细日志：%s' \
    "$VAAPI_PROBE_REPORT" "$LOG_PATH"
  show_error_dialog "Lichtblick H.265 启动失败" "$failure_message"
  return 1
}

configure_selected_libva_env() {
  local driver="$1"
  local root="$2"
  local lib_dir driver_dir

  if ! lib_dir=$(libva_lib_dir "$root") || ! driver_dir=$(libva_driver_dir "$root"); then
    return 1
  fi
  if declare -p env_args >/dev/null 2>&1; then
    if [[ "$driver" == auto ]]; then
      remove_env_arg LIBVA_DRIVER_NAME
    else
      set_env_arg LIBVA_DRIVER_NAME "$driver"
    fi
    set_env_arg LIBVA_DRIVERS_PATH "$driver_dir"
    set_env_arg LIBVA_DRM_DEVICE "$VAAPI_SELECTED_NODE"
    set_env_arg LD_LIBRARY_PATH "${lib_dir}${BASE_LD_LIBRARY_PATH:+:$BASE_LD_LIBRARY_PATH}"
  fi
  log "selected VAAPI: runtime=$(vaapi_root_label "$root"), driver=${driver}, device=${VAAPI_SELECTED_NODE}"
  return 0
}

check_system() {
  local mode="$1"
  local chrome render_node driver
  chrome=$(find_chrome) || die "Google Chrome or Chromium was not found"
  if ! find_render_node >/dev/null 2>&1; then
    case "${MULTI_VAAPI,,}" in
      0|false|no) ;;
      *) ensure_vaapi "" "" ;;
    esac
  fi
  render_node=$(find_render_node) || die "no Intel/AMD DRM render node found under /dev/dri"
  driver=$(driver_for_node "$render_node") || die "unsupported VAAPI render node: ${render_node}"
  log "display_mode=${mode}"
  log "Chrome: ${chrome}"
  log "VAAPI: driver=${driver}, device=${render_node}"
  require_render_node_access "$render_node"
  ensure_vaapi "$render_node" "$driver"
}

launch_chrome() {
  local requested_url="$1"
  local url="$requested_url"
  local mode="$2"
  local backend="$3"
  local configured_url="" selected_url
  if [[ -z "$url" && -r "$CONFIG_PATH" ]]; then
    IFS= read -r configured_url < "$CONFIG_PATH" || true
    url="$configured_url"
  fi
  url="${url:-$DEFAULT_URL}"

  if [[ -z "$requested_url" ]]; then
    selected_url=$(select_web_url "$url")
    if [[ "$selected_url" != "$url" ]]; then
      mkdir -p "$CONFIG_DIR"
      printf '%s\n' "$selected_url" > "$CONFIG_PATH"
      log "updated saved Web URL: ${selected_url}"
    fi
    url="$selected_url"
  fi

  local chrome render_node="" driver="" profile vendor pci_device vulkan_icd insecure_origin
  local wayland_probe_node wayland_probe_driver
  local -a chrome_args features env_args
  chrome=$(find_chrome) || die "Google Chrome or Chromium was not found"
  profile="${LICHTBLICK_CHROME_PROFILE:-${XDG_CONFIG_HOME:-${HOME}/.config}/lichtblick/chrome-h265}"
  env_args=()

  case "$mode" in
    wayland)
      require_display wayland
      chrome_args=(--ozone-platform=wayland)
      features=(PlatformHEVCDecoderSupport)

      # Keep Wayland's compositor-selected GPU by default. An explicit
      # override remains available for machines that require one.
      if [[ -n "${CHROME_RENDER_NODE_OVERRIDE:-}" ]]; then
        render_node="$CHROME_RENDER_NODE_OVERRIDE"
        [[ -e "$render_node" ]] || die "DRM render node does not exist: ${render_node}"
        driver=$(driver_for_node "$render_node") || die "unsupported VAAPI render node: ${render_node}"
        require_render_node_access "$render_node"
        chrome_args+=("--render-node-override=$render_node")
        if ! configure_local_libva_env "$driver"; then
          env_args+=("LIBVA_DRIVER_NAME=$driver")
        fi
        env_args+=(
          "LIBVA_DRM_DEVICE=$render_node"
        )
        ensure_vaapi "$render_node" "$driver"
      else
        # A Wayland session may also expose DISPLAY through XWayland. Keep the
        # compositor-selected GPU, but use the bundled Intel runtime when an
        # Intel render node is available.
        wayland_probe_node=$(find_render_node || true)
        if [[ -n "$wayland_probe_node" ]]; then
          wayland_probe_driver=$(driver_for_node "$wayland_probe_node" || true)
          require_render_node_access "$wayland_probe_node"
          if [[ "$wayland_probe_driver" == "iHD" ]]; then
            configure_local_libva_env "$wayland_probe_driver" || true
          fi
          ensure_vaapi "$wayland_probe_node" "$wayland_probe_driver"
        else
          ensure_vaapi "" ""
        fi
      fi
      ;;
    x11)
      require_display x11
      if ! find_render_node >/dev/null 2>&1; then
        case "${MULTI_VAAPI,,}" in
          0|false|no) ;;
          *) ensure_vaapi "" "" ;;
        esac
      fi
      render_node=$(find_render_node) || die "no Intel/AMD DRM render node found under /dev/dri"
      driver=$(driver_for_node "$render_node") || die "unsupported VAAPI render node: ${render_node}"
      require_render_node_access "$render_node"
      if ! configure_local_libva_env "$driver"; then
        env_args+=("LIBVA_DRIVER_NAME=$driver")
      fi
      ensure_vaapi "$render_node" "$driver"
      if [[ -n "$VAAPI_SELECTED_NODE" ]]; then
        render_node="$VAAPI_SELECTED_NODE"
        driver="$VAAPI_SELECTED_DRIVER"
      fi

      case "$backend" in
        vulkan)
          chrome_args=(--ozone-platform=x11 --use-gl=angle --use-angle=vulkan)
          features=(
            PlatformHEVCDecoderSupport
            Vulkan
            DefaultANGLEVulkan
            VulkanFromANGLE
            VaapiIgnoreDriverChecks
          )
          ;;
        gl)
          chrome_args=(--ozone-platform=x11 --use-gl=angle --use-angle=gl)
          features=(
            PlatformHEVCDecoderSupport
            AcceleratedVideoDecodeLinuxGL
            VaapiIgnoreDriverChecks
          )
          ;;
        *)
          die "unsupported Chrome backend: ${backend} (use vulkan or gl)"
          ;;
      esac

      chrome_args+=(
        "--hardware-video-device-path=$render_node"
        "--render-node-override=$render_node"
      )
      env_args+=(
        "LIBVA_DRM_DEVICE=$render_node"
      )

      if [[ "$backend" == "vulkan" ]]; then
        vendor=$(cat "/sys/class/drm/$(basename "$render_node")/device/vendor" 2>/dev/null || true)
        pci_device=$(cat "/sys/class/drm/$(basename "$render_node")/device/device" 2>/dev/null || true)
        if [[ "$vendor" == "0x8086" && -n "$pci_device" ]]; then
          vendor="${vendor#0x}"
          pci_device="${pci_device#0x}"
          # Keep ANGLE/Vulkan on the same Intel GPU as VAAPI. Otherwise a
          # hybrid system may decode on Intel and composite on NVIDIA.
          env_args+=(
            "DRI_PRIME=${vendor}:${pci_device}!"
            "MESA_VK_DEVICE_SELECT=${vendor}:${pci_device}!"
            MESA_VK_DEVICE_SELECT_FORCE_DEFAULT_DEVICE=1
          )
          if vulkan_icd=$(intel_vulkan_icd); then
            env_args+=("VK_DRIVER_FILES=$vulkan_icd")
            log "Vulkan device=${vendor}:${pci_device} ICD=${vulkan_icd}"
          else
            warn "Intel Vulkan ICD file was not found; Vulkan may select another GPU"
          fi
        fi
      fi
      ;;
    *)
      die "unsupported display mode: ${mode}"
      ;;
  esac

  insecure_origin=$(insecure_origin_for_url "$url" || true)
  if [[ -n "$insecure_origin" ]]; then
    # Chrome only applies this testing switch when a dedicated user-data-dir is
    # supplied. This launcher always uses a dedicated profile, so the exception
    # is scoped to this H.265 launcher instead of the user's normal Chrome.
    chrome_args+=("--unsafely-treat-insecure-origin-as-secure=$insecure_origin")
    warn "treating insecure origin as secure for WebCodecs: ${insecure_origin}"
  fi

  log "starting ${chrome} with ${mode} H.265 hardware decode"
  log "URL=${url} mode=${mode} backend=${backend} profile=${profile} cdp_port=${CDP_PORT}"

  case "${DISABLE_GPU_DRIVER_BUG_WORKAROUNDS,,}" in
    1|true|yes)
      chrome_args+=(--disable-gpu-driver-bug-workarounds)
      warn "Chrome GPU driver workarounds disabled by LICHTBLICK_CHROME_DISABLE_GPU_DRIVER_BUG_WORKAROUNDS"
      ;;
  esac

  exec env -u LIBVA_DRIVER_NAME -u LIBVA_DRIVERS_PATH -u LIBVA_DRM_DEVICE -u LICHTBLICK_LIBVA_ROOT \
    "${env_args[@]}" \
    "$chrome" \
      --user-data-dir="$profile" \
      --remote-debugging-address=127.0.0.1 \
      --remote-debugging-port="$CDP_PORT" \
      "${chrome_args[@]}" \
      --enable-features="$(IFS=,; echo "${features[*]}")" \
      --ignore-gpu-blocklist \
      "$url"
}

runtime_download_file() {
  local url="$1"
  local destination="$2"
  local temporary

  mkdir -p "$(dirname -- "$destination")"
  temporary=$(mktemp "${destination}.tmp.XXXXXX")
  if command -v curl >/dev/null 2>&1; then
    if ! curl --fail --location --silent --show-error --retry 3 \
      --connect-timeout 15 --max-time 900 --output "$temporary" "$url"; then
      rm -f -- "$temporary"
      die "failed to download ${url}"
    fi
  elif command -v wget >/dev/null 2>&1; then
    if ! wget --tries=3 --timeout=30 --output-document="$temporary" "$url"; then
      rm -f -- "$temporary"
      die "failed to download ${url}"
    fi
  else
    die "required command is missing: curl or wget"
  fi
  mv -- "$temporary" "$destination"
}

runtime_download_package_index_path() {
  local source_name="$1"
  local suite="$2"
  local component="$3"
  printf '%s/indices/%s-%s-%s-%s.Packages\n' \
    "$RUNTIME_CACHE_DIR" "$source_name" "$suite" "$component" "$RUNTIME_PACKAGE_ARCHITECTURE"
}

runtime_download_package_index_url() {
  local source_name="$1"
  local suite="$2"
  local component="$3"
  local repository

  case "$source_name" in
    intel) repository="$INTEL_GPU_REPOSITORY" ;;
    modern) repository="$MODERN_VAAPI_REPOSITORY" ;;
    ubuntu) repository="$UBUNTU_REPOSITORY" ;;
    *) die "unsupported package source: ${source_name}" ;;
  esac
  printf '%s/dists/%s/%s/binary-%s/Packages.gz\n' \
    "${repository%/}" "$suite" "$component" "$RUNTIME_PACKAGE_ARCHITECTURE"
}

runtime_download_load_package_index() {
  local source_name="$1"
  local suite="$2"
  local component="$3"
  local index_path compressed_path temporary_path

  index_path=$(runtime_download_package_index_path "$source_name" "$suite" "$component")
  if [[ "${RUNTIME_REFRESH:-0}" != 1 && -s "$index_path" ]]; then
    printf '%s\n' "$index_path"
    return 0
  fi

  compressed_path="${index_path}.gz"
  temporary_path="${index_path}.tmp"
  log "downloading package index: ${source_name}/${suite}/${component}" >&2
  runtime_download_file "$(runtime_download_package_index_url "$source_name" "$suite" "$component")" "$compressed_path"
  if ! gzip --decompress --stdout "$compressed_path" > "$temporary_path"; then
    rm -f -- "$compressed_path" "$temporary_path"
    die "invalid Packages.gz from ${source_name}/${suite}/${component}"
  fi
  mv -- "$temporary_path" "$index_path"
  rm -f -- "$compressed_path"
  printf '%s\n' "$index_path"
}

runtime_download_package_record() {
  local index_path="$1"
  local package_name="$2"
  awk -v RS='' -v package_name="$package_name" \
    '$1 == "Package:" && $2 == package_name { print; exit }' "$index_path"
}

runtime_download_package_field() {
  local record="$1"
  local field="$2"
  awk -F': ' -v field="$field" '$1 == field { print substr($0, length(field) + 3); exit }' <<< "$record"
}

runtime_download_resolve_package() {
  local package_name="$1"
  local component index_path record candidate
  local -a package_candidates=()

  PACKAGE_SOURCE=''
  PACKAGE_SUITE=''
  PACKAGE_COMPONENT=''
  PACKAGE_RECORD=''
  PACKAGE_RESOLVED_NAME=''

  if [[ "${RUNTIME_USE_INTEL_OFFICIAL:-0}" == 1 ]]; then
    PACKAGE_SOURCE=intel
    PACKAGE_SUITE="$RUNTIME_UBUNTU_CODENAME"
    PACKAGE_COMPONENT=unified
    index_path=$(runtime_download_load_package_index intel "$PACKAGE_SUITE" "$PACKAGE_COMPONENT")
    record=$(runtime_download_package_record "$index_path" "$package_name")
    [[ -n "$record" ]] && PACKAGE_RESOLVED_NAME="$package_name"
  elif [[ "$RUNTIME_UBUNTU_VERSION" == "20.04" || "$RUNTIME_UBUNTU_VERSION" == "22.04" ||
    "${RUNTIME_USE_MODERN:-0}" == 1 ]]; then
    PACKAGE_SOURCE=modern
    PACKAGE_SUITE="$RUNTIME_UBUNTU_CODENAME"
    PACKAGE_COMPONENT=main
    index_path=$(runtime_download_load_package_index modern "$PACKAGE_SUITE" main)
    package_candidates=("$package_name")
    if [[ "$package_name" == intel-media-va-driver-non-free ]]; then
      # The modern Noble backport renamed the binary package while keeping
      # the same iHD driver files.
      package_candidates=(intel-media-driver-non-free intel-media-va-driver-non-free)
    elif [[ "$package_name" == libigdgmm12 ]]; then
      # The same backport exposes gmmlib under its source-style binary name.
      package_candidates=(intel-gmmlib libigdgmm12)
    fi
    for candidate in "${package_candidates[@]}"; do
      record=$(runtime_download_package_record "$index_path" "$candidate")
      if [[ -n "$record" ]]; then
        PACKAGE_RESOLVED_NAME="$candidate"
        break
      fi
    done
  else
    PACKAGE_SOURCE=ubuntu
    PACKAGE_SUITE="$RUNTIME_UBUNTU_CODENAME"
    for component in "${UBUNTU_COMPONENTS[@]}"; do
      index_path=$(runtime_download_load_package_index ubuntu "$PACKAGE_SUITE" "$component")
      record=$(runtime_download_package_record "$index_path" "$package_name")
      if [[ -n "$record" ]]; then
        PACKAGE_COMPONENT="$component"
        break
      fi
    done
  fi

  if [[ -z "$record" ]]; then
    die "package ${package_name} was not found for Ubuntu ${RUNTIME_UBUNTU_VERSION} (source=${PACKAGE_SOURCE})"
  fi
  PACKAGE_RECORD="$record"
}

runtime_download_package() {
  local package_name="$1"
  local record="$2"
  local repository filename version sha256 deb_path actual_sha256

  case "$PACKAGE_SOURCE" in
    intel) repository="$INTEL_GPU_REPOSITORY" ;;
    modern) repository="$MODERN_VAAPI_REPOSITORY" ;;
    ubuntu) repository="$UBUNTU_REPOSITORY" ;;
    *) die "unsupported package source: ${PACKAGE_SOURCE}" ;;
  esac
  filename=$(runtime_download_package_field "$record" Filename)
  version=$(runtime_download_package_field "$record" Version)
  sha256=$(runtime_download_package_field "$record" SHA256)
  [[ -n "$filename" && -n "$version" && "$sha256" =~ ^[[:xdigit:]]{64}$ ]] ||
    die "incomplete package metadata for ${package_name}"

  deb_path="$RUNTIME_CACHE_DIR/debs/${filename##*/}"
  if [[ -r "$deb_path" ]]; then
    actual_sha256=$(sha256sum "$deb_path" | awk '{print $1}')
    if [[ "$actual_sha256" != "$sha256" ]]; then
      warn "checksum mismatch in cached ${deb_path}; downloading it again"
      rm -f -- "$deb_path"
    fi
  fi
  if [[ ! -r "$deb_path" ]]; then
    log "downloading ${package_name} ${version}" >&2
    runtime_download_file "${repository%/}/${filename}" "$deb_path"
  fi

  actual_sha256=$(sha256sum "$deb_path" | awk '{print $1}')
  [[ "$actual_sha256" == "$sha256" ]] || die "SHA256 verification failed for ${deb_path}"
  printf '%s\n' "$deb_path"
}

runtime_download_extract_package() {
  local package_name="$1"
  local deb_path="$2"
  local extracted_path="$RUNTIME_STAGING_ROOT/extracted/${package_name}"
  local source_library_path="$extracted_path/usr/${RUNTIME_LIB_DIR_RELATIVE}"

  mkdir -p "$extracted_path"
  dpkg-deb --extract "$deb_path" "$extracted_path"
  [[ -d "$source_library_path" ]] || die "${package_name} contains no ${source_library_path}"
  cp -a "$source_library_path/." "$RUNTIME_PREFIX/${RUNTIME_LIB_DIR_RELATIVE}/"
}

runtime_download_verify_bundle() {
  local driver_path
  driver_path=$(find "$RUNTIME_PREFIX/lib" -name iHD_drv_video.so -print -quit 2>/dev/null || true)
  [[ -n "$driver_path" ]] || die "iHD_drv_video.so was not extracted"
  [[ -r "$RUNTIME_PREFIX/${RUNTIME_LIB_DIR_RELATIVE}/libva.so.2" ]] || die "libva.so.2 was not extracted"
  [[ -r "$RUNTIME_PREFIX/${RUNTIME_LIB_DIR_RELATIVE}/libva-drm.so.2" ]] || die "libva-drm.so.2 was not extracted"
  [[ -r "$RUNTIME_PREFIX/${RUNTIME_LIB_DIR_RELATIVE}/libva-x11.so.2" ]] || die "libva-x11.so.2 was not extracted"
  [[ -r "$RUNTIME_PREFIX/${RUNTIME_LIB_DIR_RELATIVE}/libigdgmm.so.12" ]] || die "libigdgmm.so.12 was not extracted"

  if command -v ldd >/dev/null 2>&1 &&
    LD_LIBRARY_PATH="$RUNTIME_PREFIX/${RUNTIME_LIB_DIR_RELATIVE}${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" \
      ldd "$driver_path" | grep -q 'not found'; then
    LD_LIBRARY_PATH="$RUNTIME_PREFIX/${RUNTIME_LIB_DIR_RELATIVE}${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" ldd "$driver_path" >&2 || true
    die "the downloaded Intel media driver has unresolved shared-library dependencies"
  fi
  log "verified private driver: ${driver_path#"$RUNTIME_PREFIX"/}"
}

download_runtime_bundle() (
  local output_dir="$1"
  local host_ubuntu_version os_id
  local bundle_name bundle_path package_name index
  local -a package_paths=() package_versions=() package_sha256s=() package_sources=()

  os_id=$(os_value ID 2>/dev/null || true)
  host_ubuntu_version=$(os_value VERSION_ID 2>/dev/null || true)
  [[ "$os_id" == ubuntu ]] || die "private H.265 runtime download requires Ubuntu; detected ${os_id:-unknown}"
  case "$host_ubuntu_version" in
    20.04) RUNTIME_UBUNTU_CODENAME=focal ;;
    22.04) RUNTIME_UBUNTU_CODENAME=jammy ;;
    24.04) RUNTIME_UBUNTU_CODENAME=noble ;;
    *) die "unsupported Ubuntu version: ${host_ubuntu_version:-unknown}" ;;
  esac
  RUNTIME_UBUNTU_VERSION="$host_ubuntu_version"
  RUNTIME_USE_MODERN=0
  RUNTIME_USE_INTEL_OFFICIAL=0
  if [[ "$host_ubuntu_version" == "24.04" ]] && target_requires_modern_media_driver; then
    RUNTIME_USE_INTEL_OFFICIAL=1
    log "detected Intel Arrow Lake; using Intel's official Noble GPU repository"
  fi
  [[ "$(runtime_architecture)" == "$RUNTIME_PACKAGE_ARCHITECTURE" ]] ||
    die "private H.265 runtime download currently supports amd64 only"
  command -v dpkg-deb >/dev/null 2>&1 || die "required command is missing: dpkg-deb"
  command -v gzip >/dev/null 2>&1 || die "required command is missing: gzip"
  command -v sha256sum >/dev/null 2>&1 || die "required command is missing: sha256sum"

  RUNTIME_CACHE_DIR="${XDG_CACHE_HOME:-${HOME}/.cache}/lichtblick/chrome-h265-runtime-download"
  RUNTIME_REFRESH="${LICHTBLICK_H265_RUNTIME_REFRESH:-0}"
  bundle_name="ubuntu-${RUNTIME_UBUNTU_VERSION}-${RUNTIME_PACKAGE_ARCHITECTURE}"
  bundle_path="${output_dir}/${bundle_name}"
  mkdir -p "$output_dir" "$RUNTIME_CACHE_DIR"
  RUNTIME_STAGING_ROOT=$(mktemp -d "${output_dir}/.${bundle_name}.download.XXXXXX")
  RUNTIME_PREFIX="$RUNTIME_STAGING_ROOT/prefix"
  mkdir -p "$RUNTIME_PREFIX/${RUNTIME_LIB_DIR_RELATIVE}"
  cleanup_runtime_download() { rm -rf -- "$RUNTIME_STAGING_ROOT"; }
  trap cleanup_runtime_download EXIT

  log "target Ubuntu=${RUNTIME_UBUNTU_VERSION} architecture=${RUNTIME_PACKAGE_ARCHITECTURE}"
  if [[ "$RUNTIME_USE_INTEL_OFFICIAL" == 1 ]]; then
    log "using Intel official VAAPI packages: ${INTEL_GPU_REPOSITORY}"
  elif [[ "$RUNTIME_UBUNTU_VERSION" == "20.04" || "$RUNTIME_UBUNTU_VERSION" == "22.04" ||
    "$RUNTIME_USE_MODERN" == 1 ]]; then
    log "using modern prebuilt VAAPI packages: ${MODERN_VAAPI_REPOSITORY}"
  else
    log "using Ubuntu ${RUNTIME_UBUNTU_CODENAME} archive packages: ${UBUNTU_REPOSITORY}"
  fi

  for package_name in "${RUNTIME_PACKAGES[@]}"; do
    runtime_download_resolve_package "$package_name"
    package_paths+=("$(runtime_download_package "$package_name" "$PACKAGE_RECORD")")
    package_versions+=("$(runtime_download_package_field "$PACKAGE_RECORD" Version)")
    package_sha256s+=("$(runtime_download_package_field "$PACKAGE_RECORD" SHA256)")
    package_sources+=("${PACKAGE_SOURCE}/${PACKAGE_SUITE}/${PACKAGE_COMPONENT}")
  done
  for index in "${!RUNTIME_PACKAGES[@]}"; do
    runtime_download_extract_package "${RUNTIME_PACKAGES[$index]}" "${package_paths[$index]}"
  done

  runtime_download_verify_bundle
  cat > "$RUNTIME_PREFIX/manifest.txt" <<EOF
runtime_format=2
runtime_source=downloaded-deb
ubuntu_id=ubuntu
ubuntu_version=${RUNTIME_UBUNTU_VERSION}
architecture=${RUNTIME_PACKAGE_ARCHITECTURE}
EOF
  for index in "${!RUNTIME_PACKAGES[@]}"; do
    cat >> "$RUNTIME_PREFIX/manifest.txt" <<EOF
package_${RUNTIME_PACKAGES[$index]}_version=${package_versions[$index]}
package_${RUNTIME_PACKAGES[$index]}_sha256=${package_sha256s[$index]}
package_${RUNTIME_PACKAGES[$index]}_source=${package_sources[$index]}
EOF
  done
  (
    cd "$RUNTIME_PREFIX"
    find lib -type f -print0 | sort -z | xargs -0 -r sha256sum
  ) > "$RUNTIME_PREFIX/SHA256SUMS"

  rm -rf -- "$bundle_path"
  mv -- "$RUNTIME_PREFIX" "$bundle_path"
  log "created ${bundle_path}"
)

ensure_matching_runtime() {
  if resolve_runtime_bundle >/dev/null 2>&1; then
    return 0
  fi

  log "no matching private H.265 runtime found; downloading the bundle for the current Ubuntu release"
  if download_runtime_bundle "$RUNTIME_INSTALL_DIR" && resolve_runtime_bundle >/dev/null 2>&1; then
    log "installed matching private H.265 runtime: ${RUNTIME_INSTALL_DIR}"
    return 0
  fi
  warn "could not install the matching private H.265 runtime; installation will continue and --check will report the remaining issue"
  return 1
}

install_launcher() {
  local mode="$1"
  local requested_url="${2:-}"
  local url
  local script_path comment runtime_source runtime_bundle render_node driver
  local -a runtime_bundles=()
  if [[ -n "$requested_url" ]]; then
    url="$requested_url"
  else
    url=$(select_web_url "$DEFAULT_URL")
  fi
  script_path=$(readlink -f "$0")
  case "$mode" in
    wayland) comment="Lichtblick Web on Wayland with H.265 hardware decode" ;;
    x11) comment="Lichtblick Web on X11 with Intel H.265 hardware decode" ;;
    *) die "unsupported display mode: ${mode}" ;;
  esac

  mkdir -p "$INSTALL_DIR" "$DESKTOP_DIR" "$CONFIG_DIR"
  rm -f "$LEGACY_RUNTIME_DOWNLOADER_PATH"
  if [[ "$script_path" == "$INSTALL_PATH" ]]; then
    chmod 0755 "$INSTALL_PATH"
  else
    install -m 0755 "$script_path" "$INSTALL_PATH"
  fi
  runtime_source="$(dirname -- "$script_path")/../runtime"
  if [[ -d "$runtime_source" ]]; then
    while IFS= read -r -d '' runtime_bundle; do
      runtime_bundles+=("$runtime_bundle")
    done < <(find "$runtime_source" -mindepth 1 -maxdepth 1 -type d -name 'ubuntu-*' -print0)
    mkdir -p "$RUNTIME_INSTALL_DIR"
    cp -a "$runtime_source/." "$RUNTIME_INSTALL_DIR/"
    if ((${#runtime_bundles[@]} > 0)); then
      log "installed prebuilt H.265 runtime bundles: ${RUNTIME_INSTALL_DIR}"
    fi
  fi

  # Resolve and validate the runtime after copying repository bundles. A
  # downloaded Arrow Lake runtime must not be overwritten by the repository's
  # older fallback bundle.
  ensure_matching_runtime || true
  if render_node=$(find_render_node 2>/dev/null); then
    driver=$(driver_for_node "$render_node" || true)
    if [[ -n "$driver" ]]; then
      log "validating VAAPI before installing launcher: driver=${driver}, device=${render_node}"
      ensure_vaapi "$render_node" "$driver"
    fi
  else
    warn "no Intel/AMD DRM render node found during installation; run --check after connecting the target GPU"
  fi

  printf '%s\n' "$url" > "$CONFIG_PATH"
  if [[ -n "${LICHTBLICK_LIBVA_ROOT:-}" ]]; then
    printf '%s\n' "$LICHTBLICK_LIBVA_ROOT" > "$LIBVA_ROOT_CONFIG_PATH"
    log "saved private VAAPI prefix: ${LICHTBLICK_LIBVA_ROOT}"
  fi
  if [[ -n "${LICHTBLICK_H265_RUNTIME_DIR:-}" ]]; then
    printf '%s\n' "$LICHTBLICK_H265_RUNTIME_DIR" > "$RUNTIME_ROOT_CONFIG_PATH"
    log "saved private H.265 runtime root: ${LICHTBLICK_H265_RUNTIME_DIR}"
  fi

  cat > "$DESKTOP_PATH" <<EOF
[Desktop Entry]
Version=1.0
Name=Lichtblick Web (H.265)
Comment=${comment}
Exec=${INSTALL_PATH} --mode=${mode} --launch
Terminal=false
Type=Application
DBusActivatable=false
Icon=google-chrome
Categories=Network;WebBrowser;
StartupWMClass=Google-chrome
EOF
  # Keep the entry directly launchable by desktop file managers as well as
  # application menus. The mode is pinned above because the environment used
  # to install an entry can differ from the environment used to activate it.
  chmod 0755 "$DESKTOP_PATH"

  rm -f "$LEGACY_WAYLAND_DESKTOP"
  update-desktop-database "$DESKTOP_DIR" 2>/dev/null || true

  log "installed launcher: ${INSTALL_PATH}"
  log "installed desktop entry: ${DESKTOP_PATH}"
  log "display mode: ${mode}"
  log "configured URL: ${url}"
  log "start it from the application menu or run: ${INSTALL_PATH} --launch"
}

uninstall_launcher() {
  rm -f "$INSTALL_PATH" "$LEGACY_RUNTIME_DOWNLOADER_PATH" "$DESKTOP_PATH" "$LEGACY_WAYLAND_DESKTOP" "$CONFIG_PATH" \
    "$LIBVA_ROOT_CONFIG_PATH" "$RUNTIME_ROOT_CONFIG_PATH"
  update-desktop-database "$DESKTOP_DIR" 2>/dev/null || true
  log "removed H.265 launcher, desktop entry, and URL configuration"
}

usage() {
  cat <<EOF
Usage:
  $0                  install/update the launcher and application-menu icon
  $0 --install [URL] install/update the launcher and icon
  $0 --launch [URL]  launch Chrome with the detected display mode
  $0 --check         check Chrome, DRM render node, and VAAPI HEVC
  $0 --uninstall     remove the launcher and desktop entry
  $0 [URL]           launch Chrome with H.265 hardware decode

Options:
  --mode=x11|wayland force the display mode when no local graphical session can be detected
  --backend=vulkan|gl X11 backend; GL is the default

Environment:
  LICHTBLICK_WEB_URL       default URL used by the desktop entry
  LICHTBLICK_WEB_AUTO_DETECT=0  disable automatic selection of the two built-in IPs
  LICHTBLICK_LIBVA_ROOT    local VAAPI runtime prefix; saved when installing
  LICHTBLICK_H265_RUNTIME_DIR prebuilt runtime bundle root; saved when installing
  LICHTBLICK_CHROME_PROFILE Chrome profile directory
  LICHTBLICK_CHROME_CDP_PORT CDP port for the H.265 Chrome launcher (default: 9222)
  LICHTBLICK_CHROME_MODE   x11 or wayland
  LICHTBLICK_CHROME_DISABLE_GPU_DRIVER_BUG_WORKAROUNDS=1
                            disable Chrome GPU workarounds for diagnosis only
  LICHTBLICK_CHROME_MULTI_VAAPI=0
                            disable the multi-candidate VAAPI path for diagnosis only
  CHROME_RENDER_NODE_OVERRIDE optional Wayland DRM render node
  LICHTBLICK_CHROME_SKIP_VAAPI_CHECK=1 bypass the VAAPI check for diagnosis only
EOF
}

mode_override="${LICHTBLICK_CHROME_MODE:-}"
if [[ "${1:-}" == "--mode=x11" || "${1:-}" == "--mode=wayland" ]]; then
  mode_override="${1#*=}"
  shift
fi

case "${1:-}" in
  --help|-h)
    usage
    exit 0
    ;;
  --uninstall)
    uninstall_launcher
    exit 0
    ;;
esac

mode=$(detect_mode "$mode_override")
backend="${LICHTBLICK_CHROME_BACKEND:-$DEFAULT_BACKEND}"

case "${1:-}" in
  "")
    # GNOME may keep an older desktop entry cached after an update. Such an
    # activation can invoke this installed script without --launch. GIO marks
    # desktop-file activations explicitly, so treat that case as a launch
    # while preserving the no-argument install behavior in a terminal.
    if [[ -n "${GIO_LAUNCHED_DESKTOP_FILE:-}" ]]; then
      log "desktop entry activation did not pass --launch; starting Chrome"
      launch_chrome "" "$mode" "$backend"
    else
      install_launcher "$mode"
    fi
    ;;
  --install) install_launcher "$mode" "${2:-}" ;;
  --launch) launch_chrome "${2:-}" "$mode" "$backend" ;;
  --check) check_system "$mode" ;;
  --backend=vulkan|--backend=gl)
    [[ "$mode" == "x11" ]] || die "--backend is only supported in X11 mode"
    backend="${1#*=}"
    launch_chrome "${2:-}" "$mode" "$backend"
    ;;
  *) launch_chrome "$1" "$mode" "$backend" ;;
esac
