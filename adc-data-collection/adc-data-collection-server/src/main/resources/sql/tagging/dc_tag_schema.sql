-- =============================================================================
-- 打标业务（tagging）建表脚本 —— PostgreSQL
-- 归属服务：adc-data-collection（数据采集过程域）
--
-- 说明：
--   1. 本脚本只建表，不在应用启动时自动执行（spring.sql.init 未开启），由 DBA 手动执行。
--   2. 建表 / 序列 / 索引全部使用 IF NOT EXISTS，不 DROP，可重复执行；
--      但 IF NOT EXISTS 不会更新既有表的默认值、约束、注释与同名索引，旧库需另行迁移。
--   3. 主键不使用 IDENTITY，统一走 CREATE SEQUENCE + BIGINT，与 @KeySequence 序列主键约定一致。
--   4. 唯一索引一律不带 deleted 列（业务唯一约束）；普通查询索引带 WHERE deleted = 0 部分索引。
--   5. dc_tag_record 额外携带 plan_item_id 溯源列：实时打点由「计划明细按钮」触发，
--      需回溯到 dc_tag_plan_item.id，文档原 DDL 无此列，此处补上。
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 5.2 dc_tag_plan 打标计划表
-- -----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.dc_tag_plan_seq START WITH 1 INCREMENT BY 1;
CREATE TABLE IF NOT EXISTS public.dc_tag_plan (
    id                 BIGINT        NOT NULL,
    plan_no            VARCHAR(64)   NOT NULL,
    plan_name          VARCHAR(128)  NOT NULL,
    tag_tree_version   VARCHAR(32)   NOT NULL,
    vehicle_scope      JSONB         NOT NULL,
    date_from          DATE          NOT NULL,
    date_to            DATE          NOT NULL,
    plan_status        INTEGER       NOT NULL DEFAULT 2,
    expire_time        TIMESTAMP(6),
    item_count         INTEGER       NOT NULL DEFAULT 0,
    remark             VARCHAR(512),
    creator            VARCHAR(64)   NOT NULL DEFAULT '',
    create_time        TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater            VARCHAR(64)   NOT NULL DEFAULT '',
    update_time        TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted            INTEGER       NOT NULL DEFAULT 0,
    CONSTRAINT pk_dc_tag_plan PRIMARY KEY (id),
    CONSTRAINT ck_dc_tag_plan_date CHECK (date_to >= date_from),
    CONSTRAINT ck_dc_tag_plan_status CHECK (plan_status IN (2, 5)),
    CONSTRAINT ck_dc_tag_plan_deleted CHECK (deleted IN (0, 1))
);
ALTER SEQUENCE public.dc_tag_plan_seq OWNED BY public.dc_tag_plan.id;
COMMENT ON TABLE  public.dc_tag_plan                    IS '打标计划表，运营圈选标签值后一次生成，含唯一共享链接';
COMMENT ON COLUMN public.dc_tag_plan.id                 IS '计划ID，由 dc_tag_plan_seq 生成';
COMMENT ON COLUMN public.dc_tag_plan.plan_no            IS '计划号，32 位 URL-safe 随机串，兼作共享链接路径令牌；重置链接时生成新值使旧 URL 失效';
COMMENT ON COLUMN public.dc_tag_plan.plan_name          IS '计划名称，运营自定义';
COMMENT ON COLUMN public.dc_tag_plan.tag_tree_version   IS '创建或最后修改时的上线标签树版本编码，用于检测明细项是否已失效，并作为该计划下记录生成 infra_tag_result 时 tag_tree_version 的来源';
COMMENT ON COLUMN public.dc_tag_plan.vehicle_scope      IS '车辆白名单 JSONB 数组，打标人员只能从中选择';
COMMENT ON COLUMN public.dc_tag_plan.date_from          IS '可打标日期范围起';
COMMENT ON COLUMN public.dc_tag_plan.date_to            IS '可打标日期范围止';
COMMENT ON COLUMN public.dc_tag_plan.plan_status        IS '计划状态：2进行中（直接创建），5已关闭';
COMMENT ON COLUMN public.dc_tag_plan.expire_time        IS '可选的计划关闭时间，仅用于运营提醒，不作为链接有效期';
COMMENT ON COLUMN public.dc_tag_plan.item_count         IS '标签明细项数量冗余计数，避免列表页 N+1 统计';
CREATE UNIQUE INDEX IF NOT EXISTS uk_dc_tag_plan_no ON public.dc_tag_plan (plan_no);
CREATE INDEX IF NOT EXISTS idx_dc_tag_plan_status ON public.dc_tag_plan (plan_status, id DESC) WHERE deleted = 0;

-- -----------------------------------------------------------------------------
-- 5.3 dc_tag_plan_item 计划标签明细表
-- -----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.dc_tag_plan_item_seq START WITH 1 INCREMENT BY 1;
CREATE TABLE IF NOT EXISTS public.dc_tag_plan_item (
    id             BIGINT        NOT NULL,
    plan_id        BIGINT        NOT NULL,
    tag_code       VARCHAR(64)   NOT NULL,
    tag_name       VARCHAR(128)  NOT NULL,
    category_code  VARCHAR(64)   NOT NULL,
    category_path  JSONB         NOT NULL DEFAULT '[]'::jsonb,
    value_type     VARCHAR(32)   NOT NULL,
    tag_value      VARCHAR(256)  NOT NULL,
    sort_order     INTEGER       NOT NULL DEFAULT 0,
    creator        VARCHAR(64)   NOT NULL DEFAULT '',
    create_time    TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater        VARCHAR(64)   NOT NULL DEFAULT '',
    update_time    TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted        INTEGER       NOT NULL DEFAULT 0,
    CONSTRAINT pk_dc_tag_plan_item          PRIMARY KEY (id),
    CONSTRAINT uk_dc_tag_plan_item_value    UNIQUE (plan_id, tag_code, tag_value),
    CONSTRAINT ck_dc_tag_plan_item_deleted  CHECK (deleted IN (0, 1))
);
ALTER SEQUENCE public.dc_tag_plan_item_seq OWNED BY public.dc_tag_plan_item.id;
COMMENT ON TABLE  public.dc_tag_plan_item               IS '计划标签明细表，一行等于打标台上的一个可点击按钮';
COMMENT ON COLUMN public.dc_tag_plan_item.id            IS '明细ID，由 dc_tag_plan_item_seq 生成';
COMMENT ON COLUMN public.dc_tag_plan_item.plan_id       IS '所属打标计划ID，关联 dc_tag_plan.id';
COMMENT ON COLUMN public.dc_tag_plan_item.tag_code      IS '标签定义编码，关联 infra_tag_definition.tag_code';
COMMENT ON COLUMN public.dc_tag_plan_item.tag_name      IS '标签定义名称快照，用作打标台面板的分组标题';
COMMENT ON COLUMN public.dc_tag_plan_item.category_code IS '标签所属目录编码快照，用于面板按目录二级分组';
COMMENT ON COLUMN public.dc_tag_plan_item.category_path IS '标签所属目录链快照，从根到叶子 [{categoryCode, categoryName}]，面板按此还原多级目录树';
COMMENT ON COLUMN public.dc_tag_plan_item.value_type    IS '标签值类型快照：ENUM 枚举，BOOL 布尔';
COMMENT ON COLUMN public.dc_tag_plan_item.tag_value     IS '标签值，ENUM 为枚举名称如「晴天」，BOOL 为 true 或 false';
COMMENT ON COLUMN public.dc_tag_plan_item.sort_order    IS '面板内按钮排序号，运营勾选顺序';
CREATE INDEX IF NOT EXISTS idx_dc_tag_plan_item_plan ON public.dc_tag_plan_item (plan_id, sort_order, id) WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS idx_dc_tag_plan_item_tag_code ON public.dc_tag_plan_item (tag_code) WHERE deleted = 0;

-- -----------------------------------------------------------------------------
-- 5.4 dc_tag_access_code 人员访问码表
-- -----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.dc_tag_access_code_seq START WITH 1 INCREMENT BY 1;
CREATE TABLE IF NOT EXISTS public.dc_tag_access_code (
    id              BIGINT        NOT NULL,
    access_code     VARCHAR(16)   NOT NULL,
    tagger          VARCHAR(64)   NOT NULL,
    expire_time     TIMESTAMP(6)  NOT NULL,
    code_status     INTEGER       NOT NULL DEFAULT 1,
    last_used_time  TIMESTAMP(6),
    remark          VARCHAR(512),
    creator         VARCHAR(64)   NOT NULL DEFAULT '',
    create_time     TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater         VARCHAR(64)   NOT NULL DEFAULT '',
    update_time     TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted         INTEGER       NOT NULL DEFAULT 0,
    CONSTRAINT pk_dc_tag_access_code          PRIMARY KEY (id),
    CONSTRAINT uk_dc_tag_access_code          UNIQUE (access_code),
    CONSTRAINT ck_dc_tag_access_code_status   CHECK (code_status IN (1, 2, 3)),
    CONSTRAINT ck_dc_tag_access_code_deleted  CHECK (deleted IN (0, 1))
);
ALTER SEQUENCE public.dc_tag_access_code_seq OWNED BY public.dc_tag_access_code.id;
COMMENT ON TABLE  public.dc_tag_access_code                IS '人员访问码表，独立于计划，一条码可访问多个计划';
COMMENT ON COLUMN public.dc_tag_access_code.id             IS '访问码ID，由 dc_tag_access_code_seq 生成';
COMMENT ON COLUMN public.dc_tag_access_code.access_code    IS '8 位访问码，大写字母+数字，全表唯一';
COMMENT ON COLUMN public.dc_tag_access_code.tagger         IS '绑定的打标人员姓名';
COMMENT ON COLUMN public.dc_tag_access_code.expire_time    IS '过期时间，到期后该码不可用于登录';
COMMENT ON COLUMN public.dc_tag_access_code.code_status    IS '码状态：1生效中，2已过期（系统标记），3已停用（运营手动）';
COMMENT ON COLUMN public.dc_tag_access_code.last_used_time IS '最近一次成功登录时间';
CREATE INDEX IF NOT EXISTS idx_dc_tag_access_code_tagger ON public.dc_tag_access_code (tagger, code_status, id DESC) WHERE deleted = 0;

-- -----------------------------------------------------------------------------
-- 5.5 dc_tag_vehicle 车辆候选表
-- -----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.dc_tag_vehicle_seq START WITH 1 INCREMENT BY 1;
CREATE TABLE IF NOT EXISTS public.dc_tag_vehicle (
    id           BIGINT        NOT NULL,
    vehicle_no   VARCHAR(64)   NOT NULL,
    remark       VARCHAR(256),
    creator      VARCHAR(64)   NOT NULL DEFAULT '',
    create_time  TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater      VARCHAR(64)   NOT NULL DEFAULT '',
    update_time  TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted      INTEGER       NOT NULL DEFAULT 0,
    CONSTRAINT pk_dc_tag_vehicle          PRIMARY KEY (id),
    CONSTRAINT uk_dc_tag_vehicle_no       UNIQUE (vehicle_no),
    CONSTRAINT ck_dc_tag_vehicle_deleted  CHECK (deleted IN (0, 1))
);
ALTER SEQUENCE public.dc_tag_vehicle_seq OWNED BY public.dc_tag_vehicle.id;
COMMENT ON TABLE  public.dc_tag_vehicle            IS '车辆候选表，运营创建计划时可选的车辆池';
COMMENT ON COLUMN public.dc_tag_vehicle.id         IS '车辆ID，由 dc_tag_vehicle_seq 生成';
COMMENT ON COLUMN public.dc_tag_vehicle.vehicle_no IS '车编号，如 E2521_2286，全表唯一';
COMMENT ON COLUMN public.dc_tag_vehicle.remark     IS '备注，可填车型、所属区域等';

-- -----------------------------------------------------------------------------
-- 5.6 dc_tag_task 打标作业表
-- -----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.dc_tag_task_seq START WITH 1 INCREMENT BY 1;
CREATE TABLE IF NOT EXISTS public.dc_tag_task (
    id                 BIGINT        NOT NULL,
    plan_id            BIGINT        NOT NULL,
    task_name          VARCHAR(128)  NOT NULL,
    vehicle_no         VARCHAR(64)   NOT NULL,
    biz_date           DATE          NOT NULL,
    tagger             VARCHAR(64)   NOT NULL,
    access_code_id     BIGINT        NOT NULL,
    task_status        INTEGER       NOT NULL DEFAULT 1,
    record_count       INTEGER       NOT NULL DEFAULT 0,
    first_record_time  BIGINT,
    last_record_time   BIGINT,
    submit_time        TIMESTAMP(6),
    remark             VARCHAR(512),
    creator            VARCHAR(64)   NOT NULL DEFAULT '',
    create_time        TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater            VARCHAR(64)   NOT NULL DEFAULT '',
    update_time        TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted            INTEGER       NOT NULL DEFAULT 0,
    CONSTRAINT pk_dc_tag_task           PRIMARY KEY (id),
    CONSTRAINT ck_dc_tag_task_status    CHECK (task_status IN (1, 2, 3)),
    CONSTRAINT ck_dc_tag_task_deleted   CHECK (deleted IN (0, 1))
);
ALTER SEQUENCE public.dc_tag_task_seq OWNED BY public.dc_tag_task.id;
COMMENT ON TABLE  public.dc_tag_task                   IS '打标作业表，一辆车 + 一个业务日期 + 一名打标人员';
COMMENT ON COLUMN public.dc_tag_task.id                IS '作业ID，由 dc_tag_task_seq 生成';
COMMENT ON COLUMN public.dc_tag_task.plan_id           IS '所属打标计划ID，关联 dc_tag_plan.id';
COMMENT ON COLUMN public.dc_tag_task.task_name         IS '作业名称，默认「车编号 日期 打标人」自动拼接，可改';
COMMENT ON COLUMN public.dc_tag_task.vehicle_no        IS '采集车编号，如 E2521_2286，注意其自带一个下划线';
COMMENT ON COLUMN public.dc_tag_task.biz_date          IS '打标所属业务日期，Asia/Shanghai 自然日';
COMMENT ON COLUMN public.dc_tag_task.tagger            IS '打标人员用户名';
COMMENT ON COLUMN public.dc_tag_task.access_code_id    IS '建作业时使用的访问码ID，关联 dc_tag_access_code.id；同一访问码据此复用作业，不同访问码据此互斥';
COMMENT ON COLUMN public.dc_tag_task.task_status       IS '作业状态：1进行中，2已提交，3已作废';
COMMENT ON COLUMN public.dc_tag_task.record_count      IS '未作废打标记录数冗余计数，统计 record_status IN (1,2)';
COMMENT ON COLUMN public.dc_tag_task.first_record_time IS '首条记录开始时间，毫秒时间戳，无记录时为空';
COMMENT ON COLUMN public.dc_tag_task.last_record_time  IS '末条记录结束时间，毫秒时间戳，无记录时为空';
COMMENT ON COLUMN public.dc_tag_task.submit_time       IS '提交时间，未提交时为空';
CREATE INDEX IF NOT EXISTS idx_dc_tag_task_vehicle_date ON public.dc_tag_task (vehicle_no, biz_date, id DESC) WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS idx_dc_tag_task_plan_vehicle_date ON public.dc_tag_task (plan_id, vehicle_no, biz_date, id DESC) WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS idx_dc_tag_task_tagger ON public.dc_tag_task (tagger, task_status, id DESC) WHERE deleted = 0;

-- -----------------------------------------------------------------------------
-- 5.7 dc_tag_record 打标时段记录表（核心事实表）
--   注意：plan_item_id 为本链路补充的溯源列（实时打点按钮来源），文档原 DDL 无此列。
-- -----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.dc_tag_record_seq START WITH 1 INCREMENT BY 1;
CREATE TABLE IF NOT EXISTS public.dc_tag_record (
    id            BIGINT        NOT NULL,
    task_id       BIGINT        NOT NULL,
    plan_id       BIGINT        NOT NULL,
    plan_item_id  BIGINT,
    tag_code      VARCHAR(64)   NOT NULL,
    tag_name      VARCHAR(128)  NOT NULL,
    tag_value     VARCHAR(256)  NOT NULL,
    value_type    VARCHAR(32)   NOT NULL,
    vehicle_no    VARCHAR(64)   NOT NULL,
    biz_date      DATE          NOT NULL,
    end_biz_date  DATE          NOT NULL,
    start_time    BIGINT        NOT NULL,
    end_time      BIGINT        NOT NULL,
    duration_ms   BIGINT        NOT NULL,
    record_status INTEGER       NOT NULL DEFAULT 1,
    input_mode    INTEGER       NOT NULL DEFAULT 1,
    tagger        VARCHAR(64)   NOT NULL DEFAULT '',
    client_ext    TEXT          NOT NULL DEFAULT '',
    creator       VARCHAR(64)   NOT NULL DEFAULT '',
    create_time   TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater       VARCHAR(64)   NOT NULL DEFAULT '',
    update_time   TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted       INTEGER       NOT NULL DEFAULT 0,
    CONSTRAINT pk_dc_tag_record             PRIMARY KEY (id),
    CONSTRAINT ck_dc_tag_record_time_range  CHECK (end_time > start_time),
    CONSTRAINT ck_dc_tag_record_duration    CHECK (duration_ms = end_time - start_time AND duration_ms BETWEEN 1 AND 86400000),
    CONSTRAINT ck_dc_tag_record_status      CHECK (record_status IN (1, 2, 3)),
    CONSTRAINT ck_dc_tag_record_input_mode  CHECK (input_mode IN (1, 2)),
    CONSTRAINT ck_dc_tag_record_deleted     CHECK (deleted IN (0, 1))
);
ALTER SEQUENCE public.dc_tag_record_seq OWNED BY public.dc_tag_record.id;
COMMENT ON TABLE  public.dc_tag_record              IS '打标时段记录表，人工在线打标的核心事实表';
COMMENT ON COLUMN public.dc_tag_record.id           IS '记录ID，由 dc_tag_record_seq 生成';
COMMENT ON COLUMN public.dc_tag_record.task_id      IS '所属打标作业ID，关联 dc_tag_task.id';
COMMENT ON COLUMN public.dc_tag_record.plan_id      IS '所属打标计划ID冗余，便于按计划筛选';
COMMENT ON COLUMN public.dc_tag_record.plan_item_id IS '来源计划明细按钮ID，关联 dc_tag_plan_item.id；实时打点按明细按钮触发，用于溯源，补录可为空';
COMMENT ON COLUMN public.dc_tag_record.tag_code     IS '标签定义编码，关联 infra_tag_definition.tag_code';
COMMENT ON COLUMN public.dc_tag_record.tag_name     IS '标签定义名称快照';
COMMENT ON COLUMN public.dc_tag_record.tag_value    IS '标签值，ENUM 为枚举名称，BOOL 为 true 或 false';
COMMENT ON COLUMN public.dc_tag_record.value_type   IS '标签值类型快照：ENUM 或 BOOL';
COMMENT ON COLUMN public.dc_tag_record.vehicle_no   IS '采集车编号冗余，来自作业，比对查询的等值条件';
COMMENT ON COLUMN public.dc_tag_record.biz_date     IS '开始业务日期，取 start_time 在 Asia/Shanghai 的自然日，仅供管理筛选，不参与匹配';
COMMENT ON COLUMN public.dc_tag_record.end_biz_date IS '结束业务日期，取 end_time-1 在 Asia/Shanghai 的自然日，跨天时与 biz_date 不同，仅供管理筛选';
COMMENT ON COLUMN public.dc_tag_record.start_time   IS '标签生效开始时间，绝对毫秒时间戳；实时打点由服务端盖章，补录显式填写';
COMMENT ON COLUMN public.dc_tag_record.end_time     IS '标签生效结束时间，绝对毫秒时间戳，左闭右开；实时打点由服务端盖章，补录显式填写';
COMMENT ON COLUMN public.dc_tag_record.duration_ms  IS '时长毫秒数冗余，等于 end_time - start_time，上限 86400000 即 24 小时';
COMMENT ON COLUMN public.dc_tag_record.record_status IS '记录状态：1待筛选（不参与匹配），2已筛选（参与匹配），3已作废；状态变更不触发CLIP匹配';
COMMENT ON COLUMN public.dc_tag_record.input_mode   IS '录入方式：1实时打点，2手工补录';
COMMENT ON COLUMN public.dc_tag_record.tagger       IS '打标人员用户名冗余，来自作业';
COMMENT ON COLUMN public.dc_tag_record.client_ext   IS '客户端上报扩展信息JSON，含 clientRequestId、客户端时刻、时钟偏移毫秒数，用于幂等与偏差监控，不参与比对';
-- CLIP 查询已筛选记录：等值车编号 + 起点范围，结束时间继续过滤；不使用业务日期。
CREATE INDEX IF NOT EXISTS idx_dc_tag_record_match ON public.dc_tag_record (vehicle_no, start_time, end_time) WHERE record_status = 2 AND deleted = 0;
CREATE INDEX IF NOT EXISTS idx_dc_tag_record_task ON public.dc_tag_record (task_id, id DESC) WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS idx_dc_tag_record_tag_time ON public.dc_tag_record (tag_code, tag_value, create_time DESC, id DESC) WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS idx_dc_tag_record_create_time ON public.dc_tag_record (create_time DESC, id DESC) WHERE deleted = 0;

-- -----------------------------------------------------------------------------
-- 5.8 dc_tag_clip CLIP 台账表
-- -----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.dc_tag_clip_seq START WITH 1 INCREMENT BY 1;
CREATE TABLE IF NOT EXISTS public.dc_tag_clip (
    id              BIGINT        NOT NULL,
    clip_id         VARCHAR(128)  NOT NULL,
    vehicle_no      VARCHAR(64)   NOT NULL,
    biz_date        DATE          NOT NULL,
    start_time      BIGINT        NOT NULL,
    end_time        BIGINT        NOT NULL,
    duration_ms     BIGINT        NOT NULL,
    clip_source     VARCHAR(64)   NOT NULL DEFAULT '',
    msg_id          VARCHAR(128)  NOT NULL DEFAULT '',
    msg_body        TEXT          NOT NULL DEFAULT '',
    receive_time    BIGINT        NOT NULL,
    match_status    INTEGER       NOT NULL DEFAULT 1,
    match_time      BIGINT,
    match_tag_count INTEGER       NOT NULL DEFAULT 0,
    match_error     VARCHAR(512)  NOT NULL DEFAULT '',
    creator         VARCHAR(64)   NOT NULL DEFAULT '',
    create_time     TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater         VARCHAR(64)   NOT NULL DEFAULT '',
    update_time     TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted         INTEGER       NOT NULL DEFAULT 0,
    CONSTRAINT pk_dc_tag_clip             PRIMARY KEY (id),
    CONSTRAINT uk_dc_tag_clip_id          UNIQUE (clip_id),
    CONSTRAINT ck_dc_tag_clip_time_range  CHECK (end_time > start_time),
    CONSTRAINT ck_dc_tag_clip_duration    CHECK (duration_ms = end_time - start_time),
    CONSTRAINT ck_dc_tag_clip_match       CHECK (match_status IN (1, 2, 3, 4)),
    CONSTRAINT ck_dc_tag_clip_deleted     CHECK (deleted IN (0, 1))
);
ALTER SEQUENCE public.dc_tag_clip_seq OWNED BY public.dc_tag_clip.id;
COMMENT ON TABLE  public.dc_tag_clip                 IS 'CLIP 元数据台账表，消息订阅落库，不存数据本体';
COMMENT ON COLUMN public.dc_tag_clip.id              IS '台账ID，由 dc_tag_clip_seq 生成';
COMMENT ON COLUMN public.dc_tag_clip.clip_id         IS 'CLIP 唯一标识，即消息中的 item_key（CLIP 全名），同时作为消费幂等键与 infra_tag_result.entity_id';
COMMENT ON COLUMN public.dc_tag_clip.vehicle_no      IS '车编号，如 E2521_2286，比对查询的等值条件';
COMMENT ON COLUMN public.dc_tag_clip.biz_date        IS '业务日期，等于 start_time 在 Asia/Shanghai 的自然日';
COMMENT ON COLUMN public.dc_tag_clip.start_time      IS 'CLIP 开始时间，毫秒时间戳';
COMMENT ON COLUMN public.dc_tag_clip.end_time        IS 'CLIP 结束时间，毫秒时间戳，左闭右开';
COMMENT ON COLUMN public.dc_tag_clip.duration_ms     IS 'CLIP 时长毫秒数，实测通常为 30000';
COMMENT ON COLUMN public.dc_tag_clip.clip_source     IS 'CLIP 来源标识，取自消息 pipeline_name 字段';
COMMENT ON COLUMN public.dc_tag_clip.msg_id          IS '消息业务ID，取自消息 instance_code 字段，用于链路追踪';
COMMENT ON COLUMN public.dc_tag_clip.msg_body        IS '精简后的消息体JSON（剔除 artifacts 等大块字段），用于对账与问题回溯，不参与业务逻辑';
COMMENT ON COLUMN public.dc_tag_clip.receive_time    IS '平台接收时刻，毫秒时间戳，用于计算接入延迟';
COMMENT ON COLUMN public.dc_tag_clip.match_status    IS '匹配状态：1待匹配，2已匹配有结果，3已匹配无命中，4匹配失败';
COMMENT ON COLUMN public.dc_tag_clip.match_time      IS '最近一次匹配完成时刻，毫秒时间戳';
COMMENT ON COLUMN public.dc_tag_clip.match_tag_count IS '最近一次匹配命中的标签结果行数';
COMMENT ON COLUMN public.dc_tag_clip.match_error     IS '最近一次匹配失败原因，成功时为空字符串';
CREATE INDEX IF NOT EXISTS idx_dc_tag_clip_vehicle_date ON public.dc_tag_clip (vehicle_no, biz_date, start_time) WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS idx_dc_tag_clip_match_status ON public.dc_tag_clip (match_status, id DESC) WHERE deleted = 0;
