#!/usr/bin/env bash

set -euo pipefail

# Prepare the local toolchain required by the Capacitor Android build.
# The command-line tools are downloaded from Google's official distribution
# when sdkmanager is not already available.

readonly ANDROID_API_LEVEL="36"
readonly ANDROID_BUILD_TOOLS_VERSION="36.0.0"
readonly ANDROID_CMDLINE_TOOLS_VERSION="${ANDROID_CMDLINE_TOOLS_VERSION:-15859902}"
readonly ANDROID_CMDLINE_TOOLS_SHA256="${ANDROID_CMDLINE_TOOLS_SHA256:-4e4c464f145a7512b57d088ac6c278c03c9eea610886b35a5e0804e74eedf583}"
readonly PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
readonly ANDROID_PROJECT_DIR="${PROJECT_ROOT}/android"

log() {
  printf '[android:setup] %s\n' "$*"
}

fail() {
  printf '[android:setup] ERROR: %s\n' "$*" >&2
  exit 1
}

find_sdk_root() {
  local candidate
  local candidates=(
    "${ANDROID_HOME:-}"
    "${ANDROID_SDK_ROOT:-}"
    "${HOME}/Android/Sdk"
    "${HOME}/Android/sdk"
    "${HOME}/Library/Android/sdk"
    "/usr/lib/android-sdk"
  )

  for candidate in "${candidates[@]}"; do
    if [[ -n "${candidate}" && -d "${candidate}" ]] && find_sdkmanager "${candidate}" >/dev/null 2>&1; then
      printf '%s\n' "${candidate}"
      return 0
    fi
  done

  return 1
}

find_sdkmanager() {
  local sdk_root="${1:-}"
  local candidate
  local candidates=(
    "${ANDROID_SDKMANAGER:-}"
    "${sdk_root}/cmdline-tools/latest/bin/sdkmanager"
    "${sdk_root}/cmdline-tools/bin/sdkmanager"
    "${sdk_root}/tools/bin/sdkmanager"
  )

  for candidate in "${candidates[@]}"; do
    if [[ -x "${candidate}" ]]; then
      printf '%s\n' "${candidate}"
      return 0
    fi
  done

  if command -v sdkmanager >/dev/null 2>&1; then
    command -v sdkmanager
    return 0
  fi

  return 1
}

ensure_download_tools() {
  if command -v curl >/dev/null 2>&1 && command -v unzip >/dev/null 2>&1; then
    return 0
  fi

  if command -v apt-get >/dev/null 2>&1; then
    log "Installing curl and unzip with apt."
    sudo apt-get update
    sudo apt-get install -y curl unzip
  elif command -v brew >/dev/null 2>&1; then
    command -v curl >/dev/null 2>&1 || brew install curl
    command -v unzip >/dev/null 2>&1 || brew install unzip
  else
    fail "curl and unzip are required to install Android Command-line Tools."
  fi
}

install_cmdline_tools() {
  local sdk_root="$1"
  local tools_dir="${sdk_root}/cmdline-tools/latest"
  local archive_dir archive_path download_url

  [[ -x "${tools_dir}/bin/sdkmanager" ]] && return 0
  ensure_download_tools

  if [[ ! -w "${sdk_root}" ]]; then
    sdk_root="${HOME}/Android/Sdk"
    tools_dir="${sdk_root}/cmdline-tools/latest"
  fi

  mkdir -p "${sdk_root}/cmdline-tools"
  [[ ! -e "${tools_dir}" ]] || fail "Android Command-line Tools directory exists but sdkmanager is unavailable: ${tools_dir}"

  archive_dir="$(mktemp -d "${TMPDIR:-/tmp}/lichtblick-android-tools.XXXXXX")"
  trap 'rm -rf "${archive_dir}"' RETURN
  archive_path="${archive_dir}/commandlinetools-linux.zip"
  download_url="https://dl.google.com/android/repository/commandlinetools-linux-${ANDROID_CMDLINE_TOOLS_VERSION}_latest.zip"

  log "Downloading Android Command-line Tools ${ANDROID_CMDLINE_TOOLS_VERSION}."
  curl -fL --retry 3 --connect-timeout 15 -o "${archive_path}" "${download_url}"
  printf '%s  %s\n' "${ANDROID_CMDLINE_TOOLS_SHA256}" "${archive_path}" | sha256sum -c -
  unzip -q "${archive_path}" -d "${archive_dir}"
  mv "${archive_dir}/cmdline-tools" "${tools_dir}"
  trap - RETURN
  rm -rf "${archive_dir}"
}

persist_shell_environment() {
  local shell_name="${SHELL##*/}"
  local config_file
  local sdk_root="$1"
  local temp_file

  case "${shell_name}" in
    zsh) config_file="${HOME}/.zshrc" ;;
    bash) config_file="${HOME}/.bashrc" ;;
    *) config_file="${HOME}/.profile" ;;
  esac

  touch "${config_file}"
  temp_file="$(mktemp "${config_file}.android.XXXXXX")"
  awk -v sdk_root="${sdk_root}" '
    BEGIN {
      start = "# >>> lichtblick android sdk >>>"
      finish = "# <<< lichtblick android sdk <<<"
    }
    $0 == start {
      found = 1
      print start
      print "export ANDROID_HOME=\"" sdk_root "\""
      print "export ANDROID_SDK_ROOT=\"$ANDROID_HOME\""
      print "export PATH=\"$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH\""
      skip = 1
      next
    }
    $0 == finish { print finish; skip = 0; next }
    !skip { print }
    END {
      if (!found) {
        print ""
        print start
        print "export ANDROID_HOME=\"" sdk_root "\""
        print "export ANDROID_SDK_ROOT=\"$ANDROID_HOME\""
        print "export PATH=\"$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH\""
        print finish
      }
    }
  ' "${config_file}" > "${temp_file}"
  mv "${temp_file}" "${config_file}"
  log "Saved Android environment to ${config_file}. Open a new shell or run: source ${config_file}"
}

ensure_java() {
  if ! command -v java >/dev/null 2>&1; then
    if command -v apt-get >/dev/null 2>&1; then
      log "Java not found; installing OpenJDK 21 with apt."
      sudo apt-get update
      sudo apt-get install -y openjdk-21-jdk
    elif command -v brew >/dev/null 2>&1; then
      log "Java not found; installing OpenJDK 21 with Homebrew."
      brew install openjdk@21
    else
      fail "Java 21 is required. Install JDK 21 and set JAVA_HOME before rerunning."
    fi
  fi

  local java_major
  java_major="$(java -version 2>&1 | sed -nE 's/.*version "([0-9]+).*/\1/p' | head -1)"
  if [[ "${java_major}" != "21" ]]; then
    fail "Java 21 is required, but java reports major version '${java_major:-unknown}'."
  fi

  if [[ -z "${JAVA_HOME:-}" ]]; then
    local java_bin java_real
    java_bin="$(command -v java)"
    java_real="$(readlink -f "${java_bin}" 2>/dev/null || true)"
    if [[ "${java_real}" == */bin/java ]]; then
      export JAVA_HOME="${java_real%/bin/java}"
    fi
  fi

  log "Using Java ${java_major}${JAVA_HOME:+ at ${JAVA_HOME}}."
}

main() {
  ensure_java

  local sdk_root
  sdk_root="$(find_sdk_root || true)"
  if [[ -z "${sdk_root}" ]]; then
    sdk_root="${HOME}/Android/Sdk"
    mkdir -p "${sdk_root}"
    install_cmdline_tools "${sdk_root}"
  fi

  local sdkmanager_path
  sdkmanager_path="$(find_sdkmanager "${sdk_root}" || true)"
  if [[ -z "${sdkmanager_path}" ]]; then
    install_cmdline_tools "${sdk_root}"
    sdkmanager_path="$(find_sdkmanager "${sdk_root}" || true)"
  fi
  [[ -n "${sdkmanager_path}" ]] || fail "Unable to install sdkmanager under ${sdk_root}."

  export ANDROID_HOME="${sdk_root}"
  export ANDROID_SDK_ROOT="${sdk_root}"

  log "Installing Android SDK packages for API ${ANDROID_API_LEVEL}."
  yes | "${sdkmanager_path}" --licenses >/dev/null || true
  "${sdkmanager_path}" \
    "platform-tools" \
    "platforms;android-${ANDROID_API_LEVEL}" \
    "build-tools;${ANDROID_BUILD_TOOLS_VERSION}"

  printf 'sdk.dir=%s\n' "${sdk_root}" > "${ANDROID_PROJECT_DIR}/local.properties"
  persist_shell_environment "${sdk_root}"
  log "Wrote ${ANDROID_PROJECT_DIR}/local.properties."
  log "Android dependencies are ready. Run: yarn android:build"
}

main "$@"
