#!/usr/bin/env python3
"""按 Clip 列表 CSV 刷前广帧和 Clip 行为。

每一段的顺序是：图向量 -> Qwen4 单帧描述和标签（json_schema 强约束）-> 文本向量（batch=1 同口径）入库，
然后立刻用同一段的 2 秒帧生成 Clip 维度行为描述、scene 与 text_vec。
已在帧表或 Clip 表里的段会跳过对应步骤。索引 parquet 与帧图只在内存里读，不落盘；
进程级互斥锁防止两个刷写任务并发写入 DUPLICATE KEY 表。

用法：
  python scripts/ingest_clip_csv.py --csv /path/Clip列表.csv --workers 6
"""

import argparse
import csv
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

from ingest_clip_behavior import process_clip as process_clip_behavior
from ingest_front_wide_day import existing_clips, process_clip
from mining_pipeline import (
    BUCKET,
    CAMERA_VIEW,
    CLIP_TABLE,
    acquire_write_lock,
    bos_client,
    connect,
    load_bos_env,
)


def clip_prefix(uri: str) -> str:
    text = uri.strip().replace("bos://", "").replace("bos:/", "")
    bucket = f"{BUCKET}/"
    if text.startswith(bucket):
        text = text[len(bucket) :]
    return text if text.endswith("/") else text + "/"


def load_rows(path: Path) -> list[tuple[str, str]]:
    rows = []
    with path.open(newline="", encoding="utf-8-sig") as handle:
        for record in csv.DictReader(handle):
            clip_id = (record.get("Clip 编号") or "").strip()
            uri = (record.get("Clip 路径") or "").strip()
            if clip_id and uri:
                rows.append((clip_id, clip_prefix(uri)))
    return rows


def existing_behavior(camera_view: str) -> set[str]:
    conn = connect()
    cur = conn.cursor()
    try:
        cur.execute(
            f"SELECT DISTINCT clip_id FROM {CLIP_TABLE} WHERE camera_view=%s",
            (camera_view,),
        )
        return {row[0] for row in cur.fetchall()}
    finally:
        cur.close()
        conn.close()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--csv", required=True)
    parser.add_argument("--workers", type=int, default=2)
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--no-lock", action="store_true", help="跳过写库进程互斥锁")
    args = parser.parse_args()

    with acquire_write_lock(enabled=not args.no_lock):
        load_bos_env()
        rows = load_rows(Path(args.csv))
        if args.limit > 0:
            rows = rows[: args.limit]
        done_frames = existing_clips()
        done_behavior = existing_behavior(CAMERA_VIEW)
        pending = [
            (clip_id, prefix)
            for clip_id, prefix in rows
            if clip_id not in done_frames or clip_id not in done_behavior
        ]
        print(
            f"csv={len(rows)} frame_done={sum(cid in done_frames for cid, _ in rows)} "
            f"behavior_done={sum(cid in done_behavior for cid, _ in rows)} pending={len(pending)} "
            f"workers={max(1, args.workers)}",
            flush=True,
        )
        if not pending:
            print("done frame_inserted=0 behavior_inserted=0 failed=0", flush=True)
            return

        lock = threading.Lock()
        summary = {
            "frame_inserted": 0,
            "frame_skipped": 0,
            "behavior_inserted": 0,
            "behavior_skipped": 0,
            "failed": 0,
        }
        failures: list[str] = []

        def run_one(index: int, clip_id: str, prefix: str) -> None:
            print(f"[{index}/{len(pending)}] {clip_id}", flush=True)
            try:
                if clip_id in done_frames:
                    with lock:
                        summary["frame_skipped"] += 1
                else:
                    conn = connect()
                    cur = conn.cursor()
                    try:
                        status = process_clip(bos_client(), cur, prefix)
                    finally:
                        cur.close()
                        conn.close()
                    if status != "inserted":
                        raise RuntimeError(f"frame status={status}")
                    with lock:
                        summary["frame_inserted"] += 1
                        done_frames.add(clip_id)
                if clip_id in done_behavior:
                    with lock:
                        summary["behavior_skipped"] += 1
                    return
                behavior = process_clip_behavior(clip_id, CAMERA_VIEW, {}, 960, False)
                if behavior["status"] != "inserted":
                    raise RuntimeError(f"behavior status={behavior['status']}")
                with lock:
                    summary["behavior_inserted"] += 1
                    done_behavior.add(clip_id)
                print(
                    f"behavior clip={clip_id} frames={behavior['frames']} tags={behavior['tags']} "
                    f"scene={behavior['scene']} cap={behavior['cap_s']:.1f}s emb={behavior['emb_s']:.1f}s",
                    flush=True,
                )
            except Exception as exc:
                with lock:
                    summary["failed"] += 1
                    failures.append(f"{clip_id}: {exc}")
                print(f"failed clip={clip_id}: {exc}", flush=True)

        workers = min(max(1, args.workers), len(pending))
        with ThreadPoolExecutor(max_workers=workers) as pool:
            futures = [
                pool.submit(run_one, index, clip_id, prefix)
                for index, (clip_id, prefix) in enumerate(pending, start=1)
            ]
            for future in as_completed(futures):
                future.result()
        print(
            "done "
            f"frame_inserted={summary['frame_inserted']} frame_skipped={summary['frame_skipped']} "
            f"behavior_inserted={summary['behavior_inserted']} behavior_skipped={summary['behavior_skipped']} "
            f"failed={summary['failed']}",
            flush=True,
        )
        for item in failures:
            print(f"FAIL {item}", flush=True)


if __name__ == "__main__":
    main()
