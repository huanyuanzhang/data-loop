#!/usr/bin/env python3
"""按 2 秒从 BOS 前广相机 tar 抽帧，调用 Qwen3-VL-Embedding 写入 SelectDB。

只计算 image_vec。caption/tags/tags_text 留空，text_vec 写固定单位向量，供以后覆盖。
BOS 密钥从环境变量 BOS_ACCESS_KEY_ID / BOS_SECRET_ACCESS_KEY 读取，不写进仓库。
"""

import base64
import os
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pymysql
import pyarrow.parquet as pq
import requests
from baidubce.auth.bce_credentials import BceCredentials
from baidubce.bce_client_configuration import BceClientConfiguration
from baidubce.services.bos.bos_client import BosClient
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")

CST = timezone(timedelta(hours=8))
BUCKET = "adc-data-process-prod"
CLIP_ID = "clip_E2521_2220_20261204_20261204190855000_20261204190925000"
VEHICLE_ID = "E2521_2220"
CAMERA_DIR = "front_wide_camera"
CAMERA_VIEW = "front_wide"
CLIP_START = datetime(2026, 12, 4, 19, 8, 55, tzinfo=CST)
CLIP_END = datetime(2026, 12, 4, 19, 9, 25, tzinfo=CST)
INTERVAL_NS = 2_000_000_000
DIM = 1024
EMBED_URL = (
    "http://nlb-menvwinygx8x156gke.cn-wulanchabu.nlb.aliyuncsslb.com:8000"
    "/qwen3-vl-embedding-8b/embed/base64"
)
# 单条样例，读的是 viewer 缩略图。批量重刷请用 ingest_front_wide_day.py，
# 它取 clip_standardization/<批次>/parsed/camera/front_wide_camera/payload.tar。
OBJECT_PREFIX = (
    f"clips/l4/20261204/{VEHICLE_ID}/{CLIP_ID}/viewer/camera/{CAMERA_DIR}/"
)
WORK = Path("/tmp/knn_front_wide")


def bos_client() -> BosClient:
    return BosClient(
        BceClientConfiguration(
            credentials=BceCredentials(
                os.environ["BOS_ACCESS_KEY_ID"],
                os.environ["BOS_SECRET_ACCESS_KEY"],
            ),
            endpoint="bj.bcebos.com",
        )
    )


def download() -> None:
    WORK.mkdir(parents=True, exist_ok=True)
    client = bos_client()
    for name in ("index.parquet", "data.tar"):
        dest = WORK / name
        if dest.exists() and dest.stat().st_size > 0:
            continue
        client.get_object_to_file(BUCKET, OBJECT_PREFIX + name, str(dest))


def pick_every_two_seconds(rows: list[dict]) -> list[dict]:
    rows = sorted(rows, key=lambda r: int(r["effective_timestamp_ns"]))
    picked = [rows[0]]
    for row in rows[1:]:
        if int(row["effective_timestamp_ns"]) - int(picked[-1]["effective_timestamp_ns"]) >= INTERVAL_NS:
            picked.append(row)
    return picked


def jpeg_bytes(tar: bytes, row: dict) -> bytes:
    offset = int(row["payload_offset"])
    length = int(row["payload_length"])
    blob = tar[offset : offset + length]
    if blob[:2] != b"\xff\xd8":
        raise RuntimeError(f"frame {row['frame_id']} is not a JPEG")
    return blob


def embed(images: list[bytes]) -> list[list[float]]:
    payload = {
        "inputs": [
            {
                "image": "data:image/jpeg;base64," + base64.b64encode(image).decode("ascii"),
                "instruction": "Represent this front wide camera frame for retrieval.",
            }
            for image in images
        ],
        "normalize": True,
        "dimension": DIM,
    }
    last_error = None
    for attempt in range(8):
        try:
            resp = requests.post(EMBED_URL, json=payload, timeout=300)
        except requests.RequestException as exc:
            last_error = exc
            time.sleep(min(5 * (attempt + 1), 30))
            continue
        if resp.status_code == 503:
            last_error = RuntimeError(resp.text[:500])
            time.sleep(15)
            continue
        if resp.status_code != 200:
            raise RuntimeError(f"embed HTTP {resp.status_code}: {resp.text[:500]}")
        body = resp.json()
        vectors = body["embeddings"]
        if body.get("dimension") != DIM or len(vectors) != len(images):
            raise RuntimeError(f"unexpected embed response: dim={body.get('dimension')} n={len(vectors)}")
        for vec in vectors:
            if len(vec) != DIM:
                raise RuntimeError(f"vector length {len(vec)} != {DIM}")
        return vectors
    raise RuntimeError(f"embedding service unavailable: {last_error}")


def placeholder_text_vec() -> list[float]:
    vec = [0.0] * DIM
    vec[0] = 1.0
    return vec


def sql_vec(vec: list[float]) -> str:
    return "[" + ",".join(f"{x:.8f}" for x in vec) + "]"


def fmt_dt(ns: int) -> str:
    dt = datetime.fromtimestamp(ns / 1e9, tz=timezone.utc).astimezone(CST)
    return dt.strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]


def main() -> None:
    download()
    table = pq.read_table(WORK / "index.parquet").to_pandas()
    ok = table[table["parse_ok"]].to_dict("records")
    picked = pick_every_two_seconds(ok)
    tar = (WORK / "data.tar").read_bytes()
    images = [jpeg_bytes(tar, row) for row in picked]
    print(f"frames in index={len(ok)} sampled={len(picked)} jpeg_bytes={sum(len(x) for x in images)}")
    vectors = embed(images)
    text_vec = sql_vec(placeholder_text_vec())
    clip_start_ns = int(CLIP_START.timestamp() * 1e9)
    clip_uri = f"bos://{BUCKET}/clips/l4/20261204/{VEHICLE_ID}/{CLIP_ID}/"
    tar_uri = f"bos://{BUCKET}/{OBJECT_PREFIX}data.tar"

    conn = pymysql.connect(
        host=os.environ["SELECTDB_HOST"],
        port=int(os.environ.get("SELECTDB_PORT", "9030")),
        user=os.environ["SELECTDB_USER"],
        password=os.environ["SELECTDB_PASSWORD"],
        database=os.environ.get("SELECTDB_DATABASE", "test"),
        charset="utf8mb4",
        connect_timeout=20,
        read_timeout=120,
        autocommit=True,
    )
    cur = conn.cursor()
    inserted = 0
    for row, vec in zip(picked, vectors):
        frame_ns = int(row["effective_timestamp_ns"])
        frame_id = str(row["frame_id"])
        frame_uri = f"{tar_uri}#data/{frame_id}.jpg"
        offset_ms = int(round((frame_ns - clip_start_ns) / 1e6))
        sql = (
            "INSERT INTO dwd_mining_clip_frame_di VALUES ("
            f"'{fmt_dt(frame_ns)}', '{CLIP_ID}', '{CAMERA_VIEW}', '{frame_id}', "
            f"{offset_ms}, 'bos', '{frame_uri}', '{VEHICLE_ID}', "
            f"'{CLIP_START.strftime('%Y-%m-%d %H:%M:%S.000')}', "
            f"'{CLIP_END.strftime('%Y-%m-%d %H:%M:%S.000')}', "
            "'', "
            f"'{clip_uri}', "
            "0.00, false, false, 'qwen3-vl-emb-8b-1024d', "
            "[], '', '', '{}', "
            f"{sql_vec(vec)}, {text_vec})"
        )
        cur.execute(sql)
        inserted += 1
        print(f"inserted frame_id={frame_id} ts={fmt_dt(frame_ns)} offset_ms={offset_ms}")
    cur.close()
    conn.close()
    print(f"done inserted={inserted}")


if __name__ == "__main__":
    main()
