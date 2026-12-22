-- =====================================================================
-- Tagger 标签关联增量脚本 — PostgreSQL
-- 新增 tagger_tag：tagger 产出标签的清单表，粒度为「打标器 × 标签编码 × 标签值」。
-- 本表由 adc-data-mining 的 /admin-api/mining/taggerTag 系列接口维护（保存 / 删除 / 按标签删除），
-- 写入前以发布标签树校验 tag_code 与 tag_value 合法性，删除一律走 deleted 逻辑删除。
-- 本脚本仅承载全新安装，可重复执行（幂等）。
-- 约定：PG 无 ON UPDATE CURRENT_TIMESTAMP，所有 UPDATE 需显式 SET update_time = NOW()
-- =====================================================================

CREATE TABLE IF NOT EXISTS tagger_tag (
    id             BIGSERIAL PRIMARY KEY,
    tagger_code    VARCHAR(64)  NOT NULL DEFAULT '',
    tag_code       VARCHAR(64)  NOT NULL,
    tag_value      VARCHAR(128) NOT NULL DEFAULT '',
    tag_value_type VARCHAR(16)  NOT NULL DEFAULT '',
    remark         VARCHAR(512),
    deleted        SMALLINT     NOT NULL DEFAULT 0,
    create_time    TIMESTAMP    NOT NULL DEFAULT NOW(),
    update_time    TIMESTAMP    NOT NULL DEFAULT NOW()
);
COMMENT ON TABLE tagger_tag IS 'Tagger 标签关联表：一行 = 打标器产出的一个标签值，用于按标签维度聚合统计与展示';
COMMENT ON COLUMN tagger_tag.id IS '主键';
COMMENT ON COLUMN tagger_tag.tagger_code IS '所属 Tagger 业务编码（关联键，与 tagger.tagger_code 对应）';
COMMENT ON COLUMN tagger_tag.tag_code IS '标签编码，对应发布标签定义 infra_tag_definition.tag_code';
COMMENT ON COLUMN tagger_tag.tag_value IS '标签值；ENUM 逐值一行，NUMBER / STRING 不枚举值、固定空串哨兵（口径见 remark）';
COMMENT ON COLUMN tagger_tag.tag_value_type IS '值类型，取自发布标签定义 value_type：ENUM / NUMBER / STRING';
COMMENT ON COLUMN tagger_tag.remark IS '值口径说明：计算方式、单位、算法窗口等';
COMMENT ON COLUMN tagger_tag.deleted IS '逻辑删除：0 未删除，1 已删除';
COMMENT ON COLUMN tagger_tag.create_time IS '创建时间';
COMMENT ON COLUMN tagger_tag.update_time IS '更新时间';

-- 活跃行唯一：同 (tagger_code, tag_code, tag_value) 至多一条未删除关联。
-- tag_value 用空串哨兵而非 NULL——PG 唯一索引里 NULL 互不相等，不枚举行会被定时重刷越插越多。
CREATE UNIQUE INDEX IF NOT EXISTS uk_tagger_tag_active
    ON tagger_tag (tagger_code, tag_code, tag_value) WHERE deleted = 0;

-- 按 tag_code 反查打标器（归属推断、按标签维度统计运行/产出 clip 数）
CREATE INDEX IF NOT EXISTS idx_tagger_tag_code
    ON tagger_tag (tag_code) WHERE deleted = 0;
