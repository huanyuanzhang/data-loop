#!/usr/bin/env bash
set -euo pipefail

# 一键将当前环境中已有的 SelectDB / 本地 Milvus / Qwen3-VL-Embedding-8B / BOS 登记到挖掘平台
API_BASE="${API_BASE:-http://127.0.0.1:18090/api}"
ENV_FILE="${ENV_FILE:-$(cd "$(dirname "$0")/../.." && pwd)/.env}"

if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

echo "==> 1. 注册 Embedding 模型：qwen3-vl-emb-8b-1024d"
MODEL_ID=$(curl -sS -X POST "$API_BASE/config/embedding-models" \
  -H 'Content-Type: application/json' \
  -d '{
    "code": "qwen3-vl-emb-8b-1024d",
    "name": "Qwen3-VL-Embedding-8B (1024d)",
    "providerType": "QWEN3_VL_HTTP",
    "endpointUrl": "http://nlb-menvwinygx8x156gke.cn-wulanchabu.nlb.aliyuncsslb.com:8000/qwen3-vl-embedding-8b",
    "modelName": "qwen3-vl-embedding-8b",
    "modalities": "MULTIMODAL",
    "dimension": 1024,
    "normalize": true,
    "defaultTextInstruction": "Retrieve front wide driving camera frames matching this scene description.",
    "defaultImageInstruction": "Represent this front wide camera frame for retrieval.",
    "timeoutMs": 60000
  }' | python3 -c 'import sys,json; d=json.load(sys.stdin); print(d.get("data",{}).get("id",""))')
echo "    model id=${MODEL_ID:-already-exists}"

if [[ -n "${BOS_ACCESS_KEY_ID:-}" && -n "${BOS_SECRET_ACCESS_KEY:-}" ]]; then
  echo "==> 2. 注册 BOS 对象存储：bos-prod"
  STORAGE_ID=$(curl -sS -X POST "$API_BASE/config/storages" \
    -H 'Content-Type: application/json' \
    -d "{
      \"code\": \"bos-prod\",
      \"name\": \"百度云 BOS 路采生产桶\",
      \"storageType\": \"BOS\",
      \"endpoint\": \"bj.bcebos.com\",
      \"defaultBucket\": \"adc-data-process-prod\",
      \"accessKey\": \"${BOS_ACCESS_KEY_ID}\",
      \"secretKey\": \"${BOS_SECRET_ACCESS_KEY}\"
    }" | python3 -c 'import sys,json; d=json.load(sys.stdin); print(d.get("data",{}).get("id",""))')
  echo "    storage id=${STORAGE_ID:-already-exists}"
fi

if [[ -n "${SELECTDB_HOST:-}" && -n "${SELECTDB_USER:-}" ]]; then
  echo "==> 3. 注册 SelectDB 数据源：selectdb-main"
  DS_ID=$(curl -sS -X POST "$API_BASE/config/datasources" \
    -H 'Content-Type: application/json' \
    -d "{
      \"code\": \"selectdb-main\",
      \"name\": \"SelectDB 智驾挖掘库\",
      \"engineType\": \"SELECTDB\",
      \"host\": \"${SELECTDB_HOST}\",
      \"port\": ${SELECTDB_PORT:-9030},
      \"databaseName\": \"${SELECTDB_DATABASE:-test}\",
      \"username\": \"${SELECTDB_USER}\",
      \"password\": \"${SELECTDB_PASSWORD:-}\"
    }" | python3 -c 'import sys,json; d=json.load(sys.stdin); print(d.get("data",{}).get("id",""))')
  echo "    selectdb datasource id=${DS_ID:-already-exists}"

  if [[ -n "${DS_ID:-}" && -n "${MODEL_ID:-}" ]]; then
    echo "==> 4. 绑定 SelectDB 检索索引：selectdb-front-wide-qwen3"
    STORAGE_FIELD=""
    if [[ -n "${STORAGE_ID:-}" ]]; then
      STORAGE_FIELD="\"storageId\": ${STORAGE_ID},"
    fi
    curl -sS -X POST "$API_BASE/config/indexes" \
      -H 'Content-Type: application/json' \
      -d "{
        \"code\": \"selectdb-front-wide-qwen3\",
        \"name\": \"前广主摄 · SelectDB (Qwen3-VL 1024d)\",
        \"datasourceId\": ${DS_ID},
        \"collectionOrTable\": \"dwd_mining_clip_frame_di\",
        \"embeddingVerFilter\": \"qwen3-vl-emb-8b-1024d\",
        \"imageEmbeddingModelId\": ${MODEL_ID},
        ${STORAGE_FIELD}
        \"description\": \"绑定 dwd_mining_clip_frame_di 真实路采前广帧\"
      }" >/dev/null
  fi
fi

echo "==> 5. 注册本地 Milvus 数据源：milvus-local"
curl -sS -X POST "$API_BASE/config/datasources" \
  -H 'Content-Type: application/json' \
  -d '{
    "code": "milvus-local",
    "name": "本地 Milvus 2.6 Standalone",
    "engineType": "MILVUS",
    "host": "127.0.0.1",
    "port": 19530,
    "databaseName": "default"
  }' >/dev/null || true

echo "Done!"
