#!/usr/bin/env python3
"""给已经写入 SelectDB 的前广帧补中文描述、标签，并同步重算 text_vec。

表是 DUPLICATE KEY，不能 UPDATE。读出原行后按主键删掉，再原样写回 image_vec，
同时把新生成的 caption_zh、tags、tags_text 以及按同一句 caption_zh 重算出的 text_vec
原子写入（保证描述与词向量永不脱节）。

用法：
  python scripts/caption_front_wide.py
  python scripts/caption_front_wide.py --limit 1
  python scripts/caption_front_wide.py --bad-only
  python scripts/caption_front_wide.py --keys /tmp/keys.tsv
"""

import argparse
import base64
import os
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from mining_pipeline import (
    BAD_FRAME_CAPTION_SQL as BAD_CAPTION,
    BUCKET,
    CAPTION_INFLIGHT,
    CHAT_MODEL,
    CHAT_URL,
    FRAME_RESPONSE_FORMAT,
    FRAME_TABLE,
    FRAME_TEXT_INSTRUCTION,
    acquire_write_lock,
    bos_client,
    call_vlm_structured,
    caption_from_value,
    connect,
    drop_negative_clauses,
    embed_text_one,
    fmt_dt,
    index_map,
    load_bos_env,
    load_json_strict,
    parse_caption_payload,
    parse_frame_uri,
    read_jpeg,
    reconnect,
    run_sql,
    salvage_caption,
    sql_array,
    sql_bool,
    sql_quote,
    sql_vec,
)

PROMPT = (
    "你是自动驾驶前向广角相机的场景标注员。只根据画面中看得见的内容，输出一行 JSON，不要 markdown，不要思考过程。"
    '格式：{"caption_zh":"四到六句中文","tags":["标签1","标签2"]}'
    "caption_zh 必须是一个字符串，在这一个字符串里连续写 5 句中文，句与句之间用句号分隔。"
    '不要把 5 句写成并列的多个字符串值，错误写法：{"caption_zh":"句1。","句2。","句3。"}。'
    '正确写法：{"caption_zh":"句1。句2。句3。句4。句5。","tags":["标签1","标签2"]}。'
    "5 句分别对应下面一项，不要并成一句，不要写驾驶建议，每项只写看得见的："
    "1. 天气、光照、能见度，以及路面干湿、反光、积水或阴影；"
    "2. 道路类型、车道数量、自车所在车道、车道线形态、弯道、坡度、路口、环岛、匝道、汇入或汇出；"
    "3. 信号灯颜色和方向、交通标志、地面标线、锥桶、水马、施工占道、护栏、路沿；"
    "4. 周围交通参与者的类型、颜色、大小、相对自车的车道和前后左右位置、远近，以及动作，例如同车道前车、左前加塞、右侧大车并行、变道、刹停、横穿、路侧停靠；"
    "5. 对自车行驶有影响的可见情况，例如遮挡、鬼探头、大车旁、非机动车混行、行人靠近车道、压线。"
    "使用智驾检索里常见的说法，例如城市快速路、主路、辅路、匝道、施工占道、锥桶、水马、鬼探头、压线、变道、切入、跟车。"
    "不要编造看不见的物体或事件，不要写“无”“没有”“未发现”“未出现”“未见”。"
    "tags 给 8 到 12 个画面里实际存在、可用于检索的中文词。"
)
INGEST_PID = Path("/tmp/knn_ingest_parsed.pid")


def ingest_running() -> bool:
    if not INGEST_PID.exists():
        return False
    try:
        pid = int(INGEST_PID.read_text().strip())
        os.kill(pid, 0)
    except (OSError, ValueError):
        return False
    return True


def parse_caption(text: str) -> dict:
    return parse_caption_payload(text, require_scene=False, max_caption_len=900, max_tags=12)


def describe_one(image: bytes) -> dict:
    content = [
        {
            "type": "image_url",
            "image_url": {"url": "data:image/jpeg;base64," + base64.b64encode(image).decode("ascii")},
        },
        {"type": "text", "text": PROMPT},
    ]
    return call_vlm_structured(
        content,
        response_format=FRAME_RESPONSE_FORMAT,
        max_tokens=900,
        require_scene=False,
        max_caption_len=900,
        max_tags=12,
        timeout=180,
    )


def describe_images(images: list[bytes]) -> list[dict]:
    if len(images) <= 1:
        return [describe_one(image) for image in images]
    workers = min(CAPTION_INFLIGHT, len(images))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        return list(pool.map(describe_one, images))


def fetch_rows(cur, limit: int, extra_where: str = ""):
    where = "caption_zh = ''" if not extra_where else extra_where
    cur.execute(
        f"""
        SELECT frame_ts, clip_id, camera_view, frame_id, frame_offset_ms, storage_type, frame_uri,
               vehicle_id, clip_start_ts, clip_end_ts, city, IFNULL(clip_uri, ''),
               ego_speed, has_takeover, labeled, embedding_ver,
               CAST(image_vec AS STRING), CAST(text_vec AS STRING)
        FROM {FRAME_TABLE}
        WHERE {where}
        ORDER BY clip_id, frame_ts
        LIMIT %s
        """,
        (limit,),
    )
    cols = [desc[0] for desc in cur.description]
    return [dict(zip(cols, row)) for row in cur.fetchall()]


def fetch_empty(cur, limit: int):
    return fetch_rows(cur, limit)


def fetch_key(cur, frame_ts: str, clip_id: str, camera_view: str, frame_id: str):
    cur.execute(
        f"""
        SELECT frame_ts, clip_id, camera_view, frame_id, frame_offset_ms, storage_type, frame_uri,
               vehicle_id, clip_start_ts, clip_end_ts, city, IFNULL(clip_uri, ''),
               ego_speed, has_takeover, labeled, embedding_ver,
               CAST(image_vec AS STRING), CAST(text_vec AS STRING)
        FROM {FRAME_TABLE}
        WHERE frame_ts=%s AND clip_id=%s AND camera_view=%s AND frame_id=%s
        """,
        (frame_ts, clip_id, camera_view, frame_id),
    )
    row = cur.fetchone()
    if row is None:
        return None
    cols = [desc[0] for desc in cur.description]
    return dict(zip(cols, row))


def load_keys(path: Path) -> list[tuple[str, str, str, str]]:
    keys = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        frame_ts, clip_id, camera_view, frame_id = line.split("\t")[:4]
        keys.append((frame_ts, clip_id, camera_view, frame_id))
    return keys


def column_map(row: dict) -> dict:
    """pymysql labels CAST expressions with the full SQL text. Normalize them."""
    normalized = dict(row)
    for key, value in row.items():
        lowered = key.lower()
        if "image_vec" in lowered:
            normalized["image_vec"] = value
        elif "text_vec" in lowered:
            normalized["text_vec"] = value
        elif "clip_uri" in lowered:
            normalized["clip_uri"] = value
    return normalized


def rewrite_row(cur, row: dict, caption: dict, text_vec: list[float] | str | None = None) -> None:
    """重写帧描述与标签，并同步写入按新 caption_zh 算出的 text_vec。"""
    row = column_map(row)
    tags = caption["tags"]
    tags_text = " ".join(tags) if tags else caption["caption_zh"]
    vec_literal = sql_vec(text_vec) if text_vec is not None else sql_vec(row["text_vec"])
    key_sql = (
        f"frame_ts = '{fmt_dt(row['frame_ts'])}' "
        f"AND clip_id = {sql_quote(row['clip_id'])} "
        f"AND camera_view = {sql_quote(row['camera_view'])} "
        f"AND frame_id = {sql_quote(row['frame_id'])}"
    )
    values = (
        f"INSERT INTO {FRAME_TABLE} VALUES ("
        f"'{fmt_dt(row['frame_ts'])}', {sql_quote(row['clip_id'])}, {sql_quote(row['camera_view'])}, "
        f"{sql_quote(str(row['frame_id']))}, {int(row['frame_offset_ms'])}, {sql_quote(row['storage_type'])}, "
        f"{sql_quote(row['frame_uri'])}, {sql_quote(row['vehicle_id'])}, "
        f"'{fmt_dt(row['clip_start_ts'])}', '{fmt_dt(row['clip_end_ts'])}', "
        f"{sql_quote(row['city'] or '')}, {sql_quote(row.get('clip_uri') or '')}, "
        f"{row['ego_speed']}, {sql_bool(row['has_takeover'])}, {sql_bool(row['labeled'])}, "
        f"{sql_quote(row['embedding_ver'])}, {sql_array(tags)}, {sql_quote(tags_text)}, "
        f"{sql_quote(caption['caption_zh'])}, '{{}}', {sql_vec(row['image_vec'])}, {vec_literal})"
    )
    cur.execute(f"DELETE FROM {FRAME_TABLE} WHERE {key_sql}")
    try:
        cur.execute(values)
    except Exception:
        empty = (
            f"INSERT INTO {FRAME_TABLE} VALUES ("
            f"'{fmt_dt(row['frame_ts'])}', {sql_quote(row['clip_id'])}, {sql_quote(row['camera_view'])}, "
            f"{sql_quote(str(row['frame_id']))}, {int(row['frame_offset_ms'])}, {sql_quote(row['storage_type'])}, "
            f"{sql_quote(row['frame_uri'])}, {sql_quote(row['vehicle_id'])}, "
            f"'{fmt_dt(row['clip_start_ts'])}', '{fmt_dt(row['clip_end_ts'])}', "
            f"{sql_quote(row['city'] or '')}, {sql_quote(row.get('clip_uri') or '')}, "
            f"{row['ego_speed']}, {sql_bool(row['has_takeover'])}, {sql_bool(row['labeled'])}, "
            f"{sql_quote(row['embedding_ver'])}, [], '', '', '{{}}', {sql_vec(row['image_vec'])}, {sql_vec(row['text_vec'])})"
        )
        cur.execute(empty)
        raise


def process_batch(client, conn, cur, rows: list[dict], cache: dict):
    def caption_and_embed(row: dict):
        try:
            image = read_jpeg(bos_client(), cache, row["frame_uri"])
            caption = describe_one(image)
            text_vec = embed_text_one(caption["caption_zh"], FRAME_TEXT_INSTRUCTION)
            return caption, text_vec
        except Exception as exc:
            return exc

    workers = min(CAPTION_INFLIGHT, len(rows))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        described = list(pool.map(caption_and_embed, rows))
    done = 0
    failed: list[str] = []
    for row, item in zip(rows, described):
        frame_id = str(row["frame_id"])
        if isinstance(item, Exception):
            failed.append(frame_id)
            print(f"caption failed frame={frame_id}: {item}", flush=True)
            continue
        caption, text_vec = item
        try:
            conn, cur, _ = run_sql(
                conn,
                cur,
                lambda c, row=row, caption=caption, text_vec=text_vec: rewrite_row(c, row, caption, text_vec) or True,
            )
        except Exception as exc:
            failed.append(frame_id)
            print(f"caption write failed frame={frame_id}: {exc}", flush=True)
            continue
        done += 1
        print(
            f"caption frame={frame_id} tags={len(caption['tags'])} {caption['caption_zh']}",
            flush=True,
        )
    return conn, cur, done, failed


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=0, help="最多处理多少帧，0 表示一直处理到刷数结束")
    parser.add_argument("--batch", type=int, default=8)
    parser.add_argument("--keys", type=Path, help="只重刷这个清单里的帧，每行 frame_ts、clip_id、camera_view、frame_id")
    parser.add_argument("--bad-only", action="store_true", help="只重刷命中 BAD_CAPTION 的坏行后退出")
    parser.add_argument("--no-lock", action="store_true", help="跳过写库进程互斥锁")
    args = parser.parse_args()

    with acquire_write_lock(enabled=not args.no_lock):
        client = bos_client()
        conn = connect()
        cur = conn.cursor()
        cache: dict = {}
        done = 0
        seen: set[str] = set()
        attempts: dict[str, int] = {}
        try:
            if args.keys:
                queue = load_keys(args.keys)
                print(f"historical keys={len(queue)}", flush=True)
                offset = 0
                while offset < len(queue) and (args.limit == 0 or done < args.limit):
                    batch_keys = []
                    while offset < len(queue) and len(batch_keys) < args.batch:
                        key = queue[offset]
                        offset += 1
                        if attempts.get(key[3], 0) >= 3:
                            print(f"give up frame={key[3]}", flush=True)
                            continue
                        batch_keys.append(key)
                    chunk = []
                    for frame_ts, clip_id, camera_view, frame_id in batch_keys:
                        conn, cur, row = run_sql(
                            conn,
                            cur,
                            lambda c, frame_ts=frame_ts, clip_id=clip_id, camera_view=camera_view, frame_id=frame_id: fetch_key(
                                c, frame_ts, clip_id, camera_view, frame_id
                            ),
                        )
                        if row is not None:
                            chunk.append(row)
                    if not chunk:
                        continue
                    conn, cur, wrote, failed = process_batch(client, conn, cur, chunk, cache)
                    done += wrote
                    failed_set = set(failed)
                    for frame_ts, clip_id, camera_view, frame_id in batch_keys:
                        if frame_id not in failed_set:
                            continue
                        attempts[frame_id] = attempts.get(frame_id, 0) + 1
                        if attempts[frame_id] < 3:
                            queue.append((frame_ts, clip_id, camera_view, frame_id))
                print(f"captioned frames={done}", flush=True)
                return

            if args.limit == 0 or args.bad_only:
                while args.limit == 0 or done < args.limit:
                    take = args.batch if args.limit == 0 else min(args.batch, args.limit - done)
                    conn, cur, pending = run_sql(
                        conn,
                        cur,
                        lambda c, take=take: [
                            row for row in fetch_rows(c, take, BAD_CAPTION)
                            if str(row["frame_id"]) not in seen and attempts.get(str(row["frame_id"]), 0) < 3
                        ],
                    )
                    if not pending:
                        break
                    conn, cur, wrote, failed = process_batch(client, conn, cur, pending, cache)
                    done += wrote
                    failed_set = set(failed)
                    for row in pending:
                        frame_id = str(row["frame_id"])
                        if frame_id in failed_set:
                            attempts[frame_id] = attempts.get(frame_id, 0) + 1
                        else:
                            seen.add(frame_id)
                if args.bad_only:
                    print(f"captioned frames={done}", flush=True)
                    return

            while args.limit == 0 or done < args.limit:
                take = args.batch if args.limit == 0 else min(args.batch, args.limit - done)
                conn, cur, rows = run_sql(
                    conn,
                    cur,
                    lambda c, take=take: [
                        row for row in fetch_empty(c, max(take * 5, 40))
                        if attempts.get(str(row["frame_id"]), 0) < 3
                    ][:take],
                )
                if not rows:
                    if args.limit:
                        break
                    if ingest_running():
                        print("waiting for more ingested frames", flush=True)
                        time.sleep(20)
                        continue
                    time.sleep(15)
                    conn, cur, still = run_sql(
                        conn,
                        cur,
                        lambda c: any(attempts.get(str(row["frame_id"]), 0) < 3 for row in fetch_empty(c, 40)),
                    )
                    if still:
                        continue
                    break
                conn, cur, wrote, failed = process_batch(client, conn, cur, rows, cache)
                done += wrote
                for frame_id in failed:
                    attempts[frame_id] = attempts.get(frame_id, 0) + 1
        finally:
            cur.close()
            conn.close()
        print(f"captioned frames={done}", flush=True)


if __name__ == "__main__":
    main()
