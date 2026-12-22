-- =====================================================================
-- 快捷查询条件 — PostgreSQL 建表脚本
-- 一行 = 一个用户保存的查询条件快照；可见范围 USER（仅自己）/ SHARED（所有人）
-- 约定：PG 无 ON UPDATE CURRENT_TIMESTAMP，所有 UPDATE 需显式 SET update_time = NOW()
-- =====================================================================

CREATE TABLE IF NOT EXISTS mining_quick_condition (
    id                 BIGSERIAL PRIMARY KEY,
    name               VARCHAR(128) NOT NULL,
    condition_snapshot JSONB        NOT NULL,
    visibility         VARCHAR(16)  NOT NULL DEFAULT 'USER',
    user_id            BIGINT       NOT NULL,
    updater_user_id    BIGINT       NOT NULL,
    create_time        TIMESTAMP    NOT NULL DEFAULT NOW(),
    update_time        TIMESTAMP    NOT NULL DEFAULT NOW(),
    deleted            SMALLINT     NOT NULL DEFAULT 0,
    CONSTRAINT ck_mqc_visibility CHECK (visibility IN ('USER', 'SHARED')),
    CONSTRAINT ck_mqc_deleted    CHECK (deleted IN (0, 1))
);
COMMENT ON TABLE mining_quick_condition IS '快捷查询条件表';
COMMENT ON COLUMN mining_quick_condition.id IS '自增主键';
COMMENT ON COLUMN mining_quick_condition.name IS '查询名称';
COMMENT ON COLUMN mining_quick_condition.condition_snapshot IS '条件快照 JSON（collectTime/metadataFilter/tagFilter，与正式查询条件同构）';
COMMENT ON COLUMN mining_quick_condition.visibility IS '可见范围：USER 仅自己可见 / SHARED 所有人可见';
COMMENT ON COLUMN mining_quick_condition.user_id IS '创建人用户 ID（登录态）';
COMMENT ON COLUMN mining_quick_condition.updater_user_id IS '最近更新操作人用户 ID（创建时=创建人，删除时=操作人）';
COMMENT ON COLUMN mining_quick_condition.create_time IS '创建时间';
COMMENT ON COLUMN mining_quick_condition.update_time IS '更新时间';
COMMENT ON COLUMN mining_quick_condition.deleted IS '删除状态：0 未删除 / 1 已删除（软删除）';

-- 列表查询 WHERE deleted=0 AND (user_id=? OR visibility='SHARED') ORDER BY update_time DESC
-- OR 谓词由两个部分索引分别覆盖（PG BitmapOr）
CREATE INDEX IF NOT EXISTS idx_mqc_user_update
    ON mining_quick_condition (user_id, update_time DESC) WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS idx_mqc_shared_update
    ON mining_quick_condition (update_time DESC) WHERE deleted = 0 AND visibility = 'SHARED';