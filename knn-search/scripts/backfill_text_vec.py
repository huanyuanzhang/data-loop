#!/usr/bin/env python3
"""把 dwd_mining_clip_frame_di 的 text_vec 换成按 caption_zh 真算出来的向量。

默认只做三件事：算向量、备份原行、生成 SQL 文件 —— **不写库**。
写库要显式加 --apply，且必须先取得数据负责人授权、先备份原行再动手。

为什么必须 DELETE + INSERT：表是 DUPLICATE KEY 模型，不支持 UPDATE。
为什么先删后插而不是先插后删：DUPLICATE KEY 允许主键重复，先插会让同一帧
出现两行；而 DELETE 按主键条件会把两行一起删掉。所以只能先删后插，
接受一个很短的真空窗口（表属性 group_commit_interval_ms=10000 会攒批提交）。

两种筛行模式（--keys 是额外入口，不是替换；默认模式的行为一字不变）：

1. 默认模式——清占位假向量。挑「caption_zh 非空 ∧ text_vec 仍是占位前缀」的行。
   刷完这些行的占位前缀就不再匹配，所以默认跑法天然幂等：再跑一次找到 0 行即收工。
   入库脚本写的是硬编码占位向量，将来只要它还在写占位值，重复跑本模式即可清干净。
2. --keys 模式——重算任意指定行。从 TSV 清单按四列主键逐行捐行，**绕过占位前缀筛子**。
   凡是「行已经有真向量但描述变了」的情况，默认筛子抓不到，必须走这个入口，例如：
   补写员刚生成新描述的批次、提示词改了、embedding 模型换了、坏 JSON 描述重刷完。
   仍要求 caption_zh 非空（空文本算向量没意义）；主键查不到的行会打印清单，不静默忽略。
   清单每行四个字段，制表符分隔：frame_ts、clip_id、camera_view、frame_id。

用法：
  # 先拿 5 行试水（只算向量 + 出 SQL，不写库）
  probe/.venv/bin/python scripts/backfill_text_vec.py --limit 5

  # 清掉全表占位假向量（写库）
  probe/.venv/bin/python scripts/backfill_text_vec.py --apply

  # 按清单重算指定批次（写库）；--keys 与 --limit 可同时用，取清单前 N 行
  probe/.venv/bin/python scripts/backfill_text_vec.py \\
      --keys scripts/outputs/text_vec_backfill/keys_xxx.tsv --apply

两种模式共用的口径（改动会毁掉检索一致性，勿动）：单条发送、normalize、
dimension=1024、与后端注册一致的 instruction、模长与去重校验、image_vec 原样透传。
"""
import argparse
import json
import os
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pymysql
import requests
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")

TABLE = "dwd_mining_clip_frame_di"
DIM = 1024
# 与 bootstrap_local.sh 注册的 defaultTextInstruction 保持一致：
# 后端查询侧用的就是这句，两侧对称才有区分度（实测见 probe/outputs/verify_text_instruction2.txt）
TEXT_INSTR = "Retrieve front wide driving camera frames matching this scene description."
BASE = (os.environ.get("EMBED_BASE",
        "http://nlb-menvwinygx8x156gke.cn-wulanchabu.nlb.aliyuncsslb.com:8000"
        "/qwen3-vl-embedding-8b"))
OUT_DIR = ROOT / "scripts/outputs/text_vec_backfill"
PLACEHOLDER_LIKE = "[1, 0, 0, 0, 0, 0%"   # 实测占位向量原样读回的前缀，改完后不再匹配 → 天然幂等

SELECT_LIST = f"""frame_ts, clip_id, camera_view, frame_id, frame_offset_ms, storage_type, frame_uri,
       vehicle_id, clip_start_ts, clip_end_ts, city, IFNULL(clip_uri, ''),
       ego_speed, has_takeover, labeled, embedding_ver,
       tags, tags_text, caption_zh, scene,
       CAST(image_vec AS STRING), CAST(text_vec AS STRING)"""

SELECT_SQL = f"""
SELECT {SELECT_LIST}
FROM {TABLE}
WHERE caption_zh <> ''
  AND CAST(text_vec AS STRING) LIKE '{PLACEHOLDER_LIKE}'
ORDER BY clip_id, frame_ts
"""

# 清单模式按四列主键捐行，绕开上面的占位前缀筛子
KEY_SQL = f"SELECT {SELECT_LIST} FROM {TABLE} " \
          "WHERE frame_ts=%s AND clip_id=%s AND camera_view=%s AND frame_id=%s"

COLS = ["frame_ts", "clip_id", "camera_view", "frame_id", "frame_offset_ms", "storage_type",
        "frame_uri", "vehicle_id", "clip_start_ts", "clip_end_ts", "city", "clip_uri",
        "ego_speed", "has_takeover", "labeled", "embedding_ver", "tags", "tags_text",
        "caption_zh", "scene", "image_vec", "text_vec"]


def connect():
    return pymysql.connect(
        host=os.environ["SELECTDB_HOST"],
        port=int(os.environ.get("SELECTDB_PORT", "9030")),
        user=os.environ["SELECTDB_USER"],
        password=os.environ["SELECTDB_PASSWORD"],
        database=os.environ.get("SELECTDB_DATABASE", "test"),
        charset="utf8mb4", connect_timeout=20, read_timeout=300, autocommit=True,
    )


def fmt_dt(value) -> str:
    if isinstance(value, str):
        return value
    if isinstance(value, datetime):
        return value.strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]
    return str(value)


def q(value) -> str:
    """字符串字面量，转义反斜杠和单引号（照抄 caption_front_wide.py 的 sql_quote）。"""
    return "'" + str(value).replace("\\", "\\\\").replace("'", "''") + "'"


def bool_sql(value) -> str:
    return "true" if value in (True, 1, "1", "true", "TRUE") else "false"


def vec_sql(value) -> str:
    text = str(value).strip()
    if not text.startswith("["):
        raise RuntimeError(f"向量列没读回数组字面量: {text[:60]}")
    return text.replace(" ", "")


def health() -> bool:
    try:
        r = requests.get(BASE + "/health", timeout=20)
    except requests.RequestException as exc:
        print(f"探活失败：服务不可达 —— {exc}")
        print("→ 用 curl http://<入口>/-/routes 查路由表确认服务是否停着。")
        return False
    print(f"探活 {BASE}/health → HTTP {r.status_code}  {r.text[:120]}")
    if r.status_code != 200:
        print("→ 服务不在或正在冷加载（503）。等它变 200 再跑，或先问属主。")
        return False
    return True


def embed_texts(texts: list[str]) -> list[list[float]]:
    """纯文字只能走 /embed，走 /embed/base64 会报「缺少 base64 图片」。

    ⚠️ 实测：同一句话，单条调用完全可复现（逐位相同），但放进多条的批量里结果会变
    （最大差 0.0024）。后端 Qwen3VlEmbeddingClient 每次只发一条（List.of(item)），
    查询侧永远是 batch=1。所以这里**必须单条发送**，否则库里的向量和查询的向量不同口径。
    """
    return [embed_one(t) for t in texts]


def embed_one(text: str) -> list[float]:
    payload = {"inputs": [{"text": text, "instruction": TEXT_INSTR}],
               "normalize": True, "dimension": DIM}
    last = None
    for attempt in range(8):
        try:
            resp = requests.post(BASE + "/embed", json=payload, timeout=300)
        except requests.RequestException as exc:
            last = exc
            time.sleep(min(5 * (attempt + 1), 30))
            continue
        if resp.status_code == 503:
            last = RuntimeError(resp.text[:300])
            time.sleep(15)
            continue
        if resp.status_code != 200:
            raise RuntimeError(f"embed HTTP {resp.status_code}: {resp.text[:400]}")
        body = resp.json()
        vectors = body["embeddings"]
        if body.get("dimension") != DIM or len(vectors) != 1:
            raise RuntimeError(f"响应异常 dim={body.get('dimension')} n={len(vectors)}")
        if len(vectors[0]) != DIM:
            raise RuntimeError(f"向量长度 {len(vectors[0])} != {DIM}")
        return vectors[0]
    raise RuntimeError(f"向量化服务不可用: {last}")


def tags_sql(value) -> str:
    """tags 读回来是 JSON 样式字符串 ["a","b"]。解析后用单引号重出，
    跟 ingest_front_wide_day.py 的写法一致，避免标签里含双引号时拼出坏 SQL。"""
    text = str(value or "[]").strip()
    try:
        items = json.loads(text)
        if not isinstance(items, list):
            raise ValueError("not a list")
    except (json.JSONDecodeError, ValueError):
        print(f"  ⚠️ tags 不是合法 JSON，原样带过：{text[:60]}")
        return text.replace(" ", "")
    return "[" + ",".join(q(str(item)) for item in items) + "]"


def scene_sql(value) -> str:
    """scene 是 VARIANT 列，写库时给一个 JSON 字符串字面量（灌库脚本就是这么写 '{}' 的）。
    实测原样读回就是 {}；若将来有内容，校验它是合法 JSON 再带过去，坏值直接停手。"""
    text = str(value if value not in (None, "") else "{}").strip()
    try:
        json.loads(text)
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"scene 不是合法 JSON，停手以免写坏：{text[:80]} —— {exc}")
    return q(text)


def build_sql(row: dict, vec: list[float]) -> tuple[str, str]:
    key = (f"frame_ts = {q(fmt_dt(row['frame_ts']))} "
           f"AND clip_id = {q(row['clip_id'])} "
           f"AND camera_view = {q(row['camera_view'])} "
           f"AND frame_id = {q(str(row['frame_id']))}")
    values = [
        q(fmt_dt(row["frame_ts"])), q(row["clip_id"]), q(row["camera_view"]),
        q(str(row["frame_id"])), str(int(row["frame_offset_ms"])), q(row["storage_type"]),
        q(row["frame_uri"]), q(row["vehicle_id"]),
        q(fmt_dt(row["clip_start_ts"])), q(fmt_dt(row["clip_end_ts"])),
        q(row["city"] or ""), q(row["clip_uri"] or ""),
        str(row["ego_speed"]), bool_sql(row["has_takeover"]), bool_sql(row["labeled"]),
        q(row["embedding_ver"]),
        tags_sql(row["tags"]),
        q(row["tags_text"] or ""), q(row["caption_zh"]),
        scene_sql(row["scene"]),                      # 实测原样读回就是 {}，非空时原样带过
        vec_sql(row["image_vec"]),                       # 图片向量必须原样带过去
        "[" + ",".join(f"{v:.8f}" for v in vec) + "]",   # 新的文字向量
    ]
    insert = f"INSERT INTO {TABLE} VALUES (" + ", ".join(values) + ")"
    return f"DELETE FROM {TABLE} WHERE {key};", insert + ";"


def load_keys(path: Path) -> list[tuple[str, str, str, str]]:
    """读四列主键清单，每行 frame_ts、clip_id、camera_view、frame_id，制表符分隔。"""
    keys = []
    for lineno, line in enumerate(path.read_text().splitlines(), start=1):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        parts = line.split("\t")
        if len(parts) < 4:
            raise SystemExit(f"清单 {path} 第 {lineno} 行不是四个制表符分隔字段：{line[:80]}")
        keys.append(tuple(p.strip() for p in parts[:4]))
    return keys


def rows_from_keys(cur, keys: list[tuple[str, str, str, str]]):
    """按主键逐行捐行，绕开占位前缀筛子。查不到和描述为空的都要报出来。"""
    rows, missing, empty_caption = [], [], []
    for frame_ts, clip_id, camera_view, frame_id in keys:
        cur.execute(KEY_SQL, (frame_ts, clip_id, camera_view, frame_id))
        raw = cur.fetchone()
        if raw is None:
            missing.append((frame_ts, clip_id, camera_view, frame_id))
            continue
        row = dict(zip(COLS, raw))
        if not str(row["caption_zh"] or "").strip():
            empty_caption.append(str(row["frame_id"]))
            continue
        rows.append(row)
    return rows, missing, empty_caption


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0, help="只处理前 N 行，0=全部")
    ap.add_argument("--batch", type=int, default=32, help="只控制进度打印和送数分组，不影响单条发送")
    ap.add_argument("--apply", action="store_true",
                    help="真的写库。必须先取得数据负责人授权，且先备份原行。")
    ap.add_argument("--keys", type=Path,
                    help="按清单逐行捐行，绕开占位前缀筛子；"
                         "每行 frame_ts、clip_id、camera_view、frame_id，制表符分隔")
    args = ap.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone(timedelta(hours=8))).strftime("%Y%m%d_%H%M%S")

    print("=" * 70)
    print(f"筛行：{'清单模式 ' + str(args.keys) + '（绕过占位前缀）' if args.keys else '默认模式（caption_zh 非空且 text_vec 仍是占位向量）'}")
    print(f"写库：{'是（--apply）' if args.apply else '否，只算向量 + 生成 SQL'}")
    print("=" * 70)

    if not health():
        raise SystemExit(1)

    conn = connect()
    cur = conn.cursor()
    if args.keys:
        keys = load_keys(args.keys)
        if args.limit:
            keys = keys[:args.limit]
        print(f"清单主键 {len(keys)} 行，开始按主键捐行...")
        rows, missing, empty_caption = rows_from_keys(cur, keys)
        print(f"待回填行数：{len(rows)}（按主键捐到且 caption_zh 非空）")
        if empty_caption:
            print(f"⚠️ 跳过 {len(empty_caption)} 行描述为空——空文本算向量没意义，不写库")
            for fid in empty_caption[:20]:
                print(f"   空描述 frame_id={fid}")
            if len(empty_caption) > 20:
                print(f"   ...另 {len(empty_caption) - 20} 行")
        if missing:
            print(f"✗ 清单里有 {len(missing)} 个主键在表中查不到，未处理：")
            for m in missing[:20]:
                print("   查不到:", m)
            if len(missing) > 20:
                print(f"   ...另 {len(missing) - 20} 个")
    else:
        sql = SELECT_SQL + (" LIMIT %s" % args.limit if args.limit else "")
        cur.execute(sql)
        labels = [d[0].lower() for d in cur.description]
        raw = cur.fetchall()
        rows = [dict(zip(COLS, r)) for r in raw]
        print(f"待回填行数：{len(rows)}（caption_zh 非空且 text_vec 仍是占位向量）")
    if not rows:
        print("没有需要处理的行，收工。")
        cur.close(); conn.close()
        return

    clips = len({r["clip_id"] for r in rows})
    print(f"覆盖 {clips} 个片段")

    # 先全部算完再写，避免算到一半失败留下半成品
    print(f"\n[1/3] 给 {len(rows)} 条描述发号码（每批 {args.batch} 条，串行不抢卡）...")
    vectors: list[list[float]] = []
    t0 = time.time()
    for start in range(0, len(rows), args.batch):
        chunk = rows[start:start + args.batch]
        vectors.extend(embed_texts([r["caption_zh"] for r in chunk]))
        done = start + len(chunk)
        el = time.time() - t0
        print(f"  {done}/{len(rows)}  已用 {el:.0f}s  预计总 {el / done * len(rows):.0f}s",
              flush=True)
    embed_secs = time.time() - t0
    print(f"  发号码完成，耗时 {embed_secs:.1f}s（{embed_secs / len(rows) * 1000:.0f} 毫秒/条）")

    # 校验：不同向量数应当等于不同描述数（描述本身有重复是正常的，向量跟着重复才对）
    uniq = {tuple(round(v, 8) for v in vec) for vec in vectors}
    distinct_caps = len({r["caption_zh"] for r in rows})
    norms = [sum(v * v for v in vec) ** 0.5 for vec in vectors]
    print(f"\n[2/3] 校验：不同描述 {distinct_caps} 条 → 不同向量 {len(uniq)} 个"
          f"  模长范围 = {min(norms):.6f} ~ {max(norms):.6f}")
    if len(uniq) < distinct_caps:
        raise SystemExit(f"✗ 有 {distinct_caps - len(uniq)} 条不同的描述算出了相同向量，"
                         "说明发号码环节有问题，停手。")
    if len(uniq) > distinct_caps:
        print(f"  ⚠️ 向量比不同描述多 {len(uniq) - distinct_caps} 个——"
              "若已改成单条发送仍存在，需查服务侧精度；不影响写库。")
    if not (0.95 < min(norms) and max(norms) < 1.05):
        raise SystemExit("✗ 模长偏离 1 太多，说明 normalize 没生效，停手。")

    pairs = [build_sql(row, vec) for row, vec in zip(rows, vectors)]
    sql_path = OUT_DIR / f"backfill_{stamp}.sql"
    bak_path = OUT_DIR / f"备份原行_{stamp}.json"
    sql_path.write_text(
        "-- 由 scripts/backfill_text_vec.py 生成\n"
        f"-- instruction: {TEXT_INSTR}\n"
        f"-- 行数: {len(pairs)}\n"
        "-- 注意：DUPLICATE KEY 不能 UPDATE，故每行是 DELETE + INSERT 成对；"
        "两条之间有无可见窗口，建议低峰期跑。\n"
        + "\n".join(f"{d}\n{i}" for d, i in pairs) + "\n", encoding="utf-8")
    bak_path.write_text(json.dumps(
        [{k: (fmt_dt(v) if isinstance(v, datetime) else
              (str(v) if not isinstance(v, (int, float, bool, str, type(None)) ) else v))
          for k, v in r.items()} for r in rows],
        ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"\n[3/3] 产物：\n  SQL   {sql_path}\n  备份  {bak_path}")

    if not args.apply:
        print("\n" + "=" * 70)
        print("本次没有写库。要写库请你自己执行：")
        print(f"  probe/.venv/bin/python scripts/backfill_text_vec.py --apply")
        print("或直接跑 SQL 文件：")
        print(f"  mysql -h <SELECTDB_HOST> -P 9030 -u test -p test < {sql_path}")
        print("=" * 70)
        cur.close(); conn.close()
        return

    cur.execute(f"SELECT COUNT(DISTINCT CAST(text_vec AS STRING)), COUNT(*) FROM {TABLE}")
    base_vec_distinct, base_rows = cur.fetchone()
    print(f"写库前基线：全表 text_vec 去重 {base_vec_distinct}，全表行数 {base_rows}")

    print(f"\n⚠️ 即将写库 {len(pairs)} 行（每行先删后插）。10 秒内 Ctrl-C 可中止...")
    time.sleep(10)
    t1 = time.time()
    ok = 0
    for index, (del_sql, ins_sql) in enumerate(pairs, start=1):
        try:
            cur.execute(del_sql)
            cur.execute(ins_sql)
            ok += 1
        except Exception as exc:
            print(f"✗ 第 {index} 行失败（clip={pairs[index-1][0][:80]}）：{exc}")
            print(f"  已成功 {ok}/{len(pairs)}。脚本停在第 {index} 行，"
                  f"重跑会自动跳过已完成的（因为占位向量条件不再匹配）。")
            raise
        if index % 50 == 0 or index == len(pairs):
            el = time.time() - t1
            print(f"  写库 {index}/{len(pairs)}  已用 {el:.0f}s "
                  f"  预计总 {el / index * len(pairs):.0f}s", flush=True)
    print(f"\n写库完成：{ok}/{len(pairs)} 行，耗时 {time.time() - t1:.0f}s")

    cur.execute(f"SELECT COUNT(DISTINCT CAST(text_vec AS STRING)) FROM {TABLE}")
    print(f"复核：全表 text_vec 去重数 = {cur.fetchone()[0]}（写库前 = {base_vec_distinct}）")
    cur.execute(f"SELECT COUNT(*) FROM {TABLE}")
    print(f"复核：全表行数 = {cur.fetchone()[0]}（写库前 = {base_rows}，必须不变）")
    cur.close()
    conn.close()


if __name__ == "__main__":
    main()