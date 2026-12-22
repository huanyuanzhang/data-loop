#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

APP_NAME="${DO_CLI_APP_NAME:-foxglove-studio}"
MATURITY="${DO_CLI_MATURITY:-prod}"
ARTIFACT_TYPE="${DO_CLI_ARTIFACT_TYPE:-full}"
OS_OVERRIDE="${DO_CLI_OS:-}"
BUILD_TYPE="${DO_CLI_BUILD_TYPE:-release}"
ARCH_OVERRIDE="${DO_CLI_ARCH:-}"
VERSION_OVERRIDE=""
DIST_DIR="${DO_CLI_DIST_DIR:-${PROJECT_DIR}/dist}"
DO_CLI_BIN="${DO_CLI_BIN:-do-cli}"
DO_CLI_CONFIG="${DO_CLI_CONFIG:-}"
KEEP_TAR=1
DRY_RUN=0
EXTRA_ARGS=()

usage() {
  cat <<'EOF'
用法:
  ./scripts/upload-artifact.sh [安装包路径] [选项]

说明:
  在本地 electron 打包完成后，自动完成「打 tar.gz 包 -> 上传制品库」。
  不传安装包路径时，会在 dist/ 目录自动查找最新的安装包（.deb/.rpm/.AppImage/.exe/.dmg/.pkg）。
  文件名需符合 <name>-<version>-<os>-<arch>.<ext>（如 dviz-1.25.5-linux-amd64.deb），
  脚本会自动解析版本号、系统、架构、文件名并补齐上传参数。

选项:
  --app-name <name>     上传的应用名，默认 foxglove-studio
  --maturity <level>    制品仓库 dev/test/stable/prod，默认 prod
  --artifact-type <t>   制品类型，默认 full
  --os <os>             查询过滤的系统，默认从文件名识别
  --build-type <type>   查询过滤的构建类型，默认 release
  --arch <arch>         架构，覆盖自动解析结果（x86_64/aarch64/agnostic）
  --version <ver>       版本号，覆盖自动解析结果
  --dist-dir <dir>      自动查找安装包的目录，默认 <项目>/dist
  --keep                保留生成的 .tar.gz（默认保留）
  --clean               上传成功后删除生成的 .tar.gz
  --dry-run             只打印将执行的命令，不真正打包/上传
  -c, --config <file>   指定 do-cli 配置文件
  -h, --help            显示帮助

其余未知参数会原样透传给 do-cli artifact upload，例如 --resume、--description xxx。

环境变量:
  DO_CLI_APP_NAME / DO_CLI_MATURITY / DO_CLI_ARTIFACT_TYPE /
  DO_CLI_OS / DO_CLI_BUILD_TYPE / DO_CLI_ARCH / DO_CLI_DIST_DIR /
  DO_CLI_BIN / DO_CLI_CONFIG

示例:
  ./scripts/upload-artifact.sh
  ./scripts/upload-artifact.sh ./dist/dviz-1.25.5-linux-amd64.deb --maturity dev
  ./scripts/upload-artifact.sh ./dist/dviz-1.25.5-linux-amd64.deb --app-name myapp --resume
EOF
}

log() { printf '[upload-artifact] %s\n' "$*"; }
die() { printf '[upload-artifact] 错误: %s\n' "$*" >&2; exit 1; }

POSITIONAL=()
while [ $# -gt 0 ]; do
  case "$1" in
    -h|--help) usage; exit 0 ;;
    --app-name) APP_NAME="${2:?--app-name 需要值}"; shift 2 ;;
    --app-name=*) APP_NAME="${1#*=}"; shift ;;
    --maturity) MATURITY="${2:?--maturity 需要值}"; shift 2 ;;
    --maturity=*) MATURITY="${1#*=}"; shift ;;
    --artifact-type) ARTIFACT_TYPE="${2:?--artifact-type 需要值}"; shift 2 ;;
    --artifact-type=*) ARTIFACT_TYPE="${1#*=}"; shift ;;
    --os) OS_OVERRIDE="${2:?--os 需要值}"; shift 2 ;;
    --os=*) OS_OVERRIDE="${1#*=}"; shift ;;
    --build-type) BUILD_TYPE="${2:?--build-type 需要值}"; shift 2 ;;
    --build-type=*) BUILD_TYPE="${1#*=}"; shift ;;
    --arch) ARCH_OVERRIDE="${2:?--arch 需要值}"; shift 2 ;;
    --arch=*) ARCH_OVERRIDE="${1#*=}"; shift ;;
    --version) VERSION_OVERRIDE="${2:?--version 需要值}"; shift 2 ;;
    --version=*) VERSION_OVERRIDE="${1#*=}"; shift ;;
    --dist-dir) DIST_DIR="${2:?--dist-dir 需要值}"; shift 2 ;;
    --dist-dir=*) DIST_DIR="${1#*=}"; shift ;;
    --keep) KEEP_TAR=1; shift ;;
    --clean) KEEP_TAR=0; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -c|--config) DO_CLI_CONFIG="${2:?--config 需要值}"; shift 2 ;;
    -c=*|--config=*) DO_CLI_CONFIG="${1#*=}"; shift ;;
    --) shift; EXTRA_ARGS+=("$@"); break ;;
    -*)
      EXTRA_ARGS+=("$1")
      if [ $# -gt 1 ] && [ "${2#-}" = "$2" ]; then
        EXTRA_ARGS+=("$2")
        shift
      fi
      shift
      ;;
    *) POSITIONAL+=("$1"); shift ;;
  esac
done

command -v "$DO_CLI_BIN" >/dev/null 2>&1 || die "找不到 do-cli 命令: $DO_CLI_BIN"

ARTIFACT="${POSITIONAL[0]:-}"
if [ -z "$ARTIFACT" ]; then
  [ -d "$DIST_DIR" ] || die "dist 目录不存在: $DIST_DIR"
  ARTIFACT="$(find "$DIST_DIR" -maxdepth 1 -type f \
    \( -name '*.deb' -o -name '*.rpm' -o -name '*.AppImage' -o -name '*.exe' -o -name '*.dmg' -o -name '*.pkg' \) \
    -printf '%T@ %p\n' 2>/dev/null | sort -nr | head -n1 | cut -d' ' -f2-)"
  [ -n "$ARTIFACT" ] || die "在 $DIST_DIR 中未找到安装包（可用 --dist-dir 指定或直接传入路径）"
  log "自动选择最新安装包: $ARTIFACT"
fi

[ -f "$ARTIFACT" ] || die "安装包不存在: $ARTIFACT"
ARTIFACT="$(cd "$(dirname "$ARTIFACT")" && pwd)/$(basename "$ARTIFACT")"
BASENAME="$(basename "$ARTIFACT")"

CORE="$BASENAME"
FILE_EXT=""
for ext in .tar.gz .tgz .tar .deb .rpm .AppImage .exe .dmg .pkg .snap .zip; do
  if [[ "$CORE" == *"$ext" ]]; then
    FILE_EXT="$ext"
    CORE="${CORE%$ext}"
    break
  fi
done

FILE_APP="" FILE_VERSION="" FILE_OS="" FILE_ARCH=""
if [[ "$CORE" =~ ^(.*)-([0-9]+\.[0-9]+\.[0-9]+(\.[0-9]+)?)-(linux|darwin|mac|macos|osx|win|win32|windows)-([A-Za-z0-9_]+)$ ]]; then
  FILE_APP="${BASH_REMATCH[1]}"
  FILE_VERSION="${BASH_REMATCH[2]}"
  FILE_OS="${BASH_REMATCH[4]}"
  FILE_ARCH="${BASH_REMATCH[5]}"
fi

VERSION="${VERSION_OVERRIDE:-$FILE_VERSION}"
[ -n "$VERSION" ] || die "无法从文件名 '$BASENAME' 解析版本号，请用 --version 指定（预期格式 <name>-<version>-<os>-<arch>.<ext>）"

if [ -n "$ARCH_OVERRIDE" ]; then
  ARCH="$ARCH_OVERRIDE"
elif [ -n "$FILE_ARCH" ]; then
  case "$FILE_ARCH" in
    amd64|x64|x86_64) ARCH="x86_64" ;;
    arm64|aarch64) ARCH="aarch64" ;;
    *) ARCH="$FILE_ARCH" ;;
  esac
else
  ARCH=""
fi

OS="${OS_OVERRIDE:-${FILE_OS:-linux}}"

if [[ "$FILE_EXT" == ".tar.gz" || "$FILE_EXT" == ".tgz" || "$FILE_EXT" == ".tar" ]]; then
  UPLOAD_FILE="$ARTIFACT"
  CREATED_TAR=0
else
  UPLOAD_FILE="${ARTIFACT}.tar.gz"
  CREATED_TAR=1
fi

log "应用: ${APP_NAME}  版本: ${VERSION}  架构: ${ARCH:-<未指定>}  仓库: ${MATURITY}"
log "文件名: ${BASENAME}  系统: ${OS}  构建类型: ${BUILD_TYPE}  制品类型: ${ARTIFACT_TYPE}  扩展名: ${FILE_EXT:-<无>}"

if [ "$CREATED_TAR" = "1" ]; then
  if [ -f "$UPLOAD_FILE" ]; then
    log "已存在打包文件，跳过打包: $UPLOAD_FILE"
  elif [ "$DRY_RUN" = "1" ]; then
    log "[dry-run] tar -zcvf \"$UPLOAD_FILE\" \"$ARTIFACT\""
  else
    log "打包: $(basename "$UPLOAD_FILE")"
    ( cd "$(dirname "$ARTIFACT")" && tar -zcvf "./$(basename "$UPLOAD_FILE")" "./$BASENAME" )
  fi
else
  log "文件已是归档格式，跳过打包"
fi

CMD=("$DO_CLI_BIN")
[ -n "$DO_CLI_CONFIG" ] && CMD+=(-c "$DO_CLI_CONFIG")
CMD+=(artifact upload "$UPLOAD_FILE" --app-name "$APP_NAME" --version "$VERSION" --maturity "$MATURITY")
[ -n "$ARCH" ] && CMD+=(--arch "$ARCH")
[ -n "$ARTIFACT_TYPE" ] && CMD+=(--artifact-type "$ARTIFACT_TYPE")
[ ${#EXTRA_ARGS[@]} -gt 0 ] && CMD+=("${EXTRA_ARGS[@]}")

if [ "$DRY_RUN" = "1" ]; then
  log "[dry-run] ${CMD[*]}"
  exit 0
fi

# do-cli 的本地制品仓库不允许相同制品重复上传。先按完整构建条件查询，
# 命中后删除该成熟度下的同名同版本制品，再执行上传。
LIST_CMD=("$DO_CLI_BIN")
[ -n "$DO_CLI_CONFIG" ] && LIST_CMD+=(-c "$DO_CLI_CONFIG")
LIST_CMD+=(artifact list "$APP_NAME" -m "$MATURITY" -V "$VERSION" -O "$OS" -a "$ARCH" -t "$BUILD_TYPE")

if EXISTING_ARTIFACTS="$("${LIST_CMD[@]}" 2>&1)"; then
  if printf '%s\n' "$EXISTING_ARTIFACTS" | grep -Fq "$VERSION"; then
    DELETE_TARGET="$(basename "$UPLOAD_FILE")"
    log "发现同名本地制品，删除后重新上传: ${DELETE_TARGET} (${MATURITY})"
    DELETE_CMD=("$DO_CLI_BIN")
    [ -n "$DO_CLI_CONFIG" ] && DELETE_CMD+=(-c "$DO_CLI_CONFIG")
    DELETE_CMD+=(artifact delete "$DELETE_TARGET" -m "$MATURITY" -f)
    "${DELETE_CMD[@]}"
  else
    log "未发现同版本本地制品，继续上传"
  fi
else
  die "查询已有制品失败:\n${EXISTING_ARTIFACTS}"
fi

log "上传中: ${UPLOAD_FILE}"
if "${CMD[@]}"; then
  :
else
  RC=$?
  log "上传失败（退出码 ${RC}）。若是网络中断，可加 --resume 断点续传重试。"
  exit "$RC"
fi

if [ "$CREATED_TAR" = "1" ] && [ "$KEEP_TAR" = "0" ]; then
  rm -f "$UPLOAD_FILE"
  log "已删除临时归档: $UPLOAD_FILE"
fi

log "完成: ${APP_NAME} ${VERSION} (${ARCH:-unknown}) -> ${MATURITY}"
