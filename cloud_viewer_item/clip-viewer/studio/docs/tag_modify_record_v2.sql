-- =====================================================================
-- 标签修改记录表建表脚本 V2（同键多值致命 Bug 修复版 · 删表重建）
-- 基线：tag_modify_record.sql（V1，原样保留不动，供对比校验）
--   原路径 adc-data-mining-server/src/main/resources/sql/tag-management/tag_modify_record.sql
--
-- 相对 V1 的变更（6 处，其余列/约束/索引/序列完全一致）：
--   1) 新增 tag_value_old / tag_value_num_old 两列（原始行定位键 + NUMBER 镜像）；
--   2) 在途唯一索引按操作类型拆分：
--        删除 uk_modify_inflight_target（按新值，粒度错误）
--        新建 uk_modify_inflight_create（op=1，按新值）
--        新建 uk_modify_inflight_modify（op IN 2,3，按旧值 tag_value_old）；
--   3) identity_hash 指纹口径升级为 operation_type+键+旧值+新值（注释同步）；
--   4) 新增 CHECK：CREATE 旧值必 NULL，UPDATE/DELETE 旧值必 NOT NULL；
--   5) 修正 start_time/end_time 注释（DELETE 携带被删目标原区间，非 NULL）；
--   6) 新增 updater_name 列（更新人姓名，与 updater 更新人ID 配对，展示覆盖/确认/撤销人）。
--
-- 测试库升级：先 DROP TABLE 再执行本脚本（删表重建，不做增量 ALTER）。
-- 语义：表列存修改后新值 + 修改前旧值（tag_value_old）；
--       整行旧貌（含来源/打标器/树版本等）confirm 阶段写 source_snapshot。
-- =====================================================================
START TRANSACTION;

DROP TABLE IF EXISTS public.infra_tag_modify_record;
DROP SEQUENCE IF EXISTS public.infra_tag_modify_record_seq;

CREATE SEQUENCE IF NOT EXISTS public.infra_tag_modify_record_seq START WITH 1 INCREMENT BY 1;

CREATE TABLE IF NOT EXISTS public.infra_tag_modify_record (
    id                 BIGINT NOT NULL,
    clip_no            VARCHAR(128) NOT NULL,
    tag_code           VARCHAR(128) NOT NULL,
    tag_name           VARCHAR(256),
    tag_value          VARCHAR(256),
    tag_value_num      DOUBLE PRECISION,
    tag_value_old      VARCHAR(256),
    tag_value_num_old  DOUBLE PRECISION,
    value_type         VARCHAR(32)  NOT NULL,
    start_time         BIGINT,
    end_time           BIGINT,
    target_id          VARCHAR(64),
    operation_type     INTEGER      NOT NULL,
    record_status      INTEGER      NOT NULL DEFAULT 1,
    identity_hash      VARCHAR(64)  NOT NULL,
    source_snapshot    JSONB,
    operator_id        BIGINT       NOT NULL,
    operator_name      VARCHAR(64),
    confirm_time       TIMESTAMP(6),
    remark             VARCHAR(512),
    creator            VARCHAR(64)  NOT NULL DEFAULT '',
    create_time        TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater            VARCHAR(64)  NOT NULL DEFAULT '',
    updater_name       VARCHAR(64),
    update_time        TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted            INTEGER      NOT NULL DEFAULT 0,
    CONSTRAINT pk_infra_tag_modify_record PRIMARY KEY (id),
    CONSTRAINT ck_infra_tag_modify_record_operation CHECK (operation_type IN (1, 2, 3)),
    CONSTRAINT ck_infra_tag_modify_record_status CHECK (record_status IN (1, 2, 3, 4)),
    CONSTRAINT ck_infra_tag_modify_record_deleted CHECK (deleted IN (0, 1)),
    -- V2 新增：值-only 语义约束。CREATE 无旧值；UPDATE/DELETE 必须携带旧值（原始行定位键）。
    CONSTRAINT ck_infra_tag_modify_record_old_value CHECK (
        (operation_type = 1 AND tag_value_old IS NULL)
        OR (operation_type IN (2, 3) AND tag_value_old IS NOT NULL)
    )
);
ALTER SEQUENCE public.infra_tag_modify_record_seq OWNED BY public.infra_tag_modify_record.id;

COMMENT ON TABLE public.infra_tag_modify_record IS '标签修改记录（提交-确认两段式，永久审计留痕；V2 支持同键多值按旧值裁决）';
COMMENT ON COLUMN public.infra_tag_modify_record.id IS '记录ID，由 infra_tag_modify_record_seq 生成';
COMMENT ON COLUMN public.infra_tag_modify_record.clip_no IS 'Clip 编号，对应 infra_tag_result.entity_id';
COMMENT ON COLUMN public.infra_tag_modify_record.tag_code IS '标签编码';
COMMENT ON COLUMN public.infra_tag_modify_record.tag_name IS '标签名称，后端按 tag_code 反查标签定义回填，可空';
COMMENT ON COLUMN public.infra_tag_modify_record.tag_value IS '修改后的新值，DELETE 操作为 NULL';
COMMENT ON COLUMN public.infra_tag_modify_record.tag_value_num IS 'NUMBER 类型的数值列（结果表双写约束）';
COMMENT ON COLUMN public.infra_tag_modify_record.tag_value_old IS '修改/删除前的旧值（原始行定位键）；CREATE 为 NULL，UPDATE/DELETE 必填；与键共同构成反馈身份';
COMMENT ON COLUMN public.infra_tag_modify_record.tag_value_num_old IS 'NUMBER 旧值数值列（结果表 tag_value_num 镜像），由 tag_value_old 解析；非 NUMBER 为 NULL';
COMMENT ON COLUMN public.infra_tag_modify_record.value_type IS '值类型：ENUM / NUMBER / BOOL（BOOL 的 tag_value 存 true/false）';
COMMENT ON COLUMN public.infra_tag_modify_record.start_time IS '区间起，统一纳秒；CREATE/UPDATE 为新区间，DELETE 为被删除目标的原区间';
COMMENT ON COLUMN public.infra_tag_modify_record.end_time IS '区间止，统一纳秒；CREATE/UPDATE 为新区间，DELETE 为被删除目标的原区间';
COMMENT ON COLUMN public.infra_tag_modify_record.target_id IS '帧级目标标识，有 target 的标签必填，当前人工打标可空';
COMMENT ON COLUMN public.infra_tag_modify_record.operation_type IS '操作类型：1新增，2修改，3删除';
COMMENT ON COLUMN public.infra_tag_modify_record.record_status IS '记录状态：1待确认，2已生效，3已撤销，4已废弃（被同目标更晚提交覆盖）';
COMMENT ON COLUMN public.infra_tag_modify_record.identity_hash IS '业务键指纹（operation_type+clip_no+tag_code+target_id+段区间+tag_value_old+tag_value 的 SHA-256），在途幂等';
COMMENT ON COLUMN public.infra_tag_modify_record.source_snapshot IS '确认写回时抓拍的原行数组（JSONB），定位删除+审计溯源；CREATE 为 NULL';
COMMENT ON COLUMN public.infra_tag_modify_record.operator_id IS '操作人ID，登录态解析所得，前端不可伪造';
COMMENT ON COLUMN public.infra_tag_modify_record.operator_name IS '操作人名称（登录昵称，提交人，落库后不变）';
COMMENT ON COLUMN public.infra_tag_modify_record.updater_name IS '更新人姓名（最近一次变更该记录的操作人昵称：覆盖废弃/确认/撤销），与 updater（更新人ID）配对';
COMMENT ON COLUMN public.infra_tag_modify_record.confirm_time IS '确认生效时间';
COMMENT ON COLUMN public.infra_tag_modify_record.remark IS '修改原因';

CREATE INDEX IF NOT EXISTS idx_modify_clip_tag ON public.infra_tag_modify_record (clip_no, tag_code);
CREATE INDEX IF NOT EXISTS idx_modify_status ON public.infra_tag_modify_record (clip_no, record_status);
CREATE INDEX IF NOT EXISTS idx_modify_operator ON public.infra_tag_modify_record (operator_id, create_time);

-- 在途幂等一：同一反馈身份同时仅一条待确认记录（按业务键指纹，含操作类型+旧值+新值）。
CREATE UNIQUE INDEX IF NOT EXISTS uk_modify_inflight_hash
    ON public.infra_tag_modify_record (identity_hash)
    WHERE record_status = 1 AND deleted = 0;

-- 在途幂等二（CREATE）：不产生重复新标签行（按新值业务键；NULL 列归一后参与比较）。
-- 表达式索引中每个表达式元素必须独立加括号，否则 PostgreSQL 报语法错误。
CREATE UNIQUE INDEX IF NOT EXISTS uk_modify_inflight_create
    ON public.infra_tag_modify_record (clip_no, tag_code,
        (COALESCE(target_id, '')), (COALESCE(start_time, 0)),
        (COALESCE(end_time, 0)), (COALESCE(tag_value, '')))
    WHERE record_status = 1 AND deleted = 0 AND operation_type = 1;

-- 在途幂等三（UPDATE/DELETE）：同一原始行同时仅一条待确认修改/删除（按旧值业务键）。
-- 不同旧值（多选的不同值）互不冲突，可并存；同一旧值最新优先（裁决逻辑先废后插）。
CREATE UNIQUE INDEX IF NOT EXISTS uk_modify_inflight_modify
    ON public.infra_tag_modify_record (clip_no, tag_code,
        (COALESCE(target_id, '')), (COALESCE(start_time, 0)),
        (COALESCE(end_time, 0)), (COALESCE(tag_value_old, '')))
    WHERE record_status = 1 AND deleted = 0 AND operation_type IN (2, 3);

COMMIT;
