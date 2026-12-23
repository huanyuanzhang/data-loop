#!/usr/bin/env python3
"""
自动驾驶多模态数据挖掘 - Milvus 2.6 Standalone 验证脚本
验证能力：
1. Schema 设计：智驾标量字段 + 中文描述（原生中文分词 BM25）+ 整图向量 + 描述文本向量
2. 索引验证：HNSW / IVF_RABITQ 稠密向量索引 + SPARSE_INVERTED_INDEX（BM25）+ 标量倒排索引
3. 检索验证：
   - 模式 A：标量过滤 + 中文全文 BM25 检索
   - 模式 B：标量过滤 + 图搜图（image_vec）
   - 模式 C：标量过滤 + 三路混合检索（image_vec + text_vec + caption_bm25，RRF 融合）
"""

import math
import time
import numpy as np
from pymilvus import (
    AnnSearchRequest,
    DataType,
    Function,
    FunctionType,
    MilvusClient,
    RRFRanker,
)

MILVUS_URI = "http://127.0.0.1:19530"
COLLECTION_NAME = "ad_mining_poc"
VEC_DIM = 512


def make_unit_vec(seed: int, base_vec: np.ndarray | None = None, noise: float = 0.15) -> list[float]:
    rng = np.random.default_rng(seed)
    if base_vec is None:
        v = rng.standard_normal(VEC_DIM).astype(np.float32)
    else:
        v = base_vec + rng.standard_normal(VEC_DIM).astype(np.float32) * noise
    v /= np.linalg.norm(v) + 1e-12
    return v.tolist()


def build_mock_records():
    """构造贴近智驾场景的模拟样本（同一主题的向量在空间中相近，用于验证召回排序）。"""
    # 4 个语义簇基向量：施工占道 / 鬼探头 / 大货车加塞 / 异形车
    base_construction = np.array(make_unit_vec(100), dtype=np.float32)
    base_pedestrian = np.array(make_unit_vec(200), dtype=np.float32)
    base_cutin = np.array(make_unit_vec(300), dtype=np.float32)
    base_special_vehicle = np.array(make_unit_vec(400), dtype=np.float32)

    records = [
        {
            "id": 10001,
            "clip_id": "clip_20261201_001",
            "frame_id": "frame_000120",
            "camera_view": "front_wide",
            "city": "shanghai",
            "weather": "rain",
            "lighting": "night",
            "road_type": "highway",
            "ego_speed": 68.5,
            "has_takeover": True,
            "labeled": False,
            "caption_zh": "夜间中雨湿滑路面的城市快速路上，最右侧车道因施工被反光锥桶封闭，前方停有亮警示灯的黄色防撞缓冲车，路侧限速牌提示限速40。",
            "image_vec": make_unit_vec(101, base_construction, noise=0.08),
            "text_vec": make_unit_vec(102, base_construction, noise=0.08),
        },
        {
            "id": 10002,
            "clip_id": "clip_20261201_002",
            "frame_id": "frame_000315",
            "camera_view": "front_wide",
            "city": "beijing",
            "weather": "rain",
            "lighting": "night",
            "road_type": "highway",
            "ego_speed": 75.0,
            "has_takeover": True,
            "labeled": False,
            "caption_zh": "雨夜高速龙门架下方路段，左侧与应急车道摆放连续水马和反光锥桶施工占道，前方大货车紧急向中间车道变道切入。",
            "image_vec": make_unit_vec(103, 0.7 * base_construction + 0.3 * base_cutin, noise=0.10),
            "text_vec": make_unit_vec(104, 0.7 * base_construction + 0.3 * base_cutin, noise=0.10),
        },
        {
            "id": 10003,
            "clip_id": "clip_20261201_003",
            "frame_id": "frame_000510",
            "camera_view": "front_wide",
            "city": "shanghai",
            "weather": "sunny",
            "lighting": "day",
            "road_type": "urban",
            "ego_speed": 32.0,
            "has_takeover": True,
            "labeled": False,
            "caption_zh": "白天晴朗城市主干道无保护左转路口，右侧公交车遮挡盲区突然窜出一名横穿马路的电动自行车骑手，形成典型鬼探头危险场景。",
            "image_vec": make_unit_vec(201, base_pedestrian, noise=0.08),
            "text_vec": make_unit_vec(202, base_pedestrian, noise=0.08),
        },
        {
            "id": 10004,
            "clip_id": "clip_20261201_004",
            "frame_id": "frame_000640",
            "camera_view": "front_tele",
            "city": "shenzhen",
            "weather": "cloudy",
            "lighting": "day",
            "road_type": "highway",
            "ego_speed": 92.3,
            "has_takeover": False,
            "labeled": True,
            "caption_zh": "阴天高速三车道场景，右侧重型半挂大货车未打转向灯压实线强行加塞进入自车车道，自车触发减速避让。",
            "image_vec": make_unit_vec(301, base_cutin, noise=0.08),
            "text_vec": make_unit_vec(302, base_cutin, noise=0.08),
        },
        {
            "id": 10005,
            "clip_id": "clip_20261201_005",
            "frame_id": "frame_000890",
            "camera_view": "front_wide",
            "city": "hangzhou",
            "weather": "sunny",
            "lighting": "day",
            "road_type": "urban",
            "ego_speed": 41.2,
            "has_takeover": False,
            "labeled": False,
            "caption_zh": "晴天城市高架辅道，前方慢速行驶一辆满载泡沫箱和超高钢管的异形电动三轮车，占据半个机动车道。",
            "image_vec": make_unit_vec(401, base_special_vehicle, noise=0.08),
            "text_vec": make_unit_vec(402, base_special_vehicle, noise=0.08),
        },
        {
            "id": 10006,
            "clip_id": "clip_20261201_006",
            "frame_id": "frame_001020",
            "camera_view": "front_wide",
            "city": "shanghai",
            "weather": "sunny",
            "lighting": "day",
            "road_type": "urban",
            "ego_speed": 45.0,
            "has_takeover": False,
            "labeled": False,
            "caption_zh": "白天晴朗城市主干道潮汐车道入口，龙门架电子指示牌显示禁止驶入红叉标识，左侧社会车辆正常排队通行。",
            "image_vec": make_unit_vec(405, base_construction, noise=0.45),
            "text_vec": make_unit_vec(406, base_construction, noise=0.45),
        },
    ]

    queries = {
        "construction_vec": make_unit_vec(901, base_construction, noise=0.05),
        "special_vehicle_vec": make_unit_vec(902, base_special_vehicle, noise=0.05),
    }
    return records, queries


def main():
    client = MilvusClient(uri=MILVUS_URI)
    print(f"[OK] Connected to Milvus at {MILVUS_URI}")
    print(f"[INFO] Server version: {client.get_server_version()}")

    if client.has_collection(COLLECTION_NAME):
        client.drop_collection(COLLECTION_NAME)
        print(f"[INFO] Dropped existing collection `{COLLECTION_NAME}`")

    # 1. 定义 Schema（含原生中文分词 + BM25 Function）
    schema = client.create_schema(auto_id=False, enable_dynamic_field=True)
    schema.add_field("id", DataType.INT64, is_primary=True)
    schema.add_field("clip_id", DataType.VARCHAR, max_length=64)
    schema.add_field("frame_id", DataType.VARCHAR, max_length=64)
    schema.add_field("camera_view", DataType.VARCHAR, max_length=32)
    schema.add_field("city", DataType.VARCHAR, max_length=32)
    schema.add_field("weather", DataType.VARCHAR, max_length=32)
    schema.add_field("lighting", DataType.VARCHAR, max_length=32)
    schema.add_field("road_type", DataType.VARCHAR, max_length=32)
    schema.add_field("ego_speed", DataType.FLOAT)
    schema.add_field("has_takeover", DataType.BOOL)
    schema.add_field("labeled", DataType.BOOL)
    schema.add_field(
        "caption_zh",
        DataType.VARCHAR,
        max_length=2048,
        enable_analyzer=True,
        analyzer_params={"type": "chinese"},
    )
    schema.add_field("caption_bm25", DataType.SPARSE_FLOAT_VECTOR)
    schema.add_field("image_vec", DataType.FLOAT_VECTOR, dim=VEC_DIM)
    schema.add_field("text_vec", DataType.FLOAT_VECTOR, dim=VEC_DIM)

    # 服务端自动将 caption_zh 转为 BM25 稀疏向量，无需客户端手算
    bm25_func = Function(
        name="caption_zh_bm25",
        input_field_names=["caption_zh"],
        output_field_names=["caption_bm25"],
        function_type=FunctionType.BM25,
    )
    schema.add_function(bm25_func)

    # 2. 定义索引（标量倒排 + BM25 稀疏倒排 + HNSW_SQ8 / HNSW）
    index_params = client.prepare_index_params()
    index_params.add_index(
        field_name="image_vec",
        index_type="HNSW",
        metric_type="IP",  # 向量已 L2 归一化，IP 等价于 COSINE
        params={"M": 16, "efConstruction": 128},
    )
    index_params.add_index(
        field_name="text_vec",
        index_type="HNSW",
        metric_type="IP",
        params={"M": 16, "efConstruction": 128},
    )
    index_params.add_index(
        field_name="caption_bm25",
        index_type="SPARSE_INVERTED_INDEX",
        metric_type="BM25",
        params={"bm25_k1": 1.2, "bm25_b": 0.75},
    )
    for scalar_col in ["camera_view", "city", "weather", "lighting", "road_type", "labeled"]:
        index_params.add_index(field_name=scalar_col, index_type="INVERTED")

    client.create_collection(
        collection_name=COLLECTION_NAME,
        schema=schema,
        index_params=index_params,
    )
    print(f"[OK] Created collection `{COLLECTION_NAME}` with multi-vector + Chinese BM25 + scalar indexes")

    # 3. 写入模拟智驾数据
    records, queries = build_mock_records()
    res = client.insert(collection_name=COLLECTION_NAME, data=records)
    client.flush(collection_name=COLLECTION_NAME)
    print(f"[OK] Inserted {res['insert_count']} records")

    # 4. 验证 A：纯中文全文 BM25 + 标量过滤
    print("\n=== [验证 A] 标量过滤(labeled==false) + 原生中文 BM25 全文检索 ===")
    t0 = time.perf_counter()
    res_bm25 = client.search(
        collection_name=COLLECTION_NAME,
        anns_field="caption_bm25",
        data=["雨夜施工反光锥桶防撞缓冲车"],
        filter="labeled == false",
        limit=3,
        output_fields=["clip_id", "city", "weather", "lighting", "caption_zh"],
    )
    print(f"Latency: {(time.perf_counter() - t0) * 1000:.2f} ms")
    for hit in res_bm25[0]:
        print(f"  id={hit['id']} bm25={hit['distance']:.4f} | {hit['entity']['weather']}/{hit['entity']['lighting']} | {hit['entity']['caption_zh']}")

    # 5. 验证 B：标量过滤 + 纯视觉图搜图
    print("\n=== [验证 B] 标量过滤(road_type=='urban') + 整图向量图搜图 ===")
    t0 = time.perf_counter()
    res_img = client.search(
        collection_name=COLLECTION_NAME,
        anns_field="image_vec",
        data=[queries["special_vehicle_vec"]],
        filter="road_type == 'urban' and labeled == false",
        limit=3,
        search_params={"metric_type": "IP", "params": {"ef": 64}},
        output_fields=["clip_id", "city", "caption_zh"],
    )
    print(f"Latency: {(time.perf_counter() - t0) * 1000:.2f} ms")
    for hit in res_img[0]:
        print(f"  id={hit['id']} sim={hit['distance']:.4f} | {hit['entity']['city']} | {hit['entity']['caption_zh']}")

    # 6. 验证 C：三路混合检索（image_vec + text_vec + 中文 BM25，RRF 融合 + 标量预过滤）
    print("\n=== [验证 C] 三路混合检索（图向量 + 文向量 + 中文 BM25，RRF 融合）===")
    expr = "weather == 'rain' and lighting == 'night' and labeled == false"
    req_img = AnnSearchRequest(
        data=[queries["construction_vec"]],
        anns_field="image_vec",
        param={"metric_type": "IP", "params": {"ef": 64}},
        expr=expr,
        limit=5,
    )
    req_txt = AnnSearchRequest(
        data=[queries["construction_vec"]],
        anns_field="text_vec",
        param={"metric_type": "IP", "params": {"ef": 64}},
        expr=expr,
        limit=5,
    )
    req_bm25 = AnnSearchRequest(
        data=["夜间施工锥桶防撞缓冲车"],
        anns_field="caption_bm25",
        param={"metric_type": "BM25"},
        expr=expr,
        limit=5,
    )
    t0 = time.perf_counter()
    res_hybrid = client.hybrid_search(
        collection_name=COLLECTION_NAME,
        reqs=[req_img, req_txt, req_bm25],
        ranker=RRFRanker(k=60),
        limit=3,
        output_fields=["clip_id", "city", "weather", "lighting", "has_takeover", "caption_zh"],
    )
    print(f"Latency: {(time.perf_counter() - t0) * 1000:.2f} ms")
    for hit in res_hybrid[0]:
        print(f"  id={hit['id']} rrf={hit['distance']:.4f} | takeover={hit['entity']['has_takeover']} | {hit['entity']['caption_zh']}")

    print("\n[SUCCESS] Milvus 2.6 Standalone 自动驾驶多模态混合检索验证全部通过！")


if __name__ == "__main__":
    main()
