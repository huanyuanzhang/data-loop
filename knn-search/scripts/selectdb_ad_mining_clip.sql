-- =====================================================================
-- 表名：dwd_mining_clip_di
-- 粒度：一行 = 一个 Clip 的一路相机（整段驾驶行为描述 + 行为文本向量）
-- 用途：文搜 Clip（文本语义向量 text_vec + 中文分词 BM25 双路召回融合），
--       命中后回查 dwd_mining_clip_frame_di 补齐时序帧供前端悬停轮播与叠层翻帧。
-- 要求：SelectDB 26.x / Apache Doris 4.0+。向量列必须 NOT NULL 且长度严格等于 ANN 索引 dim。
-- =====================================================================

CREATE TABLE IF NOT EXISTS dwd_mining_clip_di (
    -- 1. 主键排序列 + Clip 基础信息（DUPLICATE KEY 须位于表定义最前且顺序一致）
    clip_start_ts   DATETIME(3)     NOT NULL COMMENT 'Clip 起始时间戳，精确到毫秒（按天自动分区列）',
    clip_id         VARCHAR(128)    NOT NULL COMMENT 'Clip 唯一标识，表示一次连续采集片段',
    camera_view     VARCHAR(32)     NOT NULL COMMENT '相机视角，如 front_wide、front_tele、rear',
    clip_end_ts     DATETIME(3)     NOT NULL COMMENT 'Clip 结束时间戳，精确到毫秒',
    duration_ms     INT             NOT NULL COMMENT 'Clip 持续时长（毫秒）',
    frame_count     INT             NOT NULL COMMENT '参与生成行为描述的时序帧数（默认约 15 帧）',
    storage_type    VARCHAR(8)      NOT NULL COMMENT '对象存储类型，取值 bos 或 oss',
    cover_frame_uri VARCHAR(1024)   NOT NULL COMMENT '默认封面帧地址（取中间帧），用于快速兜底展示',
    clip_uri        VARCHAR(1024)   NULL     COMMENT 'Clip 原始数据包目录地址',
    vehicle_id      VARCHAR(64)     NOT NULL COMMENT '采集车辆编号',
    city            VARCHAR(32)     NOT NULL COMMENT '采集城市',

    -- 2. 车端状态与模型版本
    ego_speed       DECIMAL(6, 2)   NOT NULL COMMENT '段内代表车速，单位 km/h',
    has_takeover    BOOLEAN         NOT NULL COMMENT '段内是否发生接管或急刹',
    labeled         BOOLEAN         NOT NULL COMMENT '该段是否已经送标',
    embedding_ver   VARCHAR(32)     NOT NULL COMMENT '文本向量模型与维度版本，如 qwen3-vl-emb-8b-1024d',
    caption_model   VARCHAR(64)     NOT NULL COMMENT '生成整段驾驶行为描述的多模态大模型，如 Qwen4-35B-A3B',

    -- 3. 整段驾驶行为描述、标签与可扩展属性
    tags            ARRAY<STRING>   NOT NULL COMMENT '精确行为与场景标签列表，如 ["跟车","右前加塞","施工绕行"]',
    tags_text       STRING          NOT NULL COMMENT 'tags 空格拼接冗余列，用于中文细粒度分词检索',
    caption_zh      STRING          NOT NULL COMMENT 'VLM 基于时序多帧生成的整段驾驶行为中文描述，用于 BM25 与展示',
    scene           VARIANT<
                        'weather'      : STRING,
                        'lighting'     : STRING,
                        'road_type'    : STRING,
                        'ego_behavior' : STRING
                    >               NOT NULL COMMENT '可扩展场景与行为属性 JSON',

    -- 4. 行为文本向量（1024 维 L2 归一化，与 Qwen3-VL-Embedding-8B 文本查询同空间）
    text_vec        ARRAY<FLOAT>    NOT NULL COMMENT '整段驾驶行为描述向量（Qwen3-VL-Embedding-8B，1024 维 L2 归一化）',

    -- ==================== 标量过滤倒排索引 ====================
    INDEX idx_clip_start_ts (clip_start_ts) USING INVERTED,
    INDEX idx_clip_id       (clip_id)       USING INVERTED,
    INDEX idx_camera_view   (camera_view)   USING INVERTED,
    INDEX idx_vehicle_id    (vehicle_id)    USING INVERTED,
    INDEX idx_city          (city)          USING INVERTED,
    INDEX idx_storage       (storage_type)  USING INVERTED,
    INDEX idx_ego_speed     (ego_speed)     USING INVERTED,
    INDEX idx_takeover      (has_takeover)  USING INVERTED,
    INDEX idx_labeled       (labeled)       USING INVERTED,
    INDEX idx_embedding_ver (embedding_ver) USING INVERTED,
    INDEX idx_tags          (tags)          USING INVERTED,
    INDEX idx_scene         (scene)         USING INVERTED PROPERTIES (
        "norms" = "false"
    ),

    -- ==================== 中文分词倒排索引 ====================
    INDEX idx_tags_text (tags_text) USING INVERTED PROPERTIES (
        "lower_case"   = "true",
        "parser"       = "chinese",
        "parser_mode"  = "fine_grained",
        "support_phrase" = "true"
    ),
    INDEX idx_caption_zh (caption_zh) USING INVERTED PROPERTIES (
        "lower_case"     = "true",
        "parser"         = "chinese",
        "support_phrase" = "true"
    ),

    -- ==================== 文本向量 ANN 索引 ====================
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
DUPLICATE KEY(clip_start_ts, clip_id, camera_view)
AUTO PARTITION BY RANGE (date_trunc(clip_start_ts, 'day')) ()
DISTRIBUTED BY HASH(clip_id) BUCKETS 16;
