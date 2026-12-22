#!/usr/bin/env bash
# dict-data.sh — 字典数据 CRUD 辅助脚本
#
# 用法:
#   bash dict-data.sh page     [json-filter]   # 分页查询
#   bash dict-data.sh type     <dictType>      # 按类型查询（不分页）
#   bash dict-data.sh get      <id>            # 查询详情
#   bash dict-data.sh create   <json-body>     # 新增
#   bash dict-data.sh update   <json-body>     # 修改（含 id）
#   bash dict-data.sh delete   <id>            # 删除
#   bash dict-data.sh delete-list <json-ids>   # 批量删除
#   bash dict-data.sh export   <dictType>      # 导出 Excel
#
# 环境变量: API_BASE, TOKEN

set -euo pipefail

API_BASE="${API_BASE:-https://adc-gw-test.deepway-inc.com/admin-api}"
TOKEN="${TOKEN:-}"
CONTENT_TYPE="application/json"

if [ -z "$TOKEN" ]; then
  echo "❌ 请先设置 TOKEN 环境变量"
  echo "    export TOKEN=\"your-token\""
  exit 1
fi

AUTH_HEADER="Authorization: Bearer ${TOKEN}"

CMD="${1:-}"
shift 2>/dev/null || true

case "$CMD" in
  page)
    FILTER="${1:-}"
    URL="${API_BASE}/system/dict-data/page?pageNo=1&pageSize=10"
    if [ -n "$FILTER" ]; then
      for key in dictType label status; do
        val=$(echo "$FILTER" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('$key',''))" 2>/dev/null || echo "")
        [ -n "$val" ] && URL="${URL}&${key}=${val}"
      done
    fi
    curl -s "$URL" -H "$AUTH_HEADER" | python3 -m json.tool
    ;;
  type)
    DICT_TYPE="${1:-}"
    if [ -z "$DICT_TYPE" ]; then echo "❌ 请提供字典类型标识（如 system_user_sex）"; exit 1; fi
    curl -s "${API_BASE}/system/dict-data/type?type=${DICT_TYPE}" \
      -H "$AUTH_HEADER" | python3 -m json.tool
    ;;
  get)
    ID="${1:-}"
    if [ -z "$ID" ]; then echo "❌ 请提供字典数据 ID"; exit 1; fi
    curl -s "${API_BASE}/system/dict-data/get?id=${ID}" \
      -H "$AUTH_HEADER" | python3 -m json.tool
    ;;
  create)
    BODY="${1:-}"
    if [ -z "$BODY" ]; then echo "❌ 请提供 JSON body"; exit 1; fi
    curl -s -X POST "${API_BASE}/system/dict-data/create" \
      -H "$AUTH_HEADER" \
      -H "Content-Type: $CONTENT_TYPE" \
      -d "$BODY" | python3 -m json.tool
    ;;
  update)
    BODY="${1:-}"
    if [ -z "$BODY" ]; then echo "❌ 请提供 JSON body（含 id）"; exit 1; fi
    curl -s -X PUT "${API_BASE}/system/dict-data/update" \
      -H "$AUTH_HEADER" \
      -H "Content-Type: $CONTENT_TYPE" \
      -d "$BODY" | python3 -m json.tool
    ;;
  delete)
    ID="${1:-}"
    if [ -z "$ID" ]; then echo "❌ 请提供字典数据 ID"; exit 1; fi
    curl -s -X DELETE "${API_BASE}/system/dict-data/delete?id=${ID}" \
      -H "$AUTH_HEADER" | python3 -m json.tool
    ;;
  delete-list)
    BODY="${1:-}"
    if [ -z "$BODY" ]; then echo "❌ 请提供 JSON body {\"ids\": \"1,2,3\"}"; exit 1; fi
    curl -s -X DELETE "${API_BASE}/system/dict-data/delete-list" \
      -H "$AUTH_HEADER" \
      -H "Content-Type: $CONTENT_TYPE" \
      -d "$BODY" | python3 -m json.tool
    ;;
  export)
    DICT_TYPE="${1:-}"
    URL="${API_BASE}/system/dict-data/export-excel?pageNo=1&pageSize=9999"
    [ -n "$DICT_TYPE" ] && URL="${URL}&dictType=${DICT_TYPE}"
    curl -s "$URL" \
      -H "$AUTH_HEADER" \
      -o "dict-data-export-$(date +%Y%m%d%H%M%S).xls"
    echo "✅ 已导出到 $(ls -t dict-data-export-*.xls 2>/dev/null | head -1)"
    ;;
  *)
    echo "用法: bash $0 <command> [args]"
    echo "命令: page, type, get, create, update, delete, delete-list, export"
    exit 1
    ;;
esac