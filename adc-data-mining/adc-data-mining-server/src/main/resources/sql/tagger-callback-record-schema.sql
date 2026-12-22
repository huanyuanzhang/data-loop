-- =====================================================================
-- Tagger 回调到达记录表 — PostgreSQL 建表脚本
-- 设计文档：doc/tagger-error-notice-design.md
-- 定位：到达事实全量真相源（append-only，不做入账过滤），与账本
--       tagger_clip_tag_history（有幂等/版本核对等业务过滤）口径互补；
--       手动 run 成败、失败结果、未登记 tagger 在到达时点即落库。
-- =====================================================================

CREATE TABLE IF NOT EXISTS tagger_callback_record (
    id              BIGSERIAL     PRIMARY KEY,
    pipeline_id     VARCHAR(128)  NOT NULL,
    pipeline_run_id VARCHAR(64)   NOT NULL,
    clip_no         VARCHAR(64)   NOT NULL,
    tagger_code     VARCHAR(64)   NOT NULL DEFAULT '',
    tagger_id       BIGINT,
    result_status   VARCHAR(32),
    exec_status     VARCHAR(16)   NOT NULL,
    error_code      VARCHAR(64),
    error_message   VARCHAR(1024),
    actual_version  VARCHAR(32),
    created_at      TIMESTAMP     NOT NULL DEFAULT NOW(),
    CONSTRAINT uk_callback_record UNIQUE (pipeline_run_id, clip_no, tagger_code)
);
COMMENT ON TABLE tagger_callback_record IS '平台打标回调到达记录：一行 = 一次到达的一个 (run, clip, tagger) 结果，append-only 全量事实（含失败/未登记/手动 run），唯一键吸收 MQ 重投';
COMMENT ON COLUMN tagger_callback_record.id IS '主键';
COMMENT ON COLUMN tagger_callback_record.pipeline_id IS '流水线 ID';
COMMENT ON COLUMN tagger_callback_record.pipeline_run_id IS '平台 run 实例 ID（instance_code）';
COMMENT ON COLUMN tagger_callback_record.clip_no IS '上游业务编号（dm_clip.clip_no）';
COMMENT ON COLUMN tagger_callback_record.tagger_code IS 'results[].tagger 原样；无 results 无 inputs 兜底为 ''''（PG 唯一约束对 NULL 不去重，须用哨兵值）';
COMMENT ON COLUMN tagger_callback_record.tagger_id IS '已登记 tagger 的 ID（到达时点定位）；未登记为 NULL';
COMMENT ON COLUMN tagger_callback_record.result_status IS '平台原始 status 原样留证';
COMMENT ON COLUMN tagger_callback_record.exec_status IS '归一执行状态：SUCCESS / FAILED（fail-closed，同账本口径）';
COMMENT ON COLUMN tagger_callback_record.error_code IS '失败原因归一分类（resolveErrorCode）；成功为 NULL';
COMMENT ON COLUMN tagger_callback_record.error_message IS '失败详情原文（截断 1024 留证）';
COMMENT ON COLUMN tagger_callback_record.actual_version IS 'results[].tagger_version 实际运行版本原样（本表只记事实，不做版本核对判定）';
COMMENT ON COLUMN tagger_callback_record.created_at IS '到达记录时间';

-- 窗口失败扫描（失败监控告警唯一入口查询）
CREATE INDEX IF NOT EXISTS idx_callback_record_failed_created
    ON tagger_callback_record (created_at)
    WHERE exec_status = 'FAILED';
-- 保留期清理
CREATE INDEX IF NOT EXISTS idx_callback_record_created ON tagger_callback_record (created_at);
