#!/usr/bin/env python3
"""按标注清单里的 clip 地址，把前广原图的图像向量和中文描述写入 SelectDB。

清单示例：
  bos://adc-data-asset-prod/datasets/DS-CLIP-ANNOTATION-20261209151056/v1/items.parquet

每一行的 storage_uri 指向 adc-data-process-prod 上的 clip 目录。帧图取
clip_standardization/<最新批次>/parsed/camera/front_wide_camera/payload.tar，
按 2 秒抽帧。已经入库的 clip 会跳过。

向量请求按张图并行发出，同时在飞的请求数默认 16，对应 8 个副本、每副本 2 个在途。
"""

import argparse
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import pymysql
import pyarrow.parquet as pq

from caption_front_wide import load_bos_env
from ingest_front_wide_day import (
    BUCKET,
    EMBED_INFLIGHT,
    bos_client,
    existing_clips,
    process_clip,
    wait_until_embed_ready,
)

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_URI = "bos://adc-data-asset-prod/datasets/DS-CLIP-ANNOTATION-20261209151056/v1/items.parquet"
LOCAL_PARQUET = Path("/tmp/ds_clip_annotation_items.parquet")


def parse_bos(uri: str) -> tuple[str, str]:
    text = uri.strip()
    if text.startswith("bos://"):
        rest = text[len("bos://") :]
    elif text.startswith("bos:/"):
        rest = text[len("bos:/") :]
    else:
        raise ValueError(f"不是 BOS 地址: {uri}")
    bucket, key = rest.split("/", 1)
    return bucket, key


def clip_prefix(uri: str) -> str:
    bucket, key = parse_bos(uri)
    if bucket != BUCKET:
        raise ValueError(f"clip 不在 {BUCKET}: {uri}")
    return key if key.endswith("/") else key + "/"


def ensure_parquet(client, uri: str) -> Path:
    if LOCAL_PARQUET.exists() and LOCAL_PARQUET.stat().st_size > 0 and uri == DEFAULT_URI:
        return LOCAL_PARQUET
    bucket, key = parse_bos(uri)
    client.get_object_to_file(bucket, key, str(LOCAL_PARQUET))
    return LOCAL_PARQUET


def connect():
    last_error = None
    for attempt in range(5):
        try:
            return pymysql.connect(
                host=os.environ["SELECTDB_HOST"],
                port=int(os.environ.get("SELECTDB_PORT", "9030")),
                user=os.environ["SELECTDB_USER"],
                password=os.environ["SELECTDB_PASSWORD"],
                database=os.environ.get("SELECTDB_DATABASE", "test"),
                charset="utf8mb4",
                connect_timeout=60,
                read_timeout=180,
                autocommit=True,
            )
        except pymysql.err.OperationalError as exc:
            last_error = exc
            time.sleep(min(30, 2**attempt))
    raise last_error


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--items", default=DEFAULT_URI)
    parser.add_argument("--limit", type=int, default=0, help="只处理前 N 段，0 表示全部")
    parser.add_argument("--workers", type=int, default=8, help="同时处理的 clip 数")
    args = parser.parse_args()
    load_bos_env()
    client = bos_client()

    frame = pq.read_table(ensure_parquet(client, args.items)).to_pandas()
    prefixes = [clip_prefix(str(uri)) for uri in frame["storage_uri"].tolist()]
    if args.limit > 0:
        prefixes = prefixes[: args.limit]
    done = None
    for attempt in range(5):
        try:
            done = existing_clips()
            break
        except pymysql.err.OperationalError as exc:
            print(f"selectdb not ready, retrying: {exc}", flush=True)
            time.sleep(min(30, 2**attempt))
    if done is None:
        raise SystemExit("selectdb unavailable")
    total = len(prefixes)
    print(f"items={total} already={sum(p.rstrip('/').split('/')[-1] in done for p in prefixes)}", flush=True)
    summary = {"skipped": 0, "inserted": 0, "missing": 0, "empty": 0, "failed": 0}
    failures = []
    lock = threading.Lock()
    pending = []
    for index, prefix in enumerate(prefixes, start=1):
        clip_id = prefix.rstrip("/").split("/")[-1]
        if clip_id in done:
            summary["skipped"] += 1
            print(f"[{index}/{total}] skip existing {clip_id}", flush=True)
            continue
        pending.append((index, prefix, clip_id))
    print(
        f"pending={len(pending)} clip_workers={max(1, args.workers)} embed_inflight={EMBED_INFLIGHT}",
        flush=True,
    )
    if not pending:
        print("done skipped=" + str(summary["skipped"]) + " inserted_clips=0 missing=0 empty=0 failed=0", flush=True)
        return
    wait_until_embed_ready(timeout_s=6 * 3600)

    def run_one(index: int, prefix: str, clip_id: str) -> None:
        print(f"[{index}/{total}] process {clip_id}", flush=True)
        for attempt in range(4):
            conn = None
            cur = None
            try:
                conn = connect()
                cur = conn.cursor()
                status = process_clip(bos_client(), cur, prefix)
            except Exception as exc:
                text = str(exc)
                embed_down = "embedding service unavailable" in text or "embed HTTP 503" in text
                if embed_down and attempt < 3:
                    print(f"embed down, retry {clip_id}: {exc}", flush=True)
                    try:
                        wait_until_embed_ready(timeout_s=3600)
                    except RuntimeError as wait_exc:
                        with lock:
                            summary["failed"] += 1
                            failures.append(f"{clip_id}: {wait_exc}")
                        print(f"failed {clip_id}: {wait_exc}", flush=True)
                        return
                    continue
                with lock:
                    summary["failed"] += 1
                    failures.append(f"{clip_id}: {exc}")
                print(f"failed {clip_id}: {exc}", flush=True)
                return
            finally:
                if cur is not None:
                    cur.close()
                if conn is not None:
                    conn.close()
            with lock:
                summary[status] += 1
                if status == "inserted":
                    done.add(clip_id)
            return

    workers = min(max(1, args.workers), len(pending))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = [pool.submit(run_one, index, prefix, clip_id) for index, prefix, clip_id in pending]
        for future in as_completed(futures):
            try:
                future.result()
            except Exception as exc:
                print(f"worker crashed: {exc}", flush=True)
    print(
        "done "
        f"skipped={summary['skipped']} inserted_clips={summary['inserted']} "
        f"missing={summary['missing']} empty={summary['empty']} failed={summary['failed']}",
        flush=True,
    )
    for item in failures:
        print(f"FAIL {item}", flush=True)


if __name__ == "__main__":
    main()
