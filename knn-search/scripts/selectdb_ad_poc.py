#!/usr/bin/env python3
"""
自动驾驶多模态数据挖掘 - SelectDB (Apache Doris 4.x / SelectDB 26.x) 验证脚本

连接信息从项目根目录 .env 读取（SELECTDB_HOST / PORT / USER / PASSWORD / DATABASE）。
命令行参数可覆盖环境变量：
  python scripts/selectdb_ad_poc.py
"""

import argparse
import os
import time
from pathlib import Path

import numpy as np
import pymysql
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

VEC_DIM = 512


def make_unit_vec(seed: int, base_vec: np.ndarray | None = None, noise: float = 0.15) -> list[float]:
    rng = np.random.default_rng(seed)
    if base_vec is None:
        v = rng.standard_normal(VEC_DIM).astype(np.float32)
    else:
        v = base_vec + rng.standard_normal(VEC_DIM).astype(np.float32) * noise
    v /= np.linalg.norm(v) + 1e-12
    return [round(float(x), 6) for x in v]


def vec_literal(vec: list[float]) -> str:
    return "[" + ",".join(f"{x:.6f}" for x in vec) + "]"


def build_mock_records():
    base_construction = np.array(make_unit_vec(100), dtype=np.float32)
    base_pedestrian = np.array(make_unit_vec(200), dtype=np.float32)
    base_cutin = np.array(make_unit_vec(300), dtype=np.float32)
    base_special_vehicle = np.array(make_unit_vec(400), dtype=np.float32)

    records = [
        (
            10001, "clip_20261201_001", "frame_000120", "front_wide", "shanghai",
            "rain", "night", "highway", 68.5, 1, 0,
            "夜间中雨湿滑路面的城市快速路上，最右侧车道因施工被反光锥桶封闭，前方停有亮警示灯的黄色防撞缓冲车，路侧限速牌提示限速40。",
            make_unit_vec(101, base_construction, 0.08),
            make_unit_vec(102, base_construction, 0.08),
        ),
        (
            10002, "clip_20261201_002", "frame_000315", "front_wide", "beijing",
            "rain", "night", "highway", 75.0, 1, 0,
            "雨夜高速龙门架下方路段，左侧与应急车道摆放连续水马和反光锥桶施工占道，前方大货车紧急向中间车道变道切入。",
            make_unit_vec(103, 0.7 * base_construction + 0.3 * base_cutin, 0.10),
            make_unit_vec(104, 0.7 * base_construction + 0.3 * base_cutin, 0.10),
        ),
        (
            10003, "clip_20261201_003", "frame_000510", "front_wide", "shanghai",
            "sunny", "day", "urban", 32.0, 1, 0,
            "白天晴朗城市主干道无保护左转路口，右侧公交车遮挡盲区突然窜出一名横穿马路的电动自行车骑手，形成典型鬼探头危险场景。",
            make_unit_vec(201, base_pedestrian, 0.08),
            make_unit_vec(202, base_pedestrian, 0.08),
        ),
        (
            10004, "clip_20261201_004", "frame_000640", "front_tele", "shenzhen",
            "cloudy", "day", "highway", 92.3, 0, 1,
            "阴天高速三车道场景，右侧重型半挂大货车未打转向灯压实线强行加塞进入自车车道，自车触发减速避让。",
            make_unit_vec(301, base_cutin, 0.08),
            make_unit_vec(302, base_cutin, 0.08),
        ),
        (
            10005, "clip_20261201_005", "frame_000890", "front_wide", "hangzhou",
            "sunny", "day", "urban", 41.2, 0, 0,
            "晴天城市高架辅道，前方慢速行驶一辆满载泡沫箱和超高钢管的异形电动三轮车，占据半个机动车道。",
            make_unit_vec(401, base_special_vehicle, 0.08),
            make_unit_vec(402, base_special_vehicle, 0.08),
        ),
    ]
    queries = {
        "construction_vec": make_unit_vec(901, base_construction, 0.05),
        "special_vehicle_vec": make_unit_vec(902, base_special_vehicle, 0.05),
    }
    return records, queries


def rrf_fuse(ranked_lists: list[list[int]], k: int = 60) -> list[tuple[int, float]]:
    scores: dict[int, float] = {}
    for lst in ranked_lists:
        for rank, doc_id in enumerate(lst, start=1):
            scores[doc_id] = scores.get(doc_id, 0.0) + 1.0 / (k + rank)
    return sorted(scores.items(), key=lambda x: x[1], reverse=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default=os.environ.get("SELECTDB_HOST"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("SELECTDB_PORT", "9030")))
    parser.add_argument("--user", default=os.environ.get("SELECTDB_USER"))
    parser.add_argument("--password", default=os.environ.get("SELECTDB_PASSWORD"))
    parser.add_argument("--database", default=os.environ.get("SELECTDB_DATABASE", "test"))
    args = parser.parse_args()
    missing = [name for name, value in (
        ("SELECTDB_HOST", args.host),
        ("SELECTDB_USER", args.user),
        ("SELECTDB_PASSWORD", args.password),
    ) if not value]
    if missing:
        raise SystemExit(f"缺少连接配置: {', '.join(missing)}。请在项目根目录 .env 中填写。")

    conn = pymysql.connect(
        host=args.host,
        port=args.port,
        user=args.user,
        password=args.password,
        database=args.database,
        charset="utf8mb4",
        connect_timeout=15,
        autocommit=True,
    )
    cur = conn.cursor()
    cur.execute("SELECT VERSION()")
    version = cur.fetchone()[0]
    print(f"[OK] Connected to SelectDB: {version}")

    # 1. 建验证表（优先尝试带 ANN 索引；若版本低于 4.0/26.0 自动提示）
    cur.execute("DROP TABLE IF EXISTS ad_mining_poc")
    ddl_with_ann = f"""
    CREATE TABLE ad_mining_poc (
        id              BIGINT          NOT NULL,
        clip_id         VARCHAR(64)     NOT NULL,
        frame_id        VARCHAR(64)     NOT NULL,
        camera_view     VARCHAR(32)     NOT NULL,
        city            VARCHAR(32)     NOT NULL,
        weather         VARCHAR(32)     NOT NULL,
        lighting        VARCHAR(32)     NOT NULL,
        road_type       VARCHAR(32)     NOT NULL,
        ego_speed       FLOAT           NOT NULL,
        has_takeover    BOOLEAN         NOT NULL,
        labeled         BOOLEAN         NOT NULL,
        caption_zh      STRING          NOT NULL,
        image_vec       ARRAY<FLOAT>    NOT NULL,
        text_vec        ARRAY<FLOAT>    NOT NULL,
        INDEX idx_camera_view (camera_view) USING INVERTED,
        INDEX idx_city        (city)        USING INVERTED,
        INDEX idx_weather     (weather)     USING INVERTED,
        INDEX idx_lighting    (lighting)    USING INVERTED,
        INDEX idx_road_type   (road_type)   USING INVERTED,
        INDEX idx_labeled     (labeled)     USING INVERTED,
        INDEX idx_caption_zh  (caption_zh)  USING INVERTED PROPERTIES ("parser" = "chinese", "support_phrase" = "true"),
        INDEX idx_image_vec   (image_vec)   USING ANN PROPERTIES ("index_type"="hnsw", "metric_type"="inner_product", "dim"="{VEC_DIM}", "quantizer"="sq8"),
        INDEX idx_text_vec    (text_vec)    USING ANN PROPERTIES ("index_type"="hnsw", "metric_type"="inner_product", "dim"="{VEC_DIM}", "quantizer"="sq8")
    )
    ENGINE=OLAP
    DUPLICATE KEY(id)
    DISTRIBUTED BY HASH(id) BUCKETS 8
    PROPERTIES ("replication_num" = "1")
    """
    has_ann = True
    try:
        cur.execute(ddl_with_ann)
        print("[OK] Created `test.ad_mining_poc` WITH ANN + Chinese Inverted Index!")
    except Exception as e:
        has_ann = False
        print(f"[WARN] 创建 ANN 索引失败（当前实例可能低于 SelectDB 26.x / Doris 4.0）: {e}")
        print("[INFO] 回退创建仅含中文倒排索引 + 向量数组列的验证表...")
        ddl_fallback = """
        CREATE TABLE ad_mining_poc (
            id BIGINT NOT NULL, clip_id VARCHAR(64) NOT NULL, frame_id VARCHAR(64) NOT NULL,
            camera_view VARCHAR(32) NOT NULL, city VARCHAR(32) NOT NULL, weather VARCHAR(32) NOT NULL,
            lighting VARCHAR(32) NOT NULL, road_type VARCHAR(32) NOT NULL, ego_speed FLOAT NOT NULL,
            has_takeover BOOLEAN NOT NULL, labeled BOOLEAN NOT NULL, caption_zh STRING NOT NULL,
            image_vec ARRAY<FLOAT> NOT NULL, text_vec ARRAY<FLOAT> NOT NULL,
            INDEX idx_weather (weather) USING INVERTED,
            INDEX idx_lighting (lighting) USING INVERTED,
            INDEX idx_labeled (labeled) USING INVERTED,
            INDEX idx_caption_zh (caption_zh) USING INVERTED PROPERTIES ("parser" = "chinese", "support_phrase" = "true")
        ) ENGINE=OLAP DUPLICATE KEY(id) DISTRIBUTED BY HASH(id) BUCKETS 8 PROPERTIES ("replication_num" = "1")
        """
        cur.execute(ddl_fallback)

    # 2. 插入模拟数据
    records, queries = build_mock_records()
    for r in records:
        sql = (
            "INSERT INTO ad_mining_poc VALUES ("
            f"{r[0]}, '{r[1]}', '{r[2]}', '{r[3]}', '{r[4]}', '{r[5]}', '{r[6]}', '{r[7]}', "
            f"{r[8]}, {r[9]}, {r[10]}, '{r[11]}', {vec_literal(r[12])}, {vec_literal(r[13])})"
        )
        cur.execute(sql)
    print(f"[OK] Inserted {len(records)} rows into test.ad_mining_poc")

    # 3. 验证 A：中文全文检索（尝试 BM25 score()，若不支持则退化为 MATCH_ANY）
    print("\n=== [验证 A] 中文全文检索 ===")
    t0 = time.perf_counter()
    try:
        cur.execute(
            """
            SELECT id, clip_id, score() AS bm25, caption_zh
            FROM ad_mining_poc
            WHERE labeled = 0 AND caption_zh MATCH_ANY '施工 锥桶 防撞缓冲车'
            ORDER BY bm25 DESC
            LIMIT 5
            """
        )
        rows_bm25 = cur.fetchall()
        print(f"BM25 Latency: {(time.perf_counter() - t0) * 1000:.2f} ms")
        for row in rows_bm25:
            print(f"  id={row[0]} bm25={row[2]:.4f} | {row[3]}")
    except Exception as e:
        print(f"[WARN] score() 不可用，回退 MATCH_ANY: {e}")
        cur.execute(
            """
            SELECT id, clip_id, 1.0 AS bm25, caption_zh
            FROM ad_mining_poc
            WHERE labeled = 0 AND caption_zh MATCH_ANY '施工 锥桶 防撞缓冲车'
            LIMIT 5
            """
        )
        rows_bm25 = cur.fetchall()
        for row in rows_bm25:
            print(f"  id={row[0]} | {row[3]}")

    # 4. 验证 B：标量+全文前过滤 + ANN 向量检索
    if has_ann:
        print("\n=== [验证 B] 标量+全文前过滤 + HNSW ANN 向量检索 ===")
        qvec = vec_literal(queries["construction_vec"])
        t0 = time.perf_counter()
        cur.execute(
            f"""
            SELECT id, clip_id, inner_product_approximate(image_vec, {qvec}) AS sim, caption_zh
            FROM ad_mining_poc
            WHERE weather = 'rain' AND lighting = 'night' AND labeled = 0
              AND caption_zh MATCH_ANY '施工 锥桶'
            ORDER BY sim DESC
            LIMIT 5
            """
        )
        rows_ann = cur.fetchall()
        print(f"ANN Latency: {(time.perf_counter() - t0) * 1000:.2f} ms")
        for row in rows_ann:
            print(f"  id={row[0]} sim={row[2]:.4f} | {row[3]}")

        # 5. 验证 C：应用层多路 RRF 融合（BM25 + image_vec + text_vec）
        print("\n=== [验证 C] 多路召回 + 应用层 RRF 融合 ===")
        cur.execute(
            f"""
            SELECT id, inner_product_approximate(text_vec, {qvec}) AS sim
            FROM ad_mining_poc
            WHERE weather = 'rain' AND lighting = 'night' AND labeled = 0
            ORDER BY sim DESC
            LIMIT 5
            """
        )
        rows_txt = cur.fetchall()
        fused = rrf_fuse([
            [r[0] for r in rows_bm25],
            [r[0] for r in rows_ann],
            [r[0] for r in rows_txt],
        ])
        for doc_id, score in fused:
            print(f"  id={doc_id} rrf_score={score:.4f}")

    cur.close()
    conn.close()


if __name__ == "__main__":
    main()
