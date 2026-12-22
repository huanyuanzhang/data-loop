-- =====================================================================
-- Tagger 管理服务 P1/P2 增量迁移脚本 — PostgreSQL
-- 基线：tagger-p0-schema.sql（P0 骨架 11 表）。本脚本仅做增量变更，可重复执行（幂等）。
-- 变更概要：
--   1. gap 需求单位含版本：UK(clip_no, tagger_id) → UK(clip_no, tagger_id, target_version)
--   2. gap 增补 last_task_id（执行权释放追溯）
--   3. tagging_task 增补作业行专用字段（tagger_id/target_version/rate_limit/end_reason/paused_by/paused_at）
--      并将状态机对齐五态 RUNNING/PAUSED/COMPLETED/COMPLETED_WITH_ERRORS/CLOSED（删除 CANCELLED）
--   4. 新建 backfill_segment（补扫分段游标）
--   5. 新建 coverage_stat（T+1 覆盖率快照）
--   6. status 增补 created_at（行首次落库时间留痕，落库后不变）
-- 约定：PG 无 ON UPDATE CURRENT_TIMESTAMP，所有 UPDATE 需显式 SET updated_at = NOW()
-- =====================================================================

-- ---------------------------------------------------------------
-- 1 & 2. tagger_clip_tag_gap：唯一键改造 + 调度追溯字段
-- ---------------------------------------------------------------

-- 2. 追溯字段：执行权释放时保留原归属
--    （原 timeout_retry_flag 超时待重试标记已由统一失败重跑迁移脚本移除：超时结算改「释放 + 置 FAILED」，
--      失败域由 RETRY 调度轮按 gap_type='FAILED' 统一承接，见 tagger-gap-retry-unification-migration.sql）
ALTER TABLE tagger_clip_tag_gap ADD COLUMN IF NOT EXISTS last_task_id BIGINT;
COMMENT ON COLUMN tagger_clip_tag_gap.last_task_id IS '执行权释放时保留的原归属追溯（终态/超时结算/CLOSED 收尾）；对账/导入/复核一律不覆盖';

-- 1. 需求单位含目标版本：一个 (clip, tagger, 版本) 只有一行；版本变化新增一行，旧行不改写
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uk_tagger_clip_tag_gap') THEN
        ALTER TABLE tagger_clip_tag_gap DROP CONSTRAINT uk_tagger_clip_tag_gap;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uk_tagger_clip_tag_gap_v') THEN
        ALTER TABLE tagger_clip_tag_gap
            ADD CONSTRAINT uk_tagger_clip_tag_gap_v UNIQUE (clip_no, tagger_id, target_version);
    END IF;
END $$;
COMMENT ON CONSTRAINT uk_tagger_clip_tag_gap_v ON tagger_clip_tag_gap IS '需求单位含目标版本：一个 (clip, tagger, target_version) 一行，版本变化新增一行';
COMMENT ON COLUMN tagger_clip_tag_gap.gap_type IS '缺口类型：MISSING / STALE / FAILED（覆盖相关派生字段，可经复核/对账修正）';
COMMENT ON COLUMN tagger_clip_tag_gap.target_version IS '目标版本，落库后只读、不可覆盖；发起前发现落后于当前 ACTIVE 即记尝试失败';

-- ---------------------------------------------------------------
-- 3. tagger_tagging_task：作业行专用字段 + 五态状态机对齐
-- ---------------------------------------------------------------

ALTER TABLE tagger_tagging_task ADD COLUMN IF NOT EXISTS tagger_id      BIGINT;
ALTER TABLE tagger_tagging_task ADD COLUMN IF NOT EXISTS target_version VARCHAR(32);
ALTER TABLE tagger_tagging_task ADD COLUMN IF NOT EXISTS rate_limit     INT;
ALTER TABLE tagger_tagging_task ADD COLUMN IF NOT EXISTS end_reason     VARCHAR(32);
ALTER TABLE tagger_tagging_task ADD COLUMN IF NOT EXISTS paused_by      VARCHAR(64);
ALTER TABLE tagger_tagging_task ADD COLUMN IF NOT EXISTS paused_at      TIMESTAMP;

COMMENT ON COLUMN tagger_tagging_task.tagger_id IS '作业行（BACKFILL/RETAG/RETRY）目标 tagger；REALTIME 行为 NULL';
COMMENT ON COLUMN tagger_tagging_task.target_version IS '作业行声明版本，落库后不可修改、不随 ACTIVE 漂移；发起前逐项校验，落后即置尝试失败；REALTIME 行为 NULL';
COMMENT ON COLUMN tagger_tagging_task.rate_limit IS '作业行分批节奏控制（补扫统一入口按请求速率限速的任务子预算）；REALTIME 行不适用';
COMMENT ON COLUMN tagger_tagging_task.end_reason IS '任务结束原因留痕（如 VERSION_SUPERSEDED 版本落后批量终结）；自然完成为空';
COMMENT ON COLUMN tagger_tagging_task.paused_by IS '暂停操作人留痕';
COMMENT ON COLUMN tagger_tagging_task.paused_at IS '暂停时间留痕';
COMMENT ON COLUMN tagger_tagging_task.status IS '任务状态（全行型统一五态）：CREATED / READY / RUNNING / PAUSED / COMPLETED / COMPLETED_WITH_ERRORS / CLOSED；终态 COMPLETED/COMPLETED_WITH_ERRORS/CLOSED 不可逆，CLOSED 仅由 PAUSED 进入；已删除 CANCELLED';
COMMENT ON COLUMN tagger_tagging_task.task_type IS '行型判别：REALTIME（攒批实例）/ BACKFILL / RETAG / RETRY';

-- 作业行按 (tagger, target_version) 承接排队查询
CREATE INDEX IF NOT EXISTS idx_tagger_tagging_task_job
    ON tagger_tagging_task (tagger_id, target_version, status)
    WHERE task_type <> 'REALTIME';

-- ---------------------------------------------------------------
-- 4. backfill_segment（补扫分段，断点下沉）
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tagger_backfill_segment (
    id          BIGSERIAL PRIMARY KEY,
    task_id     BIGINT      NOT NULL,                       -- 归属 tagger_tagging_task 作业行
    segment_no  INT         NOT NULL,                       -- 段序号
    seq_from    BIGINT      NOT NULL,                       -- 段负责的稳定扫描键区间起点（含）
    seq_to      BIGINT      NOT NULL,                       -- 段负责的稳定扫描键区间终点（含）
    cursor      BIGINT,                                     -- 段内游标断点（每页推进持久化，只表示扫描位置）
    status      VARCHAR(16) NOT NULL DEFAULT 'PENDING',     -- PENDING / RUNNING / DONE / FAILED（FAILED 非终态，恢复从 cursor 续跑）
    created_at  TIMESTAMP   NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMP   NOT NULL DEFAULT NOW(),
    CONSTRAINT uk_tagger_backfill_segment UNIQUE (task_id, segment_no)
);
COMMENT ON TABLE tagger_backfill_segment IS '补扫分段表：一行 = 补扫任务的一个数据分段，段间串行续跑；扫描键取真实稳定序，游标只表示扫描位置';
COMMENT ON COLUMN tagger_backfill_segment.id IS '主键';
COMMENT ON COLUMN tagger_backfill_segment.task_id IS '归属 tagger_tagging_task 作业行 ID';
COMMENT ON COLUMN tagger_backfill_segment.segment_no IS '段序号（段间串行续跑）';
COMMENT ON COLUMN tagger_backfill_segment.seq_from IS '段负责的稳定扫描键区间起点（含）';
COMMENT ON COLUMN tagger_backfill_segment.seq_to IS '段负责的稳定扫描键区间终点（含）';
COMMENT ON COLUMN tagger_backfill_segment.cursor IS '段内游标断点（每页推进持久化）；只表示扫描位置，不用 cursor − seq_from 差值充当扫描条数或进度';
COMMENT ON COLUMN tagger_backfill_segment.status IS '分段状态：PENDING / RUNNING / DONE / FAILED（FAILED 非终态，恢复后从 cursor 续跑回 RUNNING）';
COMMENT ON COLUMN tagger_backfill_segment.created_at IS '创建时间';
COMMENT ON COLUMN tagger_backfill_segment.updated_at IS '更新时间';
CREATE INDEX IF NOT EXISTS idx_tagger_backfill_segment_task ON tagger_backfill_segment (task_id, status);

-- ---------------------------------------------------------------
-- 5. coverage_stat（覆盖率快照，仅供展示）
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tagger_coverage_stat (
    id               BIGSERIAL PRIMARY KEY,
    snapshot_id      VARCHAR(64)  NOT NULL,                 -- 唯一快照标识（数仓产出，同口径可比对）
    tagger_id        BIGINT       NOT NULL,
    source_type      VARCHAR(64),                           -- 来源类型分区（NULL = 跨来源汇总）
    clip_time_from   TIMESTAMP,                             -- clip 时间分区起点
    clip_time_to     TIMESTAMP,                             -- clip 时间分区终点
    target_version   VARCHAR(32),                           -- 快照目标版本（配置快照，ACTIVE 变化后旧快照标旧配置统计）
    required_n       BIGINT       NOT NULL DEFAULT 0,       -- 应打 N（去重 Requirement 数）
    achieved_c       BIGINT       NOT NULL DEFAULT 0,       -- 已达成 C（achieved_version >= target_version）
    missing_m        BIGINT       NOT NULL DEFAULT 0,       -- MISSING M（achieved 为空，含无 status 行）
    stale_s          BIGINT       NOT NULL DEFAULT 0,       -- STALE S（achieved 非空且低于目标版本）
    stat_time        TIMESTAMP,                             -- 统计截止时点
    fact_watermark   VARCHAR(64),                           -- 事实水位（一致快照标识）
    generated_at     TIMESTAMP,                             -- 快照生成时间
    complete_flag    BOOLEAN      NOT NULL DEFAULT FALSE,   -- 发布完整性标记：仅消费已完整发布的不可变批次
    created_at       TIMESTAMP    NOT NULL DEFAULT NOW(),
    CONSTRAINT uk_tagger_coverage_stat UNIQUE (snapshot_id, tagger_id, source_type, target_version)
);
COMMENT ON TABLE tagger_coverage_stat IS '覆盖率快照表：T+1 完整快照，仅供展示，不参与在线发起判定；分子分母来自同一范围/配置/事实水位';
COMMENT ON COLUMN tagger_coverage_stat.id IS '主键';
COMMENT ON COLUMN tagger_coverage_stat.snapshot_id IS '唯一快照标识（数仓产出）';
COMMENT ON COLUMN tagger_coverage_stat.tagger_id IS '所属 Tagger ID';
COMMENT ON COLUMN tagger_coverage_stat.source_type IS '来源类型分区（NULL = 跨来源汇总）';
COMMENT ON COLUMN tagger_coverage_stat.clip_time_from IS 'clip 时间分区起点';
COMMENT ON COLUMN tagger_coverage_stat.clip_time_to IS 'clip 时间分区终点';
COMMENT ON COLUMN tagger_coverage_stat.target_version IS '快照目标版本（配置快照）；ACTIVE/scope 变化后旧快照仅作旧配置统计';
COMMENT ON COLUMN tagger_coverage_stat.required_n IS '应打 N：快照范围内去重 Requirement 数';
COMMENT ON COLUMN tagger_coverage_stat.achieved_c IS '已达成 C：N 中 achieved_version >= target_version 的数量';
COMMENT ON COLUMN tagger_coverage_stat.missing_m IS 'MISSING M：N 中 achieved 为空的数量（含无 status 行）';
COMMENT ON COLUMN tagger_coverage_stat.stale_s IS 'STALE S：N 中 achieved 非空且低于目标版本的数量';
COMMENT ON COLUMN tagger_coverage_stat.stat_time IS '统计截止时点';
COMMENT ON COLUMN tagger_coverage_stat.fact_watermark IS '事实水位（一致快照标识）';
COMMENT ON COLUMN tagger_coverage_stat.generated_at IS '快照生成时间';
COMMENT ON COLUMN tagger_coverage_stat.complete_flag IS '发布完整性标记：仅消费已完整发布的不可变批次，半成品不覆盖最近成功快照';
COMMENT ON COLUMN tagger_coverage_stat.created_at IS '记录创建时间';
CREATE INDEX IF NOT EXISTS idx_tagger_coverage_stat_tagger ON tagger_coverage_stat (tagger_id, generated_at);

-- ---------------------------------------------------------------
-- 6. tagger_clip_tag_status：增补 created_at（行首次落库时间留痕）
-- ---------------------------------------------------------------

-- 行首次落库时间：首次发起（upsertDispatched 无行插入）或首次入账（insert）时生成，之后不变。
-- 实现约束：INSERT 不写该列（靠 DEFAULT NOW() 填充）；ON CONFLICT DO UPDATE 分支与所有 UPDATE 不 SET 该列。
-- 纯留痕字段，不参与收敛判定与查询过滤/排序；status 行无删除路径，行级语义稳定。
ALTER TABLE tagger_clip_tag_status ADD COLUMN IF NOT EXISTS created_at TIMESTAMP;
-- 存量行一次性回填：真实落库时间不可考，以 updated_at 近似（恒 >= 真实值，保留逐行区分度优于统一填迁移时刻）
UPDATE tagger_clip_tag_status SET created_at = updated_at WHERE created_at IS NULL;
ALTER TABLE tagger_clip_tag_status ALTER COLUMN created_at SET DEFAULT NOW();
ALTER TABLE tagger_clip_tag_status ALTER COLUMN created_at SET NOT NULL;
COMMENT ON COLUMN tagger_clip_tag_status.created_at IS '行首次落库时间';
