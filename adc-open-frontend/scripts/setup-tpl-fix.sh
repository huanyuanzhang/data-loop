#!/bin/bash
# 下载 npm tarball 并提取 .tpl 模板内容到 JSON
# 用于 prepare 脚本，确保 .tpl 模板内容正确

set -e

TARBALL_DIR="/tmp/umi-tpl-fix"
PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# 创建临时目录
mkdir -p "$TARBALL_DIR"

# 下载 tarballs（如果不存在）
if [ ! -f "$TARBALL_DIR/plugins.tgz" ]; then
  echo "Downloading @umijs/plugins tarball..."
  curl -sL "https://registry.npmjs.org/@umijs/plugins/-/plugins-4.7.16.tgz" -o "$TARBALL_DIR/plugins.tgz"
fi

if [ ! -f "$TARBALL_DIR/preset-umi.tgz" ]; then
  echo "Downloading @umijs/preset-umi tarball..."
  curl -sL "https://registry.npmjs.org/@umijs/preset-umi/-/preset-umi-4.7.16.tgz" -o "$TARBALL_DIR/preset-umi.tgz"
fi

# 运行 Python 提取脚本
echo "Extracting .tpl templates to JSON..."
python3 "$PROJECT_ROOT/scripts/extract-tpl-to-json.py"

echo "Template setup complete."
