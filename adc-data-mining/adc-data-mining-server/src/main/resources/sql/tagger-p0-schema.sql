-- =====================================================================
-- Tagger 管理服务 P0 骨架 — PostgreSQL 建表脚本
-- 范围：配置域 4 表 + 账本域 2 表 + 派生域 1 表（最小子集）+ 作业域 3 表
--       （P0 仅 REALTIME 行型）+ 审计域 1 表；coverage_stat / backfill_segment 留给 P1/P2
-- 约定：PG 无 ON UPDATE CURRENT_TIMESTAMP，所有 UPDATE 需显式 SET updated_at = NOW()
-- =====================================================================

-- ---------------------------------------------------------------
-- 配置域
-- ---------------------------------------------------------------

-- tagger（Tagger 注册表）：一行 = 一个逻辑 tagger
CREATE TABLE IF NOT EXISTS tagger (
    id            BIGSERIAL PRIMARY KEY,
    tagger_code   VARCHAR(64)  NOT NULL,
    tagger_name   VARCHAR(128) NOT NULL,
    status        VARCHAR(16)  NOT NULL DEFAULT 'OFFLINE',
    version_id    BIGINT,
    version_no    VARCHAR(32),
    pipeline_id   VARCHAR(128),
    owner         VARCHAR(64),
    description   VARCHAR(512),
    created_by    VARCHAR(64),
    updated_by    VARCHAR(64),
    created_at    TIMESTAMP    NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMP    NOT NULL DEFAULT NOW(),
    CONSTRAINT uk_tagger_code UNIQUE (tagger_code)
);
COMMENT ON TABLE tagger IS 'Tagger 注册表：一行 = 一个逻辑 tagger，下线只停止未来的打标与缺口，不追溯删除已有打标事实';
COMMENT ON COLUMN tagger.id IS '主键';
COMMENT ON COLUMN tagger.tagger_code IS 'Tagger 唯一编码（业务标识）';
COMMENT ON COLUMN tagger.tagger_name IS 'Tagger 名称';
COMMENT ON COLUMN tagger.status IS '状态：ONLINE / OFFLINE（初始 OFFLINE）';
COMMENT ON COLUMN tagger.version_id IS '当前生效版本 ID（指向 tagger_version）';
COMMENT ON COLUMN tagger.version_no IS '当前生效版本号（冗余，避免额外查询）';
COMMENT ON COLUMN tagger.pipeline_id IS '宿主流水线（平台权威，本系统只登记；NULL=未绑定，未绑定不可上线）';
COMMENT ON COLUMN tagger.owner IS '负责人';
COMMENT ON COLUMN tagger.description IS '描述';
COMMENT ON COLUMN tagger.created_by IS '创建人';
COMMENT ON COLUMN tagger.updated_by IS '更新人';
COMMENT ON COLUMN tagger.created_at IS '创建时间';
COMMENT ON COLUMN tagger.updated_at IS '更新时间';

-- tagger_version（版本表）：一行 = 一个 tagger 的一个版本
CREATE TABLE IF NOT EXISTS tagger_version (
    id            BIGSERIAL PRIMARY KEY,
    tagger_id     BIGINT       NOT NULL,
    version       VARCHAR(32)  NOT NULL,                        -- 如 v1.4；发起时作为声明版本携带
    status        VARCHAR(16)  NOT NULL DEFAULT 'DEPRECATED',   -- ACTIVE / DEPRECATED；登记默认 DEPRECATED
    release_note  VARCHAR(512),
    activated_at  TIMESTAMP,
    activated_by  VARCHAR(64),
    created_at    TIMESTAMP    NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMP    NOT NULL DEFAULT NOW(),
    CONSTRAINT uk_tagger_version UNIQUE (tagger_id, version)
);
COMMENT ON TABLE tagger_version IS 'Tagger 版本表：一行 = 一个 tagger 的一个版本';
COMMENT ON COLUMN tagger_version.id IS '主键';
COMMENT ON COLUMN tagger_version.tagger_id IS '所属 Tagger ID';
COMMENT ON COLUMN tagger_version.version IS '版本号，如 v1.4；发起时作为声明版本携带';
COMMENT ON COLUMN tagger_version.status IS '版本状态：ACTIVE / DEPRECATED；登记默认 DEPRECATED';
COMMENT ON COLUMN tagger_version.release_note IS '版本发布说明';
COMMENT ON COLUMN tagger_version.activated_at IS '激活时间';
COMMENT ON COLUMN tagger_version.activated_by IS '激活操作人';
COMMENT ON COLUMN tagger_version.created_at IS '创建时间';
COMMENT ON COLUMN tagger_version.updated_at IS '更新时间';
-- 同一 tagger 至多一个 ACTIVE（部分唯一索引）
CREATE UNIQUE INDEX IF NOT EXISTS uk_tagger_version_active ON tagger_version (tagger_id) WHERE status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS idx_tagger_version_tagger ON tagger_version (tagger_id, status);

-- tagger_scope（适用范围）：一行 = tagger 对某来源类型的适用规则
CREATE TABLE IF NOT EXISTS tagger_scope (
    id             BIGSERIAL PRIMARY KEY,
    tagger_id      BIGINT       NOT NULL,
    source_type    VARCHAR(64)  NOT NULL,
    enabled        BOOLEAN      NOT NULL DEFAULT TRUE,
    effective_from TIMESTAMP,
    effective_to   TIMESTAMP,
    created_at     TIMESTAMP    NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMP    NOT NULL DEFAULT NOW(),
    CONSTRAINT uk_tagger_scope UNIQUE (tagger_id, source_type)
);
COMMENT ON TABLE tagger_scope IS 'Tagger 适用范围表：一行 = tagger 对某来源类型的适用规则';
COMMENT ON COLUMN tagger_scope.id IS '主键';
COMMENT ON COLUMN tagger_scope.tagger_id IS '所属 Tagger ID';
COMMENT ON COLUMN tagger_scope.source_type IS '来源类型（ALL = 通配全部来源类型，新增来源自动覆盖）';
COMMENT ON COLUMN tagger_scope.enabled IS '是否启用';
COMMENT ON COLUMN tagger_scope.effective_from IS '生效时间窗起点（NULL = 不限）';
COMMENT ON COLUMN tagger_scope.effective_to IS '生效时间窗终点（NULL = 不限）';
COMMENT ON COLUMN tagger_scope.created_at IS '创建时间';
COMMENT ON COLUMN tagger_scope.updated_at IS '更新时间';
CREATE INDEX IF NOT EXISTS idx_tagger_scope_tagger ON tagger_scope (tagger_id, enabled);

-- （流水线绑定已并入 tagger 主表 pipeline_id 列：tagger 级 1:1，独立绑定表取消；
--  平台回调的 tagger_key 即 tagger.tagger_code，无需绑定登记任务项）

-- ---------------------------------------------------------------
-- 账本域（真相源）
-- ---------------------------------------------------------------

-- tagger_clip_tag_history（append-only 事实流水）：一行 = 一次打标执行的入账结果
CREATE TABLE IF NOT EXISTS tagger_clip_tag_history (
    id                  BIGSERIAL PRIMARY KEY,
    clip_no             VARCHAR(64) NOT NULL,                    -- 上游业务编号（dm_clip.clip_no）
    tagger_id           BIGINT      NOT NULL,
    tagger_version      VARCHAR(32) NOT NULL,                    -- 声明执行的版本
    pipeline_id         VARCHAR(128),
    tagger_code         VARCHAR(64),                             -- 平台回调回传的 tagger_code（发起报文 taggers[].taggerKey，留证）
    pipeline_run_id     VARCHAR(64),                             -- 平台 run 实例 ID
    actual_code_version VARCHAR(32),                             -- 任务实际运行的代码版本（回调携带）
    trigger_type        VARCHAR(16) NOT NULL,                    -- REALTIME / BACKFILL / RETAG / RETRY
    trigger_mode        VARCHAR(16) NOT NULL,                    -- EVENT / MANUAL / SCHEDULED
    batch_id            BIGINT,
    source_task_id      BIGINT,                                  -- 归属 tagger_tagging_task（长期追溯）
    exec_status         VARCHAR(16) NOT NULL,                    -- SUCCESS / FAILED / TIMEOUT / CANCELLED / SKIPPED
    error_code          VARCHAR(32),                             -- 错误分类
    error_message       VARCHAR(512),
    dispatched_at       TIMESTAMP,
    started_at          TIMESTAMP,
    finished_at         TIMESTAMP,
    duration_ms         BIGINT,
    created_at          TIMESTAMP   NOT NULL DEFAULT NOW()
);
COMMENT ON TABLE tagger_clip_tag_history IS '打标执行事实流水表（append-only）：一行 = 一次打标执行的入账结果';
COMMENT ON COLUMN tagger_clip_tag_history.id IS '主键';
COMMENT ON COLUMN tagger_clip_tag_history.clip_no IS '上游业务编号（dm_clip.clip_no）';
COMMENT ON COLUMN tagger_clip_tag_history.tagger_id IS '所属 Tagger ID';
COMMENT ON COLUMN tagger_clip_tag_history.tagger_version IS '声明执行的版本号';
COMMENT ON COLUMN tagger_clip_tag_history.pipeline_id IS '流水线 ID';
COMMENT ON COLUMN tagger_clip_tag_history.tagger_code IS '平台回调回传的 tagger_code（results[].tagger = 发起报文 taggers[].taggerKey，留证）';
COMMENT ON COLUMN tagger_clip_tag_history.pipeline_run_id IS '平台 run 实例 ID';
COMMENT ON COLUMN tagger_clip_tag_history.actual_code_version IS '任务实际运行的代码版本（回调携带）';
COMMENT ON COLUMN tagger_clip_tag_history.trigger_type IS '触发类型：REALTIME / BACKFILL / RETAG / RETRY';
COMMENT ON COLUMN tagger_clip_tag_history.trigger_mode IS '触发模式：EVENT / MANUAL / SCHEDULED';
COMMENT ON COLUMN tagger_clip_tag_history.batch_id IS '所属 tagger_dispatch_batch ID';
COMMENT ON COLUMN tagger_clip_tag_history.source_task_id IS '归属 tagger_tagging_task ID（长期追溯）';
COMMENT ON COLUMN tagger_clip_tag_history.exec_status IS '执行状态：SUCCESS / FAILED / TIMEOUT / CANCELLED / SKIPPED';
COMMENT ON COLUMN tagger_clip_tag_history.error_code IS '错误码';
COMMENT ON COLUMN tagger_clip_tag_history.error_message IS '错误信息';
COMMENT ON COLUMN tagger_clip_tag_history.dispatched_at IS '发起时间';
COMMENT ON COLUMN tagger_clip_tag_history.started_at IS '开始执行时间';
COMMENT ON COLUMN tagger_clip_tag_history.finished_at IS '执行结束时间';
COMMENT ON COLUMN tagger_clip_tag_history.duration_ms IS '执行耗时（毫秒）';
COMMENT ON COLUMN tagger_clip_tag_history.created_at IS '记录创建时间（入账时间）';
-- Clip 追溯：某 clip 某 tagger 的全部执行历史
CREATE INDEX IF NOT EXISTS idx_tag_history_clip_tagger ON tagger_clip_tag_history (clip_no, tagger_id, created_at);
CREATE INDEX IF NOT EXISTS idx_tag_history_run ON tagger_clip_tag_history (pipeline_run_id);
-- 回调幂等键：同一 (run, clip, tagger) 仅入账一次
CREATE UNIQUE INDEX IF NOT EXISTS uk_tag_history_idem
    ON tagger_clip_tag_history (pipeline_run_id, clip_no, tagger_id);

-- tagger_clip_tag_status（最新态，方案 D 行内正交双维度）：
--       一行 = 一个 (clip, tagger) 的两个正交结论：达成态（A 组，可重建投影）+ 尝试态（B 组，事件驱动、不可重建）
CREATE TABLE IF NOT EXISTS tagger_clip_tag_status (
    id                  BIGSERIAL PRIMARY KEY,
    clip_no             VARCHAR(64) NOT NULL,
    tagger_id           BIGINT      NOT NULL,
    -- A 组 · 达成态：history 的真投影，单调不减，可从 history 重建
    achieved_version    VARCHAR(32),                             -- 当前已达成（挂在 clip 上）的版本
    achieved_at         TIMESTAMP,                               -- 达成时间，与 achieved_version 成对
    achieved_history_id BIGINT,                                  -- 达成该版本的 history 行 ID
    -- B 组 · 尝试态：发起 + 回调 + 超时兜底事件驱动（发起不写 history，不可重建）
    attempt_version     VARCHAR(32),                             -- 最近一次尝试的目标版本
    attempt_status      VARCHAR(16) NOT NULL,                    -- 最近一次尝试的执行状态；DISPATCHED = 在途标记
    attempt_error_code  VARCHAR(32),                             -- 最近一次失败的错误码（超时兜底记 TIMEOUT），成功时置 NULL
    attempt_run_id      VARCHAR(64),
    attempt_history_id  BIGINT,                                  -- 最近一次入账的 history 行 ID（失败行也指向它）
    updated_at          TIMESTAMP   NOT NULL DEFAULT NOW(),
    fail_count          INT         NOT NULL DEFAULT 0,          -- 连续失败次数（重试上限/DEAD 判定，P1 起用）
    CONSTRAINT uk_tagger_clip_tag_status UNIQUE (clip_no, tagger_id)
);
COMMENT ON TABLE tagger_clip_tag_status IS '打标最新态表（方案 D）：一行 = 一个 (clip, tagger) 的两个正交结论：达成态（A 组，可重建投影）+ 尝试态（B 组，事件驱动、不可重建）';
COMMENT ON COLUMN tagger_clip_tag_status.id IS '主键';
COMMENT ON COLUMN tagger_clip_tag_status.clip_no IS '上游业务编号（dm_clip.clip_no）';
COMMENT ON COLUMN tagger_clip_tag_status.tagger_id IS '所属 Tagger ID';
COMMENT ON COLUMN tagger_clip_tag_status.achieved_version IS 'A 组·达成态：当前已达成（挂在 clip 上）的版本；仅回调 SUCCESS 且版本更高时前进，单调不减，可从 history 重建';
COMMENT ON COLUMN tagger_clip_tag_status.achieved_at IS 'A 组·达成态：achieved_version 的达成时间，与 achieved_version 成对';
COMMENT ON COLUMN tagger_clip_tag_status.achieved_history_id IS 'A 组·达成态：达成该版本的 history 行 ID';
COMMENT ON COLUMN tagger_clip_tag_status.attempt_version IS 'B 组·尝试态：最近一次尝试的目标版本（发起/回调覆盖）';
COMMENT ON COLUMN tagger_clip_tag_status.attempt_status IS 'B 组·尝试态：最近一次尝试的执行状态；DISPATCHED = clip 级在途标记';
COMMENT ON COLUMN tagger_clip_tag_status.attempt_error_code IS 'B 组·尝试态：最近一次失败的错误码（超时兜底记 TIMEOUT），成功时置 NULL';
COMMENT ON COLUMN tagger_clip_tag_status.attempt_run_id IS 'B 组·尝试态：最近一次平台 run 实例 ID';
COMMENT ON COLUMN tagger_clip_tag_status.attempt_history_id IS 'B 组·尝试态：最近一次入账的 history 行 ID（失败行也指向它）';
COMMENT ON COLUMN tagger_clip_tag_status.updated_at IS '更新时间';
COMMENT ON COLUMN tagger_clip_tag_status.fail_count IS '连续失败次数（重试上限/DEAD 判定，P1 起用）';
CREATE INDEX IF NOT EXISTS idx_tagger_clip_tag_status_clip ON tagger_clip_tag_status (clip_no);
-- run 超时巡检：反查某 run 名下在途 clip（回调丢失兜底）
CREATE INDEX IF NOT EXISTS idx_tagger_clip_tag_status_run ON tagger_clip_tag_status (attempt_run_id);

-- ---------------------------------------------------------------
-- 派生域（P0 最小子集：仅事件驱动来源；STALE 类型、退避重试留给 P1）
-- ---------------------------------------------------------------

-- tagger_clip_tag_gap（缺口明细）：一行 = 一个待处理缺口，无行即无缺口，闭环即删行
CREATE TABLE IF NOT EXISTS tagger_clip_tag_gap (
    id              BIGSERIAL PRIMARY KEY,
    clip_no         VARCHAR(64) NOT NULL,
    tagger_id       BIGINT      NOT NULL,
    gap_type        VARCHAR(16) NOT NULL,                        -- P0：MISSING / FAILED
    target_version  VARCHAR(32) NOT NULL,
    source_type     VARCHAR(64),                                 -- 冗余自 clip，用于不回表的范围筛选
    clip_created_at TIMESTAMP,                                   -- 冗余自 clip
    task_id         BIGINT,                                      -- 归属 + 认领互斥 + 失败归集
    created_at      TIMESTAMP   NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMP   NOT NULL DEFAULT NOW(),
    CONSTRAINT uk_tagger_clip_tag_gap UNIQUE (clip_no, tagger_id)
);
COMMENT ON TABLE tagger_clip_tag_gap IS '打标缺口明细表：一行 = 一个待处理缺口，无行即无缺口，闭环即删行';
COMMENT ON COLUMN tagger_clip_tag_gap.id IS '主键';
COMMENT ON COLUMN tagger_clip_tag_gap.clip_no IS '上游业务编号（dm_clip.clip_no）';
COMMENT ON COLUMN tagger_clip_tag_gap.tagger_id IS '所属 Tagger ID';
COMMENT ON COLUMN tagger_clip_tag_gap.gap_type IS '缺口类型，P0：MISSING / FAILED';
COMMENT ON COLUMN tagger_clip_tag_gap.target_version IS '目标版本号';
COMMENT ON COLUMN tagger_clip_tag_gap.source_type IS '来源类型（冗余自 clip，用于不回表的范围筛选）';
COMMENT ON COLUMN tagger_clip_tag_gap.clip_created_at IS 'clip 创建时间（冗余自 clip）';
COMMENT ON COLUMN tagger_clip_tag_gap.task_id IS '归属 tagger_tagging_task ID（认领互斥 + 失败归集）';
COMMENT ON COLUMN tagger_clip_tag_gap.created_at IS '创建时间';
COMMENT ON COLUMN tagger_clip_tag_gap.updated_at IS '更新时间';
CREATE INDEX IF NOT EXISTS idx_tagger_clip_tag_gap_task ON tagger_clip_tag_gap (task_id);
CREATE INDEX IF NOT EXISTS idx_tagger_clip_tag_gap_tagger ON tagger_clip_tag_gap (tagger_id, gap_type);

-- ---------------------------------------------------------------
-- 作业域（P0 仅 REALTIME 行型；BACKFILL/RETAG/RETRY 作业行与 backfill_segment 留给 P2）
-- ---------------------------------------------------------------

-- tagger_tagging_task（任务主表，REALTIME 攒批实例行）：一行 = 一个微批窗口
CREATE TABLE IF NOT EXISTS tagger_tagging_task (
    id                   BIGSERIAL PRIMARY KEY,
    task_type            VARCHAR(16) NOT NULL DEFAULT 'REALTIME', -- P0 仅 REALTIME
    trigger_mode         VARCHAR(16) NOT NULL DEFAULT 'EVENT',    -- EVENT（攒满 N/超时 T）/ MANUAL（人工立即发起）
    status               VARCHAR(32) NOT NULL,                    -- READY(攒批中) / RUNNING / COMPLETED / COMPLETED_WITH_ERRORS
    batch_size           INT         NOT NULL,                    -- 攒批阈值 N（创建实例时按全局默认填入）
    dispatch_timeout_sec INT         NOT NULL DEFAULT 600,        -- 发起后等待回调超时阈值（创建行时从全局默认落定）
    created_by           VARCHAR(64),
    created_at           TIMESTAMP   NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMP   NOT NULL DEFAULT NOW(),
    finished_at          TIMESTAMP                                 -- 收尾清点时间（记录用）
);
COMMENT ON TABLE tagger_tagging_task IS '打标任务主表（REALTIME 攒批实例行）：一行 = 一个微批窗口';
COMMENT ON COLUMN tagger_tagging_task.id IS '主键';
COMMENT ON COLUMN tagger_tagging_task.task_type IS '任务类型，P0 仅 REALTIME';
COMMENT ON COLUMN tagger_tagging_task.trigger_mode IS '触发模式：EVENT（攒满 N/超时 T）/ MANUAL（人工立即发起）';
COMMENT ON COLUMN tagger_tagging_task.status IS '任务状态：READY(攒批中) / RUNNING / COMPLETED / COMPLETED_WITH_ERRORS';
COMMENT ON COLUMN tagger_tagging_task.batch_size IS '攒批阈值 N（创建实例时按全局默认填入）';
COMMENT ON COLUMN tagger_tagging_task.dispatch_timeout_sec IS '发起后等待回调超时阈值（创建行时从全局默认落定）';
COMMENT ON COLUMN tagger_tagging_task.created_by IS '创建人';
COMMENT ON COLUMN tagger_tagging_task.created_at IS '创建时间';
COMMENT ON COLUMN tagger_tagging_task.updated_at IS '更新时间';
COMMENT ON COLUMN tagger_tagging_task.finished_at IS '收尾清点时间（记录用）';
-- 全局同时至多一个开放（攒批中 READY）实例
CREATE UNIQUE INDEX IF NOT EXISTS uk_tagger_tagging_task_open_realtime
    ON tagger_tagging_task (task_type) WHERE status = 'READY';

-- tagger_dispatch_batch（发起批次）：一行 = 一次发起动作
CREATE TABLE IF NOT EXISTS tagger_dispatch_batch (
    id              BIGSERIAL PRIMARY KEY,
    source_task_id  BIGINT       NOT NULL,                       -- 归属 tagger_tagging_task
    clip_count      INT          NOT NULL DEFAULT 0,
    clip_no_ref     TEXT,                                        -- clip 清单引用（P0 存 JSON 文本；对象存储留给后续）
    trigger_type    VARCHAR(16)  NOT NULL,
    trigger_mode    VARCHAR(16)  NOT NULL,
    status          VARCHAR(16)  NOT NULL,                       -- BUILDING / DISPATCHED / FAILED / SETTLED
    dispatch_state  VARCHAR(16)  NOT NULL DEFAULT 'PREPARED',    -- PREPARED / SENDING / ACCEPTED / RECOVERING / FAILED / UNKNOWN
    dispatch_started_at TIMESTAMP,
    dispatch_error  VARCHAR(512),
    idempotency_key VARCHAR(64)  NOT NULL,                       -- 幂等键：task_id+触发窗口+序号 确定性哈希
    created_at      TIMESTAMP    NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMP    NOT NULL DEFAULT NOW()
);
COMMENT ON TABLE tagger_dispatch_batch IS '发起批次表：一行 = 一次发起动作';
COMMENT ON COLUMN tagger_dispatch_batch.id IS '主键';
COMMENT ON COLUMN tagger_dispatch_batch.source_task_id IS '归属 tagging_task ID';
COMMENT ON COLUMN tagger_dispatch_batch.clip_count IS '本批次涉及 clip 数量';
COMMENT ON COLUMN tagger_dispatch_batch.clip_no_ref IS 'clip 清单引用（P0 存 JSON 文本；对象存储留给后续）';
COMMENT ON COLUMN tagger_dispatch_batch.trigger_type IS '触发类型：REALTIME / BACKFILL / RETAG / RETRY';
COMMENT ON COLUMN tagger_dispatch_batch.trigger_mode IS '触发模式：EVENT / MANUAL / SCHEDULED';
COMMENT ON COLUMN tagger_dispatch_batch.status IS '批次状态：BUILDING / DISPATCHED / FAILED / SETTLED';
COMMENT ON COLUMN tagger_dispatch_batch.dispatch_state IS '发起阶段：PREPARED / SENDING / ACCEPTED / FAILED / UNKNOWN';
COMMENT ON COLUMN tagger_dispatch_batch.idempotency_key IS '幂等键：task_id+触发窗口+序号 确定性哈希';
COMMENT ON COLUMN tagger_dispatch_batch.created_at IS '创建时间';
COMMENT ON COLUMN tagger_dispatch_batch.updated_at IS '更新时间';
CREATE UNIQUE INDEX IF NOT EXISTS uk_tagger_dispatch_batch_idem ON tagger_dispatch_batch (idempotency_key);
CREATE INDEX IF NOT EXISTS idx_tagger_dispatch_batch_task ON tagger_dispatch_batch (source_task_id);

-- tagger_pipeline_run_ref（run 跟踪记录）：batch : run = 1 : N
CREATE TABLE IF NOT EXISTS tagger_pipeline_run_ref (
    id                   BIGSERIAL PRIMARY KEY,
    batch_id             BIGINT      NOT NULL,
    pipeline_id          VARCHAR(128) NOT NULL,
    pipeline_run_id      VARCHAR(64) NOT NULL,                    -- 平台 run 实例 ID
    tagger_codes         TEXT,                                    -- 本次 run 涉及的 tagger_code 清单（发起时点去重，逗号分隔，留证）
    declared_versions    TEXT,                                    -- 声明的各 tagger 版本 JSON（供防线②核对）
    clip_count           INT         NOT NULL DEFAULT 0,          -- 该 run 涉及 clip 数（settle 收齐判定）
    trigger_type         VARCHAR(16) NOT NULL,
    trigger_mode         VARCHAR(16) NOT NULL,
    run_status           VARCHAR(16) NOT NULL,                    -- DISPATCHED / SUCCESS / FAILED / TIMEOUT / CANCELLED
    started_at           TIMESTAMP,
    finished_at          TIMESTAMP,
    callback_received_at TIMESTAMP,
    settle_status        VARCHAR(16) NOT NULL DEFAULT 'PENDING',  -- PENDING / SETTLED
    created_at           TIMESTAMP   NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMP   NOT NULL DEFAULT NOW()
);
COMMENT ON TABLE tagger_pipeline_run_ref IS '流水线 run 跟踪记录表：batch : run = 1 : N';
COMMENT ON COLUMN tagger_pipeline_run_ref.id IS '主键';
COMMENT ON COLUMN tagger_pipeline_run_ref.batch_id IS '所属 tagger_dispatch_batch ID';
COMMENT ON COLUMN tagger_pipeline_run_ref.pipeline_id IS '流水线 ID';
COMMENT ON COLUMN tagger_pipeline_run_ref.pipeline_run_id IS '平台 run 实例 ID';
COMMENT ON COLUMN tagger_pipeline_run_ref.tagger_codes IS '本次 run 涉及的 tagger_code 清单（发起时点去重，逗号分隔，留证）';
COMMENT ON COLUMN tagger_pipeline_run_ref.declared_versions IS '声明的各 tagger 版本 JSON（供防线②核对）';
COMMENT ON COLUMN tagger_pipeline_run_ref.clip_count IS '该 run 涉及 clip 数（settle 收齐判定）';
COMMENT ON COLUMN tagger_pipeline_run_ref.trigger_type IS '触发类型：REALTIME / BACKFILL / RETAG / RETRY';
COMMENT ON COLUMN tagger_pipeline_run_ref.trigger_mode IS '触发模式：EVENT / MANUAL / SCHEDULED';
COMMENT ON COLUMN tagger_pipeline_run_ref.run_status IS 'run 状态：发起成功即 SUCCESS（发起结果语义），超时兜底置 TIMEOUT';
COMMENT ON COLUMN tagger_pipeline_run_ref.started_at IS 'run 开始时间';
COMMENT ON COLUMN tagger_pipeline_run_ref.finished_at IS 'run 结束时间（超时兜底置 TIMEOUT 或收齐结算 SETTLED 时点）';
COMMENT ON COLUMN tagger_pipeline_run_ref.callback_received_at IS '回调接收时间';
COMMENT ON COLUMN tagger_pipeline_run_ref.settle_status IS '结算状态：PENDING / SETTLED';
COMMENT ON COLUMN tagger_pipeline_run_ref.created_at IS '创建时间';
COMMENT ON COLUMN tagger_pipeline_run_ref.updated_at IS '更新时间';
CREATE UNIQUE INDEX IF NOT EXISTS uk_tagger_pipeline_run_ref_run ON tagger_pipeline_run_ref (pipeline_id, pipeline_run_id);
CREATE INDEX IF NOT EXISTS idx_run_ref_batch ON tagger_pipeline_run_ref (batch_id);
-- 超时巡检扫描：仅未结算 run（发起成功即 SUCCESS，settle 收齐后 SETTLED）
CREATE INDEX IF NOT EXISTS idx_run_ref_inflight ON tagger_pipeline_run_ref (started_at)
    WHERE settle_status = 'PENDING';

-- ---------------------------------------------------------------
-- 本地可靠事件（等待 run 关联或 clip 落库）
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tagger_pending_event (
    id                BIGSERIAL PRIMARY KEY,
    event_type        VARCHAR(32) NOT NULL,
    status            VARCHAR(16) NOT NULL DEFAULT 'WAITING',
    topic             VARCHAR(128) NOT NULL,
    tag               VARCHAR(128) NOT NULL DEFAULT '',    -- 来源 RocketMQ tag（与 topic、consumer_group 一起定位原始消息，隔离事件可原样重投）
    consumer_group    VARCHAR(128) NOT NULL,
    message_id        VARCHAR(128) NOT NULL,
    payload           TEXT NOT NULL,
    pipeline_id       VARCHAR(128),
    pipeline_run_id   VARCHAR(64),
    clip_no           VARCHAR(64),
    retry_count       INT NOT NULL DEFAULT 0,
    last_error        VARCHAR(512),
    first_received_at TIMESTAMP NOT NULL DEFAULT NOW(),
    next_retry_at     TIMESTAMP NOT NULL DEFAULT NOW(),
    lease_until       TIMESTAMP,
    completed_at      TIMESTAMP,
    created_at        TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMP NOT NULL DEFAULT NOW(),
    CONSTRAINT uk_tagger_pending_event_message UNIQUE (topic, consumer_group, message_id)
);
COMMENT ON TABLE tagger_pending_event IS '打标待处理MQ事件';
CREATE INDEX IF NOT EXISTS idx_tagger_pending_event_ready
    ON tagger_pending_event (status, next_retry_at);

-- ---------------------------------------------------------------
-- 审计域（P0 最小化：仅配置类操作留痕）
-- ---------------------------------------------------------------

-- tagger_audit_log：操作人/操作类型/对象/时间/前后值
CREATE TABLE IF NOT EXISTS tagger_audit_log (
    id          BIGSERIAL PRIMARY KEY,
    operator    VARCHAR(64) NOT NULL,
    action      VARCHAR(32) NOT NULL,                            -- CREATE / UPDATE / ONLINE / OFFLINE /
                                                                 -- REGISTER_VERSION / ACTIVATE_VERSION / BINDING_CHANGE / SCOPE_CHANGE
    target_type VARCHAR(32) NOT NULL,                            -- TAGGER / TAGGER_VERSION / TAGGER_SCOPE / TAGGER_TASK_BINDING
    target_id   VARCHAR(64),
    detail      TEXT,                                            -- 变更前后值 JSON
    created_at  TIMESTAMP   NOT NULL DEFAULT NOW()
);
COMMENT ON TABLE tagger_audit_log IS '操作审计日志表：操作人/操作类型/对象/时间/前后值，P0 仅配置类操作留痕';
COMMENT ON COLUMN tagger_audit_log.id IS '主键';
COMMENT ON COLUMN tagger_audit_log.operator IS '操作人';
COMMENT ON COLUMN tagger_audit_log.action IS '操作类型：CREATE / UPDATE / ONLINE / OFFLINE / REGISTER_VERSION / ACTIVATE_VERSION / BINDING_CHANGE / SCOPE_CHANGE';
COMMENT ON COLUMN tagger_audit_log.target_type IS '操作对象类型：TAGGER / TAGGER_VERSION / TAGGER_SCOPE / TAGGER_TASK_BINDING';
COMMENT ON COLUMN tagger_audit_log.target_id IS '操作对象 ID';
COMMENT ON COLUMN tagger_audit_log.detail IS '变更前后值 JSON';
COMMENT ON COLUMN tagger_audit_log.created_at IS '记录创建时间';
CREATE INDEX IF NOT EXISTS idx_tagger_audit_log_target ON tagger_audit_log (target_type, target_id, created_at);
