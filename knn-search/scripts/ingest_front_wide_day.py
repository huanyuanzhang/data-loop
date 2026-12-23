#!/usr/bin/env python3
"""把某一天目录下所有前广相机按 2 秒抽帧，跳过已经入库的 clip，写入 SelectDB。

帧图取标准化后的原图，不取 viewer 缩略图：
  <clip>/clip_standardization/<批次>/parsed/camera/front_wide_camera/payload.tar
同一 clip 有多批标准化结果时用最新的一批。索引 parquet 与帧图全部在内存中处理，不落盘。

用法：
  BOS_ACCESS_KEY_ID=... BOS_SECRET_ACCESS_KEY=... \\
    python scripts/ingest_front_wide_day.py --date 20261204
"""

import argparse
import io
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

import pyarrow.parquet as pq
from baidubce.services.bos.bos_client import BosClient

from caption_front_wide import describe_images
from mining_pipeline import (
    BUCKET,
    CAMERA_DIR,
    CAMERA_VIEW,
    CLIP_NAME,
    DIM,
    EMBED_HEALTH_URL,
    EMBED_INFLIGHT,
    EMBEDDING_VER,
    FRAME_TABLE,
    FRAME_TEXT_INSTRUCTION,
    IMAGE_EMBED_URL as EMBED_URL,
    INTERVAL_NS,
    TEXT_EMBED_URL,
    acquire_write_lock,
    bos_client,
    connect,
    embed_images,
    embed_ready,
    embed_texts,
    fmt_dt,
    load_bos_env,
    parse_clip,
    sql_array,
    sql_quote,
    sql_vec,
    wait_until_embed_ready,
)


def list_prefixes(client: BosClient, prefix: str) -> list[str]:
    found = []
    marker = None
    while True:
        kwargs = {"prefix": prefix, "delimiter": "/", "max_keys": 1000}
        if marker:
            kwargs["marker"] = marker
        resp = client.list_objects(BUCKET, **kwargs)
        for item in getattr(resp, "common_prefixes", None) or []:
            found.append(item.prefix if hasattr(item, "prefix") else item["prefix"])
        if not getattr(resp, "is_truncated", False):
            return found
        marker = getattr(resp, "next_marker", None)
        if not marker:
            return found


def existing_clips() -> set[str]:
    conn = connect(read_timeout=60)
    cur = conn.cursor()
    try:
        cur.execute(
            f"SELECT DISTINCT clip_id FROM {FRAME_TABLE} WHERE camera_view=%s",
            (CAMERA_VIEW,),
        )
        return {row[0] for row in cur.fetchall()}
    finally:
        cur.close()
        conn.close()


def object_exists(client: BosClient, key: str) -> bool:
    try:
        client.get_object_meta_data(BUCKET, key)
        return True
    except Exception as exc:
        message = str(exc)
        if "404" in message or "NoSuchKey" in message or "Not Found" in message:
            return False
        raise


def pick_every_two_seconds(rows: list[dict]) -> list[dict]:
    rows = sorted(rows, key=lambda row: int(row["effective_timestamp_ns"]))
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


def resolve_camera(client: BosClient, clip_prefix: str) -> tuple[str, str] | None:
    runs = []
    for run in list_prefixes(client, f"{clip_prefix}clip_standardization/"):
        name = run.rstrip("/").split("/")[-1]
        if name.isdigit():
            runs.append(run)
    runs.sort(reverse=True)
    for run in runs:
        camera_prefix = f"{run}parsed/camera/{CAMERA_DIR}/"
        resp = client.list_objects(BUCKET, prefix=camera_prefix, max_keys=20)
        names = set()
        for item in getattr(resp, "contents", None) or []:
            key = item.key if hasattr(item, "key") else item["key"]
            if key.startswith(camera_prefix):
                names.add(key[len(camera_prefix) :])
        if "index.parquet" not in names:
            continue
        for tar_name in ("payload.tar", "data.tar"):
            if tar_name in names:
                return camera_prefix, tar_name
    return None


def insert_clip(
    cur,
    clip_id: str,
    vehicle: str,
    clip_start: datetime,
    clip_end: datetime,
    clip_prefix: str,
    camera_prefix: str,
    tar_name: str,
    picked,
    vectors,
    captions,
    text_vecs,
) -> int:
    clip_start_ns = int(clip_start.timestamp() * 1e9)
    clip_uri = f"bos://{BUCKET}/{clip_prefix}"
    tar_uri = f"bos://{BUCKET}/{camera_prefix}{tar_name}"
    for row, vec, caption, text_vec in zip(picked, vectors, captions, text_vecs):
        frame_ns = int(row["effective_timestamp_ns"])
        frame_id = str(row["frame_id"])
        frame_uri = f"{tar_uri}#data/{frame_id}.jpg"
        offset_ms = int(round((frame_ns - clip_start_ns) / 1e6))
        tags = caption.get("tags") or []
        caption_zh = caption.get("caption_zh") or ""
        tags_text = " ".join(tags) if tags else caption_zh
        sql = (
            f"INSERT INTO {FRAME_TABLE} VALUES ("
            f"'{fmt_dt(frame_ns)}', {sql_quote(clip_id)}, {sql_quote(CAMERA_VIEW)}, {sql_quote(frame_id)}, "
            f"{offset_ms}, 'bos', {sql_quote(frame_uri)}, {sql_quote(vehicle)}, "
            f"'{fmt_dt(clip_start)}', '{fmt_dt(clip_end)}', "
            f"'', {sql_quote(clip_uri)}, "
            f"0.00, false, false, {sql_quote(EMBEDDING_VER)}, "
            f"{sql_array(tags)}, {sql_quote(tags_text)}, {sql_quote(caption_zh)}, '{{}}', "
            f"{sql_vec(vec)}, {sql_vec(text_vec)})"
        )
        cur.execute(sql)
    return len(picked)


def process_clip(client: BosClient, cur, clip_prefix: str) -> str:
    clip_id = clip_prefix.rstrip("/").split("/")[-1]
    vehicle, clip_start, clip_end = parse_clip(clip_id)
    resolved = resolve_camera(client, clip_prefix)
    if resolved is None:
        print(f"skip missing parsed front_wide {clip_id}", flush=True)
        return "missing"
    camera_prefix, tar_name = resolved
    index_resp = client.get_object(BUCKET, camera_prefix + "index.parquet")
    table = pq.read_table(io.BytesIO(index_resp.data.read())).to_pandas()
    ok = table[table["parse_ok"]].to_dict("records")
    if not ok:
        print(f"skip empty index {clip_id}", flush=True)
        return "empty"
    picked = pick_every_two_seconds(ok)
    tar_key = camera_prefix + tar_name

    def read_frame(row: dict) -> bytes:
        offset = int(row["payload_offset"])
        length = int(row["payload_length"])
        resp = bos_client().get_object(BUCKET, tar_key, range=(offset, offset + length - 1))
        blob = resp.data.read()
        if blob[:2] != b"\xff\xd8":
            raise RuntimeError(f"frame {row['frame_id']} is not a JPEG")
        return blob

    with ThreadPoolExecutor(max_workers=min(8, len(picked))) as pool:
        images = list(pool.map(read_frame, picked))
    vectors = embed_images(images)
    try:
        captions = describe_images(images)
    except Exception as exc:
        print(f"caption failed {clip_id}: {exc}", flush=True)
        raise
    text_vecs = embed_texts([caption["caption_zh"] for caption in captions], instruction=FRAME_TEXT_INSTRUCTION)
    try:
        inserted = insert_clip(
            cur,
            clip_id,
            vehicle,
            clip_start,
            clip_end,
            clip_prefix,
            camera_prefix,
            tar_name,
            picked,
            vectors,
            captions,
            text_vecs,
        )
    except Exception:
        cur.execute(
            f"DELETE FROM {FRAME_TABLE} WHERE clip_id=%s AND camera_view=%s",
            (clip_id, CAMERA_VIEW),
        )
        raise
    print(
        f"inserted clip={clip_id} frames={inserted} index_frames={len(ok)}",
        flush=True,
    )
    return "inserted"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--date", default="20261204")
    parser.add_argument("--no-lock", action="store_true", help="跳过写库进程互斥锁")
    args = parser.parse_args()

    with acquire_write_lock(enabled=not args.no_lock):
        client = bos_client()
        done = existing_clips()
        print(f"already ingested clips={len(done)}", flush=True)
        day_prefix = f"clips/l4/{args.date}/"
        clips = []
        for vehicle_prefix in list_prefixes(client, day_prefix):
            clips.extend(list_prefixes(client, vehicle_prefix))
        print(f"clips found={len(clips)}", flush=True)
        conn = connect()
        cur = conn.cursor()
        summary = {"skipped": 0, "inserted": 0, "missing": 0, "empty": 0, "failed": 0}
        failures = []
        try:
            for index, clip_prefix in enumerate(clips, start=1):
                clip_id = clip_prefix.rstrip("/").split("/")[-1]
                if clip_id in done:
                    summary["skipped"] += 1
                    print(f"[{index}/{len(clips)}] skip existing {clip_id}", flush=True)
                    continue
                print(f"[{index}/{len(clips)}] process {clip_id}", flush=True)
                try:
                    status = process_clip(client, cur, clip_prefix)
                except Exception as exc:
                    summary["failed"] += 1
                    failures.append(f"{clip_id}: {exc}")
                    print(f"failed {clip_id}: {exc}", flush=True)
                    continue
                summary[status] += 1
                if status == "inserted":
                    done.add(clip_id)
        finally:
            cur.close()
            conn.close()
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
