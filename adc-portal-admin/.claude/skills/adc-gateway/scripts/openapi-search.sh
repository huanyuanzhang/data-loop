#!/usr/bin/env bash
# openapi-search.sh — 从缓存的 OpenAPI Spec 中搜索接口
#
# 用法:
#   bash openapi-search.sh <keyword>            # 按关键词搜索
#   bash openapi-search.sh <keyword> --method GET  # 按方法过滤
#   bash openapi-search.sh <keyword> --group      # 按资源分组显示
#   bash openapi-search.sh --list-groups          # 列出所有资源分组
#
# 依赖: node (用于 JSON 解析)
# 注意: 请在 skill 根目录下执行此脚本，或确保 CWD 是 skill 根目录

set -euo pipefail

# 从 CWD 查找 openapi-spec.json（向上查找 3 层）
find_spec() {
  local dir="$PWD"
  for i in 1 2 3; do
    if [ -f "$dir/openapi-spec.json" ]; then
      echo "$dir/openapi-spec.json"
      return
    fi
    dir="$(dirname "$dir")"
  done
  echo ""
}

SPEC_FILE="$(find_spec)"

KEYWORD=""
FILTER_METHOD=""
GROUP_MODE=false

# 解析参数
while [ $# -gt 0 ]; do
  case "$1" in
    --method)
      FILTER_METHOD="${2:-}"
      shift 2
      ;;
    --group)
      GROUP_MODE=true
      shift
      ;;
    --list-groups)
      GROUP_MODE="list"
      shift
      ;;
    *)
      KEYWORD="$1"
      shift
      ;;
  esac
done

# 构建 Node.js 脚本（使用 CommonJS，通过 process.cwd() 定位 spec 文件）
run_node() {
  node -e "
    var fs = require('fs');
    var path = require('path');

    // 从 CWD 向上查找 spec 文件
    var specFile = '';
    var dir = process.cwd();
    for (var i = 0; i < 3; i++) {
      var candidate = path.join(dir, 'openapi-spec.json');
      try {
        fs.accessSync(candidate);
        specFile = candidate;
        break;
      } catch (e) {}
      dir = path.dirname(dir);
    }

    if (!specFile) {
      console.error('❌ 未找到 openapi-spec.json');
      console.error('   请在 skill 根目录 (.claude/skills/adc-gateway/) 下执行此脚本');
      console.error('   或先拉取: curl -s \"\${API_BASE}/system/v3/api-docs\" -o openapi-spec.json');
      process.exit(1);
    }

    var spec = JSON.parse(fs.readFileSync(specFile, 'utf-8'));
    var paths = spec.paths || {};
    $1
  "
}

if [ "$GROUP_MODE" = "list" ]; then
  run_node "
    var groups = {};
    Object.entries(paths).forEach(function(entry) {
      var p = entry[0];
      var ops = entry[1];
      var parts = p.split('/').filter(Boolean);
      var prefix = parts.slice(0, 2).join('/');
      var resource = parts[2] || 'root';
      var key = prefix + '/' + resource;
      if (!groups[key]) groups[key] = { count: 0 };
      groups[key].count += Object.keys(ops).length;
    });
    console.log('API 资源分组 (共 ' + Object.keys(groups).length + ' 个分组):\n');
    Object.entries(groups).sort().forEach(function(entry) {
      var key = entry[0];
      var g = entry[1];
      console.log('  ' + key.padEnd(42) + ' ' + String(g.count).padStart(3) + ' 个接口');
    });
  "
  exit 0
fi

if [ -z "$KEYWORD" ]; then
  echo "用法: bash $0 <keyword> [--group] [--method GET|POST|PUT|DELETE]"
  echo "       bash $0 --list-groups"
  echo ""
  echo "示例:"
  echo "  bash $0 user                    # 搜索包含 'user' 的接口"
  echo "  bash $0 '用户'                  # 搜索中文描述"
  echo "  bash $0 user --method POST      # 只搜 POST 接口"
  echo "  bash $0 user --group            # 按资源分组展示"
  echo "  bash $0 --list-groups           # 列出所有资源分组"
  exit 1
fi

# 搜索接口
run_node "
  var keyword = '${KEYWORD}'.toLowerCase();
  var filterMethod = '${FILTER_METHOD}'.toUpperCase() || null;
  var groupMode = ${GROUP_MODE};

  var results = [];
  Object.entries(paths).forEach(function(entry) {
    var p = entry[0];
    var ops = entry[1];
    Object.entries(ops).forEach(function(opEntry) {
      var method = opEntry[0];
      var op = opEntry[1];
      if (filterMethod && method.toUpperCase() !== filterMethod) return;
      var summary = (op.summary || '').toLowerCase();
      var tags = (op.tags || []).join(' ').toLowerCase();
      var desc = (op.description || '').toLowerCase();
      var searchText = [p.toLowerCase(), summary, tags, desc].join(' ');
      if (searchText.indexOf(keyword) !== -1) {
        results.push({
          method: method.toUpperCase(),
          path: p,
          summary: op.summary || '',
          tags: op.tags || [],
          description: (op.description || '').slice(0, 100),
          parameters: (op.parameters || []).map(function(param) {
            return { name: param.name, in: param.in, required: param.required || false, description: param.description || '' };
          })
        });
      }
    });
  });

  if (results.length === 0) {
    console.log('❌ 未找到匹配 \"${KEYWORD}\" 的接口');
    console.log('   提示: 尝试用英文关键词搜索，如 user、role、dept、config');
    console.log('   或使用 --list-groups 查看所有资源分组');
    process.exit(0);
  }

  if (groupMode) {
    var groups = {};
    results.forEach(function(r) {
      var parts = r.path.split('/').filter(Boolean);
      var group = parts.slice(0, 3).join('/');
      if (!groups[group]) groups[group] = [];
      groups[group].push(r);
    });
    console.log('搜索 \"${KEYWORD}\" 找到 ' + results.length + ' 个接口:\n');
    Object.entries(groups).sort().forEach(function(entry) {
      var group = entry[0];
      var items = entry[1];
      console.log('▸ ' + group + ' (' + items.length + ')');
      items.forEach(function(r) {
        console.log('    ' + r.method.padEnd(7) + r.path.padEnd(55) + (r.summary || ''));
      });
      console.log('');
    });
  } else {
    console.log('搜索 \"${KEYWORD}\" 找到 ' + results.length + ' 个接口:\n');
    results.forEach(function(r, i) {
      console.log('[' + (i + 1) + '] ' + r.method.padEnd(7) + r.path);
      if (r.summary) console.log('    摘要: ' + r.summary);
      if (r.tags.length) console.log('    分组: ' + r.tags.join(', '));
      if (r.parameters.length) {
        var required = r.parameters.filter(function(p) { return p.required; });
        var optional = r.parameters.filter(function(p) { return !p.required; });
        if (required.length) console.log('    必填参数: ' + required.map(function(p) { return p.name + ' (' + p.in + ')'; }).join(', '));
        if (optional.length) console.log('    可选参数: ' + optional.map(function(p) { return p.name + ' (' + p.in + ')'; }).join(', '));
      }
      console.log('');
    });
  }
"