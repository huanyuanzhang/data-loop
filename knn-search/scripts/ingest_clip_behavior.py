#!/usr/bin/env python3
"""基于 dwd_mining_clip_frame_di 里按 2 秒抽好的时序帧，生成 Clip 维度驾驶行为描述与文本向量并写入 dwd_mining_clip_di。

同一段 clip 的时序帧会放进同一次 Qwen4-35B-A3B 多图请求（附 json_schema 强约束），
让模型按时间顺序理解整段驾驶过程并稳定输出 caption_zh / tags / scene；
生成的行为描述再通过 Qwen3-VL-Embedding-8B (/embed, batch=1) 编成 1024 维 L2 归一化文本向量写入 text_vec。

用法：
  python scripts/ingest_clip_behavior.py --limit 10 --workers 2
  python scripts/ingest_clip_behavior.py --workers 4
  python scripts/ingest_clip_behavior.py --only-empty-scene --workers 6
  python scripts/ingest_clip_behavior.py --clip-id clip_xxx --rewrite
"""

import argparse
import base64
import json
import shutil
import subprocess
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
from pathlib import Path

from mining_pipeline import (
    CAMERA_VIEW,
    CHAT_MODEL,
    CHAT_URL,
    CLIP_RESPONSE_FORMAT,
    CLIP_TABLE,
    CLIP_TEXT_INSTRUCTION as DOC_EMBED_INSTRUCTION,
    DIM,
    EMBEDDING_VER,
    EMPTY_CLIP_SCENE_SQL,
    FRAME_TABLE,
    TEXT_EMBED_URL,
    acquire_write_lock,
    bos_client,
    call_vlm_structured,
    clean_scene,
    connect,
    embed_text_one,
    fmt_dt,
    load_bos_env,
    parse_caption_payload,
    read_jpeg,
    sql_array,
    sql_bool,
    sql_quote,
    sql_vec,
)

FFMPEG_BIN = shutil.which("ffmpeg")
SIPS_BIN = shutil.which("sips")

CLIP_PROMPT = (
    "你是自动驾驶前向广角相机的时序行为标注员。下面按时间顺序给出同一段约 30 秒视频的连续关键帧（每帧前标有相对起始秒数）。"
    "请综合整段画面随时间的变化，只根据看得见的内容，输出一行 JSON，不要 markdown，不要思考过程。"
    '格式：{"caption_zh":"五到六句中文","tags":["标签1","标签2"],"scene":{"weather":"晴/阴/雨/雾/夜等","lighting":"白天/黄昏/夜间/隧道等","road_type":"高速/城市快速路/城市主干道/路口/匝道/收费站/园区等","ego_behavior":"直行跟车/左变道/右变道/超车/通过路口/施工绕行/停车等待/汇入汇出/转弯等"}}'
    "caption_zh 必须是一个字符串，在这一个字符串里按时间顺序连续写五到六句中文，句与句之间用句号分隔。"
    '不要把多句写成并列的多个字符串值，错误写法：{"caption_zh":"句1。","句2。","句3。"}。'
    'scene 必须是同一个 JSON 对象里的子对象，不要写成并列的第二个对象，错误写法：{"caption_zh":"…","tags":[]},{"weather":"晴"}。'
    "scene 中的 weather、lighting、road_type、ego_behavior 四项必须全部如实填写，不要留空。"
    "不要写驾驶建议，每项只写看得见的："
    "1. 整体天气、光照、路面状态及道路类型（如车道数、路口、匝道、收费站、施工区）；"
    "2. 自车从开始到结束的连续行驶行为与车道变化（如沿中间车道直行跟车、接近路口减速停车等待、绿灯起步通过、向左变道超车、绕行施工占道）；"
    "3. 前方及相邻车道主要交通参与者的动态交互（如前车持续跟车、左侧车辆切入加塞、右侧大货车并行、前方车辆刹停或转向、非机动车/行人横穿或靠近车道）；"
    "4. 交通信号灯、标志标线、锥桶水马或施工围挡在片段中的出现与变化；"
    "5. 对自车通行有影响的关键场景风险或典型特征（如大车遮挡视野、非机动车混行、施工压缩车道、路口复杂交织）。"
    "使用智驾挖掘检索常见表达，例如跟车行驶、向左变道、向右变道、切入加塞、大车并行、通过红绿灯路口、施工占道绕行、锥桶水马、停车等待、非机动车混行、收费站通行、匝道汇入。"
    "不要编造看不见的物体或动作，不要写“无”“没有”“未发现”“未出现”“未见”。"
    "tags 给 8 到 14 个画面里实际存在的行为和场景检索词。"
)


def resize_jpeg(blob: bytes, width: int) -> bytes:
    if width <= 0:
        return blob
    if FFMPEG_BIN:
        proc = subprocess.run(
            [
                FFMPEG_BIN,
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "mjpeg",
                "-i",
                "pipe:0",
                "-vf",
                f"scale='min({width},iw)':-2",
                "-q:v",
                "5",
                "-f",
                "mjpeg",
                "pipe:1",
            ],
            input=blob,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=30,
        )
        if proc.returncode == 0 and proc.stdout[:2] == b"\xff\xd8":
            return proc.stdout
    if SIPS_BIN:
        with tempfile.TemporaryDirectory(prefix="knn_clip_") as tmp:
            src = Path(tmp) / "in.jpg"
            dst = Path(tmp) / "out.jpg"
            src.write_bytes(blob)
            proc = subprocess.run(
                [SIPS_BIN, "--resampleWidth", str(width), "-s", "formatOptions", "80", str(src), "--out", str(dst)],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=30,
            )
            if proc.returncode == 0 and dst.exists():
                out = dst.read_bytes()
                if out[:2] == b"\xff\xd8":
                    return out
    return blob


def parse_clip_caption(text: str) -> dict:
    return parse_caption_payload(text, require_scene=True, max_caption_len=1200, max_tags=14)


def describe_clip(frames: list[tuple[int, bytes]], resize_width: int) -> dict:
    content: list[dict] = [{"type": "text", "text": CLIP_PROMPT}]
    for offset_ms, blob in frames:
        resized = resize_jpeg(blob, resize_width)
        sec = max(0.0, offset_ms / 1000.0)
        content.append({"type": "text", "text": f"t={sec:.1f}s:"})
        content.append(
            {
                "type": "image_url",
                "image_url": {"url": "data:image/jpeg;base64," + base64.b64encode(resized).decode("ascii")},
            }
        )
    return call_vlm_structured(
        content,
        response_format=CLIP_RESPONSE_FORMAT,
        max_tokens=1100,
        require_scene=True,
        max_caption_len=1200,
        max_tags=14,
        timeout=300,
    )


def embed_text(text: str) -> list[float]:
    return embed_text_one(text, DOC_EMBED_INSTRUCTION)


def existing_clip_keys(camera_view: str) -> set[tuple[str, str]]:
    conn = connect()
    cur = conn.cursor()
    try:
        cur.execute(
            f"SELECT DISTINCT clip_id, camera_view FROM {CLIP_TABLE} WHERE camera_view=%s",
            (camera_view,),
        )
        return {(str(row[0]), str(row[1])) for row in cur.fetchall()}
    finally:
        cur.close()
        conn.close()


def list_empty_scene_clips(camera_view: str) -> list[str]:
    conn = connect()
    cur = conn.cursor()
    try:
        cur.execute(
            f"""
            SELECT clip_id
            FROM {CLIP_TABLE}
            WHERE camera_view=%s AND ({EMPTY_CLIP_SCENE_SQL})
            ORDER BY clip_start_ts DESC, clip_id
            """,
            (camera_view,),
        )
        return [str(row[0]) for row in cur.fetchall()]
    finally:
        cur.close()
        conn.close()


def list_candidate_clips(camera_view: str, clip_id_filter: str | None) -> list[str]:
    conn = connect()
    cur = conn.cursor()
    try:
        if clip_id_filter:
            cur.execute(
                f"""
                SELECT DISTINCT clip_id
                FROM {FRAME_TABLE}
                WHERE camera_view=%s AND clip_id=%s
                ORDER BY clip_id
                """,
                (camera_view, clip_id_filter),
            )
        else:
            cur.execute(
                f"""
                SELECT clip_id, MIN(clip_start_ts) AS ts
                FROM {FRAME_TABLE}
                WHERE camera_view=%s
                GROUP BY clip_id
                ORDER BY ts DESC, clip_id
                """,
                (camera_view,),
            )
        return [str(row[0]) for row in cur.fetchall()]
    finally:
        cur.close()
        conn.close()


def fetch_clip_frames(cur, clip_id: str, camera_view: str) -> list[dict]:
    cur.execute(
        f"""
        SELECT frame_ts, clip_id, camera_view, frame_id, frame_offset_ms, storage_type, frame_uri,
               vehicle_id, clip_start_ts, clip_end_ts, city, IFNULL(clip_uri, '') AS clip_uri,
               ego_speed, has_takeover, labeled
        FROM {FRAME_TABLE}
        WHERE clip_id=%s AND camera_view=%s
        ORDER BY frame_ts ASC, frame_offset_ms ASC
        """,
        (clip_id, camera_view),
    )
    cols = [desc[0] for desc in cur.description]
    return [dict(zip(cols, row)) for row in cur.fetchall()]


def write_clip_row(cur, frames: list[dict], parsed: dict, vec: list[float], rewrite: bool) -> None:
    first = frames[0]
    cover = frames[len(frames) // 2]
    clip_id = str(first["clip_id"])
    camera_view = str(first["camera_view"])
    clip_start: datetime = first["clip_start_ts"]
    clip_end: datetime = first["clip_end_ts"]
    duration_ms = max(0, int(round((clip_end - clip_start).total_seconds() * 1000)))
    if duration_ms == 0 and len(frames) > 1:
        duration_ms = max(0, int(frames[-1]["frame_offset_ms"]) - int(frames[0]["frame_offset_ms"]))
    speeds = [float(f["ego_speed"]) for f in frames if f.get("ego_speed") is not None]
    avg_speed = sum(speeds) / len(speeds) if speeds else 0.0
    has_takeover = any(bool(f["has_takeover"]) for f in frames)
    labeled = any(bool(f["labeled"]) for f in frames)
    tags = parsed["tags"]
    tags_text = " ".join(tags) if tags else parsed["caption_zh"]
    scene_json = json.dumps(parsed["scene"], ensure_ascii=False)

    if rewrite:
        cur.execute(
            f"DELETE FROM {CLIP_TABLE} WHERE clip_id=%s AND camera_view=%s",
            (clip_id, camera_view),
        )
    sql = (
        f"INSERT INTO {CLIP_TABLE} VALUES ("
        f"'{fmt_dt(clip_start)}', {sql_quote(clip_id)}, {sql_quote(camera_view)}, "
        f"'{fmt_dt(clip_end)}', {duration_ms}, {len(frames)}, "
        f"{sql_quote(str(first['storage_type'] or 'bos'))}, {sql_quote(str(cover['frame_uri']))}, "
        f"{sql_quote(str(first['clip_uri'] or ''))}, {sql_quote(str(first['vehicle_id'] or ''))}, "
        f"{sql_quote(str(first['city'] or ''))}, {avg_speed:.2f}, "
        f"{sql_bool(has_takeover)}, {sql_bool(labeled)}, "
        f"{sql_quote(EMBEDDING_VER)}, {sql_quote(CHAT_MODEL)}, "
        f"{sql_array(tags)}, {sql_quote(tags_text)}, {sql_quote(parsed['caption_zh'])}, "
        f"{sql_quote(scene_json)}, {sql_vec(vec)})"
    )
    cur.execute(sql)


def process_clip(clip_id: str, camera_view: str, cache: dict, resize_width: int, rewrite: bool) -> dict:
    conn = connect()
    cur = conn.cursor()
    try:
        frames = fetch_clip_frames(cur, clip_id, camera_view)
        if not frames:
            return {"status": "empty", "clip_id": clip_id}
        client = bos_client()
        blobs: list[tuple[int, bytes]] = []
        for row in frames:
            blob = read_jpeg(client, cache, str(row["frame_uri"]))
            blobs.append((int(row["frame_offset_ms"]), blob))
        t0 = time.time()
        parsed = describe_clip(blobs, resize_width=resize_width)
        t_cap = time.time() - t0
        t1 = time.time()
        vec = embed_text(parsed["caption_zh"])
        t_emb = time.time() - t1
        write_clip_row(cur, frames, parsed, vec, rewrite=rewrite)
        return {
            "status": "inserted",
            "clip_id": clip_id,
            "frames": len(frames),
            "tags": len(parsed["tags"]),
            "cap_s": t_cap,
            "emb_s": t_emb,
            "caption": parsed["caption_zh"],
            "scene": parsed["scene"],
        }
    finally:
        cur.close()
        conn.close()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--camera", default=CAMERA_VIEW)
    parser.add_argument("--limit", type=int, default=0, help="最多处理多少段 clip，0 表示全部")
    parser.add_argument("--workers", type=int, default=2, help="并发处理的 clip 数（同一段 clip 的帧不拆开）")
    parser.add_argument("--resize-width", type=int, default=960, help="送入 VLM 前缩放宽度，控制多图上下文大小")
    parser.add_argument("--clip-id", default="", help="只处理指定 clip_id")
    parser.add_argument("--rewrite", action="store_true", help="重刷已存在于 dwd_mining_clip_di 的 clip")
    parser.add_argument("--only-empty-scene", action="store_true", help="只重刷 scene 为空的片段")
    parser.add_argument("--no-lock", action="store_true", help="跳过写库进程互斥锁")
    args = parser.parse_args()

    with acquire_write_lock(enabled=not args.no_lock):
        load_bos_env()
        rewrite = args.rewrite or args.only_empty_scene
        if args.only_empty_scene:
            pending = list_empty_scene_clips(args.camera)
            existing_count = len(pending)
            candidates_count = len(pending)
        else:
            existing = set() if rewrite else existing_clip_keys(args.camera)
            candidates = list_candidate_clips(args.camera, args.clip_id.strip() or None)
            pending = [cid for cid in candidates if (cid, args.camera) not in existing]
            existing_count = len(existing)
            candidates_count = len(candidates)
        if args.limit > 0:
            pending = pending[: args.limit]
        print(
            f"candidates={candidates_count} existing={existing_count} pending={len(pending)} "
            f"workers={max(1, args.workers)} resize_width={args.resize_width} rewrite={rewrite}",
            flush=True,
        )
        if not pending:
            print("done inserted=0 failed=0 empty=0", flush=True)
            return

        cache: dict = {}
        lock = threading.Lock()
        summary = {"inserted": 0, "failed": 0, "empty": 0}
        failures: list[str] = []

        def run_one(index: int, cid: str) -> None:
            print(f"[{index}/{len(pending)}] process clip={cid}", flush=True)
            try:
                res = process_clip(cid, args.camera, cache, args.resize_width, rewrite)
            except Exception as exc:
                with lock:
                    summary["failed"] += 1
                    failures.append(f"{cid}: {exc}")
                print(f"failed clip={cid}: {exc}", flush=True)
                return
            with lock:
                summary[res["status"]] += 1
            if res["status"] == "inserted":
                print(
                    f"inserted clip={cid} frames={res['frames']} tags={res['tags']} "
                    f"cap={res['cap_s']:.1f}s emb={res['emb_s']:.1f}s scene={res['scene']} "
                    f"{res['caption']}",
                    flush=True,
                )

        workers = min(max(1, args.workers), len(pending))
        with ThreadPoolExecutor(max_workers=workers) as pool:
            futures = [pool.submit(run_one, idx, cid) for idx, cid in enumerate(pending, start=1)]
            for future in as_completed(futures):
                future.result()

        print(
            f"done inserted={summary['inserted']} failed={summary['failed']} empty={summary['empty']}",
            flush=True,
        )
        for item in failures:
            print(f"FAIL {item}", flush=True)


if __name__ == "__main__":
    main()
