-- =====================================================================
-- 自动驾驶多模态数据挖掘 - SelectDB 26.x / Apache Doris 4.x 验证表 DDL
-- 目标库：test
-- 说明：
--   1. 需要 SelectDB 26.x (Apache Doris >= 4.0) 才支持 ANN 向量索引与 BM25 score()
--   2. ANN 索引仅支持 DUPLICATE KEY 表模型、ARRAY<FLOAT> NOT NULL 列
--   3. 余弦相似度需写入前做 L2 归一化，建索引选 metric_type="inner_product"，
--      查询按 inner_product_approximate(...) DESC 排序
--   4. 所有用于与 ANN 联查的标量过滤列均需建 INVERTED 索引，避免回退暴力扫描
-- =====================================================================

SELECT VERSION();

USE test;

DROP TABLE IF EXISTS ad_mining_poc;

CREATE TABLE ad_mining_poc (
    id              BIGINT          NOT NULL COMMENT '主键ID',
    clip_id         VARCHAR(64)     NOT NULL COMMENT 'Clip片段ID',
    frame_id        VARCHAR(64)     NOT NULL COMMENT '关键帧ID',
    camera_view     VARCHAR(32)     NOT NULL COMMENT '相机视角: front_wide/front_tele/...',
    city            VARCHAR(32)     NOT NULL COMMENT '采集城市',
    weather         VARCHAR(32)     NOT NULL COMMENT '天气: sunny/rain/snow/fog',
    lighting        VARCHAR(32)     NOT NULL COMMENT '光照: day/night/backlight',
    road_type       VARCHAR(32)     NOT NULL COMMENT '道路类型: highway/urban/ramp',
    ego_speed       FLOAT           NOT NULL COMMENT '自车车速(km/h)',
    has_takeover    BOOLEAN         NOT NULL COMMENT '是否触发接管/急刹',
    labeled         BOOLEAN         NOT NULL COMMENT '是否已送标',
    caption_zh      STRING          NOT NULL COMMENT 'VLM生成的中文场景描述',
    image_vec       ARRAY<FLOAT>    NOT NULL COMMENT 'L2归一化后的512维整图多模态向量',
    text_vec        ARRAY<FLOAT>    NOT NULL COMMENT 'L2归一化后的512维中文描述向量',

    -- 标量过滤倒排索引（保证前过滤走索引不退化）
    INDEX idx_camera_view (camera_view) USING INVERTED,
    INDEX idx_city        (city)        USING INVERTED,
    INDEX idx_weather     (weather)     USING INVERTED,
    INDEX idx_lighting    (lighting)    USING INVERTED,
    INDEX idx_road_type   (road_type)   USING INVERTED,
    INDEX idx_labeled     (labeled)     USING INVERTED,

    -- 中文全文倒排索引（支持 MATCH_ANY/MATCH_ALL/MATCH_PHRASE + BM25 score()）
    INDEX idx_caption_zh  (caption_zh)  USING INVERTED PROPERTIES (
        "parser" = "chinese",
        "support_phrase" = "true"
    ),

    -- 向量 ANN 索引（HNSW + SQ8 量化；若十亿级省内存可切换 index_type="ivf_on_disk", quantizer="pq"）
    INDEX idx_image_vec (image_vec) USING ANN PROPERTIES (
        "index_type"      = "hnsw",
        "metric_type"     = "inner_product",
        "dim"             = "512",
        "max_degree"      = "32",
        "ef_construction" = "100",
        "quantizer"       = "sq8"
    ),
    INDEX idx_text_vec (text_vec) USING ANN PROPERTIES (
        "index_type"      = "hnsw",
        "metric_type"     = "inner_product",
        "dim"             = "512",
        "max_degree"      = "32",
        "ef_construction" = "100",
        "quantizer"       = "sq8"
    )
)
ENGINE=OLAP
DUPLICATE KEY(id)
DISTRIBUTED BY HASH(id) BUCKETS 8
PROPERTIES (
    "replication_num" = "1"
);

-- 查看表结构与索引是否生效
SHOW CREATE TABLE test.ad_mining_poc;
