#!/usr/bin/env bash

# Download a private Intel VA-API runtime for the Ubuntu version where the
# Electron package is being installed. This script intentionally has no
# browser or desktop-launcher behavior.

set -Eeuo pipefail

readonly OUTPUT_ROOT="${LICHTBLICK_H265_RUNTIME_INSTALL_DIR:-${1:-}}"
readonly MODERN_REPOSITORY="${LICHTBLICK_MODERN_VAAPI_REPOSITORY:-https://ppa.launchpadcontent.net/savoury1/multimedia/ubuntu}"
readonly INTEL_GPU_REPOSITORY="${LICHTBLICK_INTEL_GPU_REPOSITORY:-https://repositories.intel.com/gpu/ubuntu}"
readonly UBUNTU_REPOSITORY="${LICHTBLICK_UBUNTU_REPOSITORY:-https://archive.ubuntu.com/ubuntu}"
readonly CACHE_ROOT="${XDG_CACHE_HOME:-${HOME}/.cache}/lichtblick/electron-vaapi-runtime-download"
readonly ARCHITECTURE="amd64"
readonly LIB_DIR="lib/x86_64-linux-gnu"
readonly MIN_ARROW_LAKE_MEDIA_DRIVER_VERSION="24.3.4"

log() {
  printf '[dviz-vaapi] %s\n' "$*"
}

die() {
  printf '[dviz-vaapi] error: %s\n' "$*" >&2
  exit 1
}

os_value() {
  local key="$1"
  sed -n "s/^${key}=//p" /etc/os-release 2>/dev/null | head -n 1 | tr -d '"'
}

download_file() {
  local url="$1"
  local destination="$2"
  local temporary
  mkdir -p "$(dirname -- "$destination")"
  temporary=$(mktemp "${destination}.tmp.XXXXXX")
  if command -v curl >/dev/null 2>&1; then
    curl --fail --location --silent --show-error --retry 3 \
      --connect-timeout 15 --max-time 900 --output "$temporary" "$url" || {
      rm -f -- "$temporary"
      die "failed to download ${url}"
    }
  elif command -v wget >/dev/null 2>&1; then
    wget --tries=3 --timeout=30 --output-document="$temporary" "$url" || {
      rm -f -- "$temporary"
      die "failed to download ${url}"
    }
  else
    die 'required command is missing: curl or wget'
  fi
  mv -- "$temporary" "$destination"
}

index_path() {
  printf '%s/%s-%s-%s-%s.Packages\n' "$CACHE_ROOT/indices" "$1" "$2" "$3" "$ARCHITECTURE"
}

index_url() {
  local source="$1"
  local suite="$2"
  local component="$3"
  local repository
  case "$source" in
    intel) repository="$INTEL_GPU_REPOSITORY" ;;
    modern) repository="$MODERN_REPOSITORY" ;;
    ubuntu) repository="$UBUNTU_REPOSITORY" ;;
    *) die "unsupported package source: ${source}" ;;
  esac
  printf '%s/dists/%s/%s/binary-%s/Packages.gz\n' \
    "${repository%/}" "$suite" "$component" "$ARCHITECTURE"
}

load_index() {
  local source="$1"
  local suite="$2"
  local component="$3"
  local index compressed temporary
  index=$(index_path "$source" "$suite" "$component")
  if [[ "${LICHTBLICK_H265_RUNTIME_REFRESH:-0}" != 1 && -s "$index" ]]; then
    printf '%s\n' "$index"
    return
  fi
  compressed="${index}.gz"
  temporary="${index}.tmp"
  log "downloading package index: ${source}/${suite}/${component}" >&2
  download_file "$(index_url "$source" "$suite" "$component")" "$compressed"
  gzip --decompress --stdout "$compressed" > "$temporary" || {
    rm -f -- "$compressed" "$temporary"
    die "invalid Packages.gz from ${source}/${suite}/${component}"
  }
  mv -- "$temporary" "$index"
  rm -f -- "$compressed"
  printf '%s\n' "$index"
}

package_record() {
  awk -v RS='' -v package_name="$2" \
    '$1 == "Package:" && $2 == package_name { print; exit }' "$1"
}

package_field() {
  awk -F': ' -v field="$2" '$1 == field { print substr($0, length(field) + 3); exit }' <<< "$1"
}

manifest_value() {
  local manifest="$1"
  local key="$2"
  awk -F= -v key="$key" '$1 == key { print substr($0, length(key) + 2); exit }' "$manifest"
}

has_arrow_lake_gpu() {
  local node
  for node in /sys/class/drm/renderD*/device; do
    if [[ -r "$node/vendor" && -r "$node/device" ]] &&
      [[ "$(cat "$node/vendor")" == 0x8086 && "$(cat "$node/device")" == 0x7d51 ]]; then
      return 0
    fi
  done
  return 1
}

bundle_supports_host_gpu() {
  local bundle="$1"
  local manifest driver_version

  has_arrow_lake_gpu || return 0
  manifest="$bundle/manifest.txt"
  [[ -r "$manifest" ]] || return 1
  driver_version=$(manifest_value "$manifest" media_driver_version)
  if [[ -z "$driver_version" ]]; then
    driver_version=$(manifest_value "$manifest" package_intel-media-va-driver-non-free_version)
  fi
  if [[ -z "$driver_version" ]]; then
    driver_version=$(manifest_value "$manifest" package_intel-media-driver-non-free_version)
  fi
  [[ -n "$driver_version" ]] &&
    dpkg --compare-versions "$driver_version" ge "$MIN_ARROW_LAKE_MEDIA_DRIVER_VERSION"
}

resolve_package() {
  local package_name="$1"
  local component index record candidate
  PACKAGE_SOURCE=''
  PACKAGE_SUITE=''
  PACKAGE_COMPONENT=''
  PACKAGE_RECORD=''

  if [[ "$USE_INTEL_OFFICIAL" == 1 ]]; then
    PACKAGE_SOURCE=intel
    PACKAGE_SUITE="$UBUNTU_CODENAME"
    PACKAGE_COMPONENT=unified
    index=$(load_index intel "$PACKAGE_SUITE" "$PACKAGE_COMPONENT")
    record=$(package_record "$index" "$package_name")
  elif [[ "$UBUNTU_VERSION" == 20.04 || "$UBUNTU_VERSION" == 22.04 || "$USE_MODERN" == 1 ]]; then
    PACKAGE_SOURCE=modern
    PACKAGE_SUITE="$UBUNTU_CODENAME"
    index=$(load_index modern "$PACKAGE_SUITE" main)
    local -a candidates=("$package_name")
    [[ "$package_name" == intel-media-va-driver-non-free ]] && candidates=(intel-media-driver-non-free intel-media-va-driver-non-free)
    [[ "$package_name" == libigdgmm12 ]] && candidates=(intel-gmmlib libigdgmm12)
    for candidate in "${candidates[@]}"; do
      record=$(package_record "$index" "$candidate")
      [[ -n "$record" ]] && break
    done
  else
    PACKAGE_SOURCE=ubuntu
    PACKAGE_SUITE="$UBUNTU_CODENAME"
    for component in main universe multiverse; do
      index=$(load_index ubuntu "$PACKAGE_SUITE" "$component")
      record=$(package_record "$index" "$package_name")
      [[ -n "$record" ]] && { PACKAGE_COMPONENT="$component"; break; }
    done
  fi
  [[ -n "${record:-}" ]] || die "package ${package_name} was not found for Ubuntu ${UBUNTU_VERSION}"
  PACKAGE_RECORD="$record"
}

download_package() {
  local package_name="$1"
  local filename version expected actual destination repository
  filename=$(package_field "$2" Filename)
  version=$(package_field "$2" Version)
  expected=$(package_field "$2" SHA256)
  [[ -n "$filename" && -n "$version" && "$expected" =~ ^[[:xdigit:]]{64}$ ]] || die "incomplete metadata for ${package_name}"
  case "$PACKAGE_SOURCE" in
    intel) repository="$INTEL_GPU_REPOSITORY" ;;
    modern) repository="$MODERN_REPOSITORY" ;;
    ubuntu) repository="$UBUNTU_REPOSITORY" ;;
  esac
  destination="$CACHE_ROOT/debs/${filename##*/}"
  if [[ -r "$destination" ]]; then
    actual=$(sha256sum "$destination" | awk '{print $1}')
    [[ "$actual" == "$expected" ]] || rm -f -- "$destination"
  fi
  [[ -r "$destination" ]] || download_file "${repository%/}/${filename}" "$destination"
  actual=$(sha256sum "$destination" | awk '{print $1}')
  [[ "$actual" == "$expected" ]] || die "SHA256 verification failed for ${destination}"
  log "using ${package_name} ${version}" >&2
  printf '%s\n' "$destination"
}

install_runtime() (
  local package_name index package_path extracted source_path media_driver_version
  local staging bundle
  local -a packages=(intel-media-va-driver-non-free libigdgmm12 libva2 libva-drm2 libva-x11-2)
  staging=$(mktemp -d "${OUTPUT_ROOT}/.ubuntu-${UBUNTU_VERSION}-${ARCHITECTURE}.XXXXXX")
  bundle="${OUTPUT_ROOT}/ubuntu-${UBUNTU_VERSION}-${ARCHITECTURE}"
  trap 'rm -rf -- "$staging"' EXIT
  mkdir -p "$staging/prefix/$LIB_DIR" "$CACHE_ROOT"

  for package_name in "${packages[@]}"; do
    resolve_package "$package_name"
    if [[ "$package_name" == intel-media-va-driver-non-free ]]; then
      media_driver_version=$(package_field "$PACKAGE_RECORD" Version)
      if [[ "$USE_MODERN" == 1 ]] &&
        ! dpkg --compare-versions "$media_driver_version" ge "$MIN_ARROW_LAKE_MEDIA_DRIVER_VERSION"; then
        die "resolved Intel media driver ${media_driver_version} is too old for Arrow Lake; need >= ${MIN_ARROW_LAKE_MEDIA_DRIVER_VERSION}"
      fi
    fi
    package_path=$(download_package "$package_name" "$PACKAGE_RECORD")
    extracted="$staging/extracted/$package_name"
    mkdir -p "$extracted"
    dpkg-deb --extract "$package_path" "$extracted"
    source_path="$extracted/usr/$LIB_DIR"
    [[ -d "$source_path" ]] || die "${package_name} contains no ${source_path}"
    cp -a "$source_path/." "$staging/prefix/$LIB_DIR/"
  done

  find "$staging/prefix/lib" -name iHD_drv_video.so -print -quit | grep -q . || die 'iHD_drv_video.so was not extracted'
  [[ -r "$staging/prefix/$LIB_DIR/libva.so.2" ]] || die 'libva.so.2 was not extracted'
  [[ -r "$staging/prefix/$LIB_DIR/libva-drm.so.2" ]] || die 'libva-drm.so.2 was not extracted'
  [[ -r "$staging/prefix/$LIB_DIR/libva-x11.so.2" ]] || die 'libva-x11.so.2 was not extracted'
  [[ -r "$staging/prefix/$LIB_DIR/libigdgmm.so.12" ]] || die 'libigdgmm.so.12 was not extracted'

  cat > "$staging/prefix/manifest.txt" <<EOF
runtime_format=2
runtime_source=downloaded-deb
ubuntu_id=ubuntu
ubuntu_version=${UBUNTU_VERSION}
architecture=${ARCHITECTURE}
media_driver_version=${media_driver_version}
EOF
  (cd "$staging/prefix" && find lib -type f -print0 | sort -z | xargs -0 -r sha256sum) > "$staging/prefix/SHA256SUMS"
  rm -rf -- "$bundle"
  mv "$staging/prefix" "$bundle"
  log "installed matching runtime: ${bundle}"
)

main() {
  [[ "$(id -u)" == 0 ]] || die 'this installer must run as root'
  [[ "$(uname -m)" == x86_64 ]] || die 'only amd64 is supported'
  [[ "$(os_value ID)" == ubuntu ]] || die "unsupported OS: $(os_value ID)"
  [[ -n "$OUTPUT_ROOT" ]] || die 'runtime output directory is not configured'
  UBUNTU_VERSION=$(os_value VERSION_ID)
  case "$UBUNTU_VERSION" in
    20.04) UBUNTU_CODENAME=focal; USE_MODERN=0; USE_INTEL_OFFICIAL=0 ;;
    22.04) UBUNTU_CODENAME=jammy; USE_MODERN=0; USE_INTEL_OFFICIAL=0 ;;
    24.04)
      UBUNTU_CODENAME=noble
      USE_MODERN=0
      USE_INTEL_OFFICIAL=0
      if has_arrow_lake_gpu; then
        USE_INTEL_OFFICIAL=1
        log "detected Intel Arrow Lake; using Intel's official Noble GPU repository"
      fi
      ;;
    *) die "unsupported Ubuntu version: ${UBUNTU_VERSION}" ;;
  esac
  mkdir -p "$OUTPUT_ROOT"
  bundle="$OUTPUT_ROOT/ubuntu-${UBUNTU_VERSION}-${ARCHITECTURE}"
  if [[ -r "$bundle/manifest.txt" &&
    -r "$bundle/$LIB_DIR/dri/iHD_drv_video.so" ]] &&
    bundle_supports_host_gpu "$bundle"; then
    log "matching runtime already exists"
    return
  fi
  if [[ -d "$bundle" ]] && has_arrow_lake_gpu; then
    log "replacing private VA-API runtime that predates Arrow Lake support"
  fi
  install_runtime
}

main "$@"
