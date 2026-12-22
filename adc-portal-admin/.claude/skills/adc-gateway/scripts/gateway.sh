#!/usr/bin/env bash
# gateway.sh — ADC 网关通用 API 调用脚本
#
# 用法:
#   bash gateway.sh GET    <path>                    # GET 请求
#   bash gateway.sh POST   <path> [json-body]        # POST 请求
#   bash gateway.sh PUT    <path> [json-body]        # PUT 请求
#   bash gateway.sh DELETE <path>                    # DELETE 请求
#   bash gateway.sh PATCH  <path> [json-body]        # PATCH 请求
#
# path 可以写完整路径 "/admin-api/system/user/page" 或省略前缀 "/system/user/page"
# 省略前缀时自动拼接 API_BASE
#
# 环境变量: API_BASE, TOKEN

set -euo pipefail

API_BASE="${API_BASE:-https://adc-gw-test.deepway-inc.com/admin-api}"
TOKEN="${TOKEN:-}"
CONTENT_TYPE="${CONTENT_TYPE:-application/json}"

if [ -z "$TOKEN" ]; then
  echo "❌ 请先设置 TOKEN 环境变量"
  echo "   export TOKEN=\"your-token\""
  echo ""
  echo "   Token 获取方式："
  echo "   1. 浏览器 DevTools → Application → Local Storage → Admin-Token"
  echo "   2. 或使用登录接口: curl -X POST ${API_BASE}/system/auth/login ..."
  exit 1
fi

AUTH_HEADER="Authorization: Bearer ${TOKEN}"

METHOD="${1:-}"
RAW_PATH="${2:-}"
BODY="${3:-}"

if [ -z "$METHOD" ] || [ -z "$RAW_PATH" ]; then
  echo "用法: bash $0 <METHOD> <path> [json-body]"
  echo ""
  echo "示例:"
  echo "  bash $0 GET    /system/user/page?pageNo=1&pageSize=10"
  echo "  bash $0 POST   /system/user/create '{\"username\":\"test\",\"nickname\":\"测试\"}'"
  echo "  bash $0 PUT    /system/user/update '{\"id\":1,\"nickname\":\"新昵称\"}'"
  echo "  bash $0 DELETE /system/user/delete?id=1"
  echo ""
  echo "当前 API_BASE: ${API_BASE}"
  echo "当前 TOKEN: ${TOKEN:+已设置 (${#TOKEN} 字符)}"
  exit 1
fi

# 如果 path 不以 /admin-api 开头，自动拼接
if [[ "$RAW_PATH" != /admin-api/* ]] && [[ "$RAW_PATH" != */admin-api/* ]]; then
  # 去掉 API_BASE 末尾的 /admin-api，确保不重复拼接
  BASE_NO_ADMIN="${API_BASE%/admin-api}"
  # 确保 path 以 / 开头
  if [[ "$RAW_PATH" != /* ]]; then
    RAW_PATH="/${RAW_PATH}"
  fi
  FULL_URL="${BASE_NO_ADMIN}${RAW_PATH}"
else
  # path 已包含 /admin-api 前缀，直接拼接
  BASE_NO_ADMIN="${API_BASE%/admin-api}"
  FULL_URL="${BASE_NO_ADMIN}${RAW_PATH}"
fi

# 执行请求
case "$METHOD" in
  GET)
    echo "→ GET ${FULL_URL}"
    HTTP_CODE=$(curl -s -w "\n%{http_code}" -X GET "$FULL_URL" \
      -H "$AUTH_HEADER" \
      -o /tmp/adc-gateway-response.txt)
    ;;

  POST)
    if [ -z "$BODY" ]; then
      echo "❌ POST 请求需要提供 JSON body"
      echo "   用法: bash $0 POST <path> '<json>'"
      exit 1
    fi
    echo "→ POST ${FULL_URL}"
    echo "  Body: ${BODY:0:200}${BODY:+(长度 ${#BODY} 字符)}"
    HTTP_CODE=$(curl -s -w "\n%{http_code}" -X POST "$FULL_URL" \
      -H "$AUTH_HEADER" \
      -H "Content-Type: $CONTENT_TYPE" \
      -d "$BODY" \
      -o /tmp/adc-gateway-response.txt)
    ;;

  PUT)
    if [ -z "$BODY" ]; then
      echo "❌ PUT 请求需要提供 JSON body"
      echo "   用法: bash $0 PUT <path> '<json>'"
      exit 1
    fi
    echo "→ PUT ${FULL_URL}"
    echo "  Body: ${BODY:0:200}${BODY:+(长度 ${#BODY} 字符)}"
    HTTP_CODE=$(curl -s -w "\n%{http_code}" -X PUT "$FULL_URL" \
      -H "$AUTH_HEADER" \
      -H "Content-Type: $CONTENT_TYPE" \
      -d "$BODY" \
      -o /tmp/adc-gateway-response.txt)
    ;;

  DELETE)
    echo "→ DELETE ${FULL_URL}"
    HTTP_CODE=$(curl -s -w "\n%{http_code}" -X DELETE "$FULL_URL" \
      -H "$AUTH_HEADER" \
      -o /tmp/adc-gateway-response.txt)
    ;;

  PATCH)
    if [ -z "$BODY" ]; then
      echo "❌ PATCH 请求需要提供 JSON body"
      echo "   用法: bash $0 PATCH <path> '<json>'"
      exit 1
    fi
    echo "→ PATCH ${FULL_URL}"
    echo "  Body: ${BODY:0:200}${BODY:+(长度 ${#BODY} 字符)}"
    HTTP_CODE=$(curl -s -w "\n%{http_code}" -X PATCH "$FULL_URL" \
      -H "$AUTH_HEADER" \
      -H "Content-Type: $CONTENT_TYPE" \
      -d "$BODY" \
      -o /tmp/adc-gateway-response.txt)
    ;;

  *)
    echo "❌ 不支持的 HTTP 方法: $METHOD"
    echo "   支持: GET, POST, PUT, DELETE, PATCH"
    exit 1
    ;;
esac

# 输出结果
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "HTTP Status: ${HTTP_CODE}"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

# 尝试用 node 格式化 JSON 输出
if command -v node &>/dev/null; then
  RESPONSE=$(cat /tmp/adc-gateway-response.txt)
  echo "$RESPONSE" | node -e "
    const chunks = [];
    process.stdin.on('data', d => chunks.push(d));
    process.stdin.on('end', () => {
      try {
        const data = JSON.parse(Buffer.concat(chunks).toString());
        console.log(JSON.stringify(data, null, 2));
        // 提示常见错误
        if (data.code === 401) {
          console.error('\n⚠️  Token 无效或已过期，请重新获取 Token');
        } else if (data.code === 403) {
          console.error('\n⚠️  权限不足，请检查是否有对应权限标识');
        } else if (data.code === 400) {
          console.error('\n⚠️  请求参数有误: ' + (data.msg || ''));
        }
      } catch {
        // 不是 JSON，直接输出原文
        console.log(Buffer.concat(chunks).toString());
      }
    });
  " 2>&1
else
  cat /tmp/adc-gateway-response.txt
fi

# 清理临时文件
rm -f /tmp/adc-gateway-response.txt