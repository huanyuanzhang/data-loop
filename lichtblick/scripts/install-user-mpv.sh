#!/usr/bin/env bash
set -u

log() {
  echo "[native-mpv] $*" >&2
}

fail() {
  log "$*"
  exit 1
}

if [ "$(uname -s)" != "Linux" ]; then
  exit 0
fi

case "$(uname -m)" in
  x86_64|amd64|aarch64|arm64) ;;
  *)
    log "unsupported architecture $(uname -m); cannot install a user-local MPV package"
    exit 1
    ;;
esac

command -v apt-get >/dev/null 2>&1 || fail "apt-get is not available; install mpv with the system package manager"
command -v dpkg-deb >/dev/null 2>&1 || fail "dpkg-deb is not available; install mpv with the system package manager"
command -v curl >/dev/null 2>&1 || fail "curl is not available; install mpv with the system package manager"

home_dir="${HOME:-}"
[ -n "${home_dir}" ] || fail "HOME is not set"
install_root="${LICHTBLICK_MPV_INSTALL_DIR:-${XDG_DATA_HOME:-${home_dir}/.local/share}/Dviz/mpv}"
mpv_path="${install_root}/usr/bin/mpv"

if [ -x "${mpv_path}" ]; then
  log "using existing user-local MPV at ${mpv_path}"
  exit 0
fi

if [ "${VERSION_CODENAME:-}" = "" ] && [ -f /etc/os-release ]; then
  # shellcheck disable=SC1091
  . /etc/os-release
fi
codename="${VERSION_CODENAME:-}"
[ -n "${codename}" ] || fail "cannot determine the Ubuntu release codename"

mkdir -p "${install_root}" || fail "cannot create ${install_root}"
lock_dir="${install_root}.lock"
if ! mkdir "${lock_dir}" 2>/dev/null; then
  log "another user-local MPV installation is already in progress"
  exit 0
fi
temp_root="$(mktemp -d "${TMPDIR:-/tmp}/dviz-user-mpv.XXXXXX")" || fail "cannot create temporary directory"
cleanup() {
  rm -rf "${temp_root}"
  rmdir "${lock_dir}" 2>/dev/null || true
}
trap cleanup EXIT

# Probe the public Ubuntu mirrors in parallel. The package is downloaded with
# apt's normal repository signature checks after the fastest reachable mirror
# has been selected; no company Nexus endpoint is used here.
mirror_urls=(
  "https://mirrors.tuna.tsinghua.edu.cn/ubuntu"
  "https://mirrors.ustc.edu.cn/ubuntu"
  "https://mirrors.aliyun.com/ubuntu"
  "https://mirrors.huaweicloud.com/ubuntu"
  "https://repo.huaweicloud.com/ubuntu"
  "https://mirrors.tencent.com/ubuntu"
  "https://mirrors.cloud.tencent.com/ubuntu"
  "https://mirrors.163.com/ubuntu"
  "https://mirrors.zju.edu.cn/ubuntu"
  "https://mirrors.bfsu.edu.cn/ubuntu"
  "https://mirror.sjtu.edu.cn/ubuntu"
  "https://mirrors.nju.edu.cn/ubuntu"
  "https://mirrors.pku.edu.cn/ubuntu"
  "https://mirrors.hust.edu.cn/ubuntu"
  "https://mirrors.jlu.edu.cn/ubuntu"
  "https://mirrors.sustech.edu.cn/ubuntu"
)
probe_dir="${temp_root}/probes"
mkdir -p "${probe_dir}"
probe_index=0
for mirror in "${mirror_urls[@]}"; do
  (
    result="$(curl -fsSL --connect-timeout 2 --max-time 6 -o /dev/null \
      -w '%{http_code} %{time_total}' "${mirror}/dists/${codename}/Release" 2>/dev/null || true)"
    code="${result%% *}"
    elapsed="${result#* }"
    if [ "${code}" = "200" ]; then
      printf '%s\t%s\n' "${elapsed}" "${mirror}" > "${probe_dir}/${probe_index}"
    fi
  ) &
  probe_index=$((probe_index + 1))
done
wait

mirror="$(sort -n "${probe_dir}"/* 2>/dev/null | head -n 1 | cut -f2- || true)"
[ -n "${mirror}" ] || fail "no public Ubuntu mirror is reachable; install mpv with the system package manager"
log "selected public Ubuntu mirror ${mirror}"

sources_file="${temp_root}/sources.list"
cat > "${sources_file}" <<EOF
deb [arch=$(dpkg --print-architecture)] ${mirror} ${codename} main restricted universe multiverse
EOF

mkdir -p "${temp_root}/lists/partial" "${temp_root}/archives/partial" "${temp_root}/download"
apt_options=(
  -o "Dir::Etc::sourcelist=${sources_file}"
  -o "Dir::Etc::sourceparts=-"
  -o "Dir::State::lists=${temp_root}/lists/"
  -o "Dir::Cache::archives=${temp_root}/archives/"
  -o "Dir::Cache::pkgcache="
  -o "Dir::Cache::srcpkgcache="
  -o Acquire::Languages=none
  -o Acquire::Retries=1
  -o APT::Sandbox::User=root
  -o Acquire::IndexTargets::deb::DEP-11::DefaultEnabled=false
  -o Acquire::IndexTargets::deb::DEP-11-icons::DefaultEnabled=false
  -o Acquire::IndexTargets::deb::Contents-deb::DefaultEnabled=false
)

log "refreshing package metadata from ${mirror}"
if ! apt-get "${apt_options[@]}" update >"${temp_root}/apt-update.log" 2>&1; then
  tail -n 12 "${temp_root}/apt-update.log" >&2 || true
  fail "unable to read package metadata from ${mirror}"
fi
if ! (cd "${temp_root}/download" && apt-get "${apt_options[@]}" download mpv >"${temp_root}/apt-download.log" 2>&1); then
  tail -n 12 "${temp_root}/apt-download.log" >&2 || true
  fail "unable to download mpv from ${mirror}"
fi

deb_file="$(find "${temp_root}/download" -maxdepth 1 -type f -name 'mpv_*.deb' -print -quit)"
[ -n "${deb_file}" ] || fail "apt did not provide an mpv package"

rm -rf "${install_root}/usr" "${install_root}/var" "${install_root}/etc"
dpkg-deb -x "${deb_file}" "${install_root}" || fail "unable to extract the downloaded mpv package"
[ -x "${mpv_path}" ] || fail "downloaded package did not contain /usr/bin/mpv"
if command -v ldd >/dev/null 2>&1; then
  missing_libraries="$(ldd "${mpv_path}" 2>/dev/null | grep 'not found' || true)"
  if [ -n "${missing_libraries}" ]; then
    rm -rf "${install_root}/usr" "${install_root}/var" "${install_root}/etc"
    fail "downloaded mpv has missing system libraries; using the system package is required"
  fi
fi

log "installed user-local MPV at ${mpv_path}"
