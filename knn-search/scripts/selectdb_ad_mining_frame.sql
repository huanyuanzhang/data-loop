-- =====================================================================
-- 表名：ad_mining_frame
-- 粒度：一行 = 一个 Clip 的一路相机在一个时间戳上的一帧
-- 方案：方案 A（单宽表，离线 Parquet 分阶段产出 -> Join 拼齐 -> 一次性批量入库）
--       - Stage 0：抽帧 + Clip/车端元数据 -> meta.parquet
--       - Stage 1：Qwen/Qwen3-VL-Embedding-8B 编图 -> img_vec.parquet
--       - Stage 2：Qwen/Qwen3-VL-8B-Instruct（或 30B-A3B）生成描述/标签/场景 -> caption.parquet
--       - Stage 3：Qwen/Qwen3-VL-Embedding-8B 编文本描述 -> txt_vec.parquet
--       - 离线按 (clip_id, camera_view, frame_id) Join 后通过 Broker/S3 Load 写入本表；
--         若单独升级某一阶段模型，离线重算后按天分区 INSERT OVERWRITE PARTITION 覆盖。
-- 向量：Qwen/Qwen3-VL-Embedding-8B 原生 4096 维，支持 MRL 截断（64~4096）。
--       本表默认截断至 1024 维并在写入前做 L2 归一化（若需 2048/4096 维，同步改 dim 即可）。
-- 要求：SelectDB 26.x / Apache Doris 4.0+。向量列必须 NOT NULL 且长度严格等于 ANN 索引 dim。
-- =====================================================================

CREATE TABLE IF NOT EXISTS ad_mining_frame (
    -- 1. 主键排序列 + Frame 基础信息（DUPLICATE KEY 须位于表定义最前且顺序一致）
    frame_ts        DATETIME(3)     NOT NULL COMMENT '帧采集时间戳，精确到毫秒（按天自动分区列）',
    clip_id         VARCHAR(128)    NOT NULL COMMENT 'Clip 唯一标识，表示一次连续采集片段',
    camera_view     VARCHAR(32)     NOT NULL COMMENT '相机视角，如 front_wide、front_tele、rear',
    frame_id        VARCHAR(64)     NOT NULL COMMENT '帧标识，在同一 Clip、同一相机内唯一',
    frame_offset_ms INT             NOT NULL COMMENT '相对 clip_start_ts 的毫秒偏移，便于前端视频定位',
    storage_type    VARCHAR(8)      NOT NULL COMMENT '帧文件所在对象存储，取值 oss 或 bos',
    frame_uri       VARCHAR(1024)   NOT NULL COMMENT '该帧图像文件地址。OSS 写 oss://bucket/key，BOS 写 bos://bucket/key',

    -- 2. Clip 基础信息（冗余在每一帧上，避免检索时大表 JOIN）
    vehicle_id      VARCHAR(64)     NOT NULL COMMENT '采集车辆编号',
    clip_start_ts   DATETIME(3)     NOT NULL COMMENT 'Clip 起始时间戳，精确到毫秒',
    clip_end_ts     DATETIME(3)     NOT NULL COMMENT 'Clip 结束时间戳，精确到毫秒',
    city            VARCHAR(32)     NOT NULL COMMENT '采集城市',
    clip_uri        VARCHAR(1024)   NULL     COMMENT 'Clip 原始数据包地址。OSS 写 oss://bucket/key，BOS 写 bos://bucket/key；只有抽帧图片时为空',

    -- 3. 车端信号与业务/模型状态（注：Doris 不支持 FLOAT 建倒排索引，车速用 DECIMAL）
    ego_speed       DECIMAL(6, 2)   NOT NULL COMMENT '该帧自车车速，单位 km/h。来自车端信号，支持倒排范围过滤',
    has_takeover    BOOLEAN         NOT NULL COMMENT '该帧是否发生接管或急刹。来自车端信号',
    labeled         BOOLEAN         NOT NULL COMMENT '该帧是否已经送标。来自标注流程',
    embedding_ver   VARCHAR(32)     NOT NULL COMMENT '向量模型与维度版本，如 qwen3-vl-emb-8b-1024d',

    -- 4. 标签、文本描述与可扩展场景属性
    tags            ARRAY<STRING>   NOT NULL COMMENT '精确场景标签列表，如 ["反光锥桶","施工占道","鬼探头"]，用于 ARRAY_CONTAINS/ARRAYS_OVERLAP',
    tags_text       STRING          NOT NULL COMMENT 'tags 空格拼接冗余列，如 "反光锥桶 施工占道 鬼探头"，用于必要时的中文分词模糊检索',
    caption_zh      STRING          NOT NULL COMMENT 'VLM（如 Qwen3-VL-8B-Instruct）生成的中文场景描述，用于全文/短语/BM25 检索',
    scene           VARIANT<
                        'weather'   : STRING,
                        'lighting'  : STRING,
                        'road_type' : STRING
                    >               NOT NULL COMMENT '可扩展场景属性。已知键见类型声明；以后新增的键直接写入 JSON，不用改表',

    -- 5. 多模态向量（统一向量空间，写入前做 L2 归一化，长度严格等于 dim）
    image_vec       ARRAY<FLOAT>    NOT NULL COMMENT '帧图像向量（Qwen3-VL-Embedding-8B，MRL 截断 1024 维，L2 归一化）',
    text_vec        ARRAY<FLOAT>    NOT NULL COMMENT '中文描述向量（同模型同空间，MRL 截断 1024 维，L2 归一化）',

    -- ==================== 标量过滤倒排索引（保证 ANN 前过滤不退化） ====================
    INDEX idx_frame_ts      (frame_ts)      USING INVERTED,
    INDEX idx_clip_id       (clip_id)       USING INVERTED,
    INDEX idx_camera_view   (camera_view)   USING INVERTED,
    INDEX idx_vehicle_id    (vehicle_id)    USING INVERTED,
    INDEX idx_city          (city)          USING INVERTED,
    INDEX idx_storage       (storage_type)  USING INVERTED,
    INDEX idx_ego_speed     (ego_speed)     USING INVERTED,
    INDEX idx_takeover      (has_takeover)  USING INVERTED,
    INDEX idx_labeled       (labeled)       USING INVERTED,
    INDEX idx_embedding_ver (embedding_ver) USING INVERTED,

    -- 标签数组精确过滤（ARRAY 类型倒排不支持分词）
    INDEX idx_tags (tags) USING INVERTED,

    -- 场景 JSON 精确过滤。新键自动继承同样倒排索引，不做分词、不存 BM25 norms 省空间
    INDEX idx_scene (scene) USING INVERTED PROPERTIES (
        "norms" = "false"
    ),

    -- ==================== 中文分词倒排索引 ====================
    -- 标签模糊分词检索（细粒度切词，搜 "锥桶" 可命中 "反光锥桶"）
    INDEX idx_tags_text (tags_text) USING INVERTED PROPERTIES (
        "parser" = "chinese",
        "parser_mode" = "fine_grained"
    ),

    -- 中文描述全文检索：MATCH_ANY / MATCH_ALL / MATCH_PHRASE，相关性用 BM25 score()
    INDEX idx_caption_zh (caption_zh) USING INVERTED PROPERTIES (
        "parser" = "chinese",
        "support_phrase" = "true"
    ),

    -- ==================== 向量 ANN 索引 ====================
    -- 内积配合 L2 归一化向量，等价于余弦相似度。
    -- 若后续达十亿级且内存受限，可将 index_type 改为 "ivf_on_disk"、quantizer 改为 "pq"。
    INDEX idx_image_vec (image_vec) USING ANN PROPERTIES (
        "index_type"      = "hnsw",
        "metric_type"     = "inner_product",
        "dim"             = "1024",
        "max_degree"      = "32",
        "ef_construction" = "100",
        "quantizer"       = "sq8"
    ),
    INDEX idx_text_vec (text_vec) USING ANN PROPERTIES (
        "index_type"      = "hnsw",
        "metric_type"     = "inner_product",
        "dim"             = "1024",
        "max_degree"      = "32",
        "ef_construction" = "100",
        "quantizer"       = "sq8"
    )
)
ENGINE = OLAP
DUPLICATE KEY(frame_ts, clip_id, camera_view, frame_id)
AUTO PARTITION BY RANGE (date_trunc(frame_ts, 'day')) ()
DISTRIBUTED BY HASH(clip_id) BUCKETS 16
PROPERTIES (
    -- 测试/单节点用 1，生产多 BE 集群请改为 3
    "replication_num" = "1"
);
