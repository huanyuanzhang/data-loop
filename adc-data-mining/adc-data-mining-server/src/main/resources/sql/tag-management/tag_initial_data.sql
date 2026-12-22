-- 标签管理系统 PostgreSQL 重建及初始化脚本。
-- 警告：本脚本会删除五张标签业务表及其全部数据，仅用于允许重建数据的环境。
-- 初始化数据来自 标签树_final_v13.xlsx，目录层级、标签和值按工作表顺序生成。
START TRANSACTION;

DROP TABLE IF EXISTS public.infra_tag_result CASCADE;
DROP TABLE IF EXISTS public.infra_tag_usage CASCADE;
DROP TABLE IF EXISTS public.infra_tag_definition CASCADE;
DROP TABLE IF EXISTS public.infra_tag_category CASCADE;
DROP TABLE IF EXISTS public.infra_tag_tree_version CASCADE;

-- 兼容清理 PostgreSQL 自动命名的旧序列和本脚本显式命名的新序列。
DROP SEQUENCE IF EXISTS public.infra_tag_result_id_seq CASCADE;
DROP SEQUENCE IF EXISTS public.infra_tag_usage_id_seq CASCADE;
DROP SEQUENCE IF EXISTS public.infra_tag_definition_id_seq CASCADE;
DROP SEQUENCE IF EXISTS public.infra_tag_category_id_seq CASCADE;
DROP SEQUENCE IF EXISTS public.infra_tag_tree_version_id_seq CASCADE;
DROP SEQUENCE IF EXISTS public.infra_tag_result_seq CASCADE;
DROP SEQUENCE IF EXISTS public.infra_tag_usage_seq CASCADE;
DROP SEQUENCE IF EXISTS public.infra_tag_definition_seq CASCADE;
DROP SEQUENCE IF EXISTS public.infra_tag_category_seq CASCADE;
DROP SEQUENCE IF EXISTS public.infra_tag_tree_version_seq CASCADE;

CREATE SEQUENCE public.infra_tag_category_seq START WITH 1 INCREMENT BY 1;
CREATE SEQUENCE public.infra_tag_definition_seq START WITH 1 INCREMENT BY 1;
CREATE SEQUENCE public.infra_tag_tree_version_seq START WITH 1 INCREMENT BY 1;
CREATE SEQUENCE public.infra_tag_result_seq START WITH 1 INCREMENT BY 1;
CREATE SEQUENCE public.infra_tag_usage_seq START WITH 1 INCREMENT BY 1;

CREATE TABLE public.infra_tag_category (
    id BIGINT NOT NULL,
    parent_category_code VARCHAR(64) NOT NULL DEFAULT '',
    category_code VARCHAR(64) NOT NULL,
    category_name VARCHAR(128) NOT NULL,
    level INTEGER NOT NULL,
    category_path VARCHAR(512) NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    description TEXT,
    status INTEGER NOT NULL,
    creator VARCHAR(64) NOT NULL DEFAULT '',
    create_time TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater VARCHAR(64) NOT NULL DEFAULT '',
    update_time TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT pk_infra_tag_category PRIMARY KEY (id),
    CONSTRAINT uk_infra_tag_category_code UNIQUE (category_code),
    CONSTRAINT ck_infra_tag_category_status CHECK (status IN (1, 2)),
    CONSTRAINT ck_infra_tag_category_deleted CHECK (deleted IN (0, 1))
);
ALTER SEQUENCE public.infra_tag_category_seq OWNED BY public.infra_tag_category.id;
COMMENT ON TABLE public.infra_tag_category IS '当前发布标签目录表';
COMMENT ON COLUMN public.infra_tag_category.id IS '目录ID，由 infra_tag_category_seq 生成';
COMMENT ON COLUMN public.infra_tag_category.parent_category_code IS '父目录编码，空字符串表示根目录';
COMMENT ON COLUMN public.infra_tag_category.category_code IS '目录编码，当前发布标签树内唯一';
COMMENT ON COLUMN public.infra_tag_category.category_name IS '目录名称';
COMMENT ON COLUMN public.infra_tag_category.level IS '目录层级，根目录从1开始';
COMMENT ON COLUMN public.infra_tag_category.category_path IS '目录完整编码路径，例如 cate_road.cate_road_type';
COMMENT ON COLUMN public.infra_tag_category.sort_order IS '同级目录排序号';
COMMENT ON COLUMN public.infra_tag_category.description IS '目录业务说明';
COMMENT ON COLUMN public.infra_tag_category.status IS '状态：1启用，2下线';
COMMENT ON COLUMN public.infra_tag_category.creator IS '创建者';
COMMENT ON COLUMN public.infra_tag_category.create_time IS '创建时间';
COMMENT ON COLUMN public.infra_tag_category.updater IS '最后更新者';
COMMENT ON COLUMN public.infra_tag_category.update_time IS '最后更新时间';
COMMENT ON COLUMN public.infra_tag_category.deleted IS '逻辑删除标识：0未删除，1已删除';
CREATE INDEX idx_infra_tag_category_parent_sort
    ON public.infra_tag_category (parent_category_code, sort_order, id);
CREATE INDEX idx_infra_tag_category_path ON public.infra_tag_category (category_path);

CREATE TABLE public.infra_tag_definition (
    id BIGINT NOT NULL,
    tag_code VARCHAR(64) NOT NULL,
    tag_name VARCHAR(128) NOT NULL,
    category_code VARCHAR(64) NOT NULL,
    tag_path VARCHAR(768) NOT NULL,
    value_type VARCHAR(32) NOT NULL,
    value_config JSONB,
    value_unit VARCHAR(64),
    description TEXT,
    status INTEGER NOT NULL,
    creator VARCHAR(64) NOT NULL DEFAULT '',
    create_time TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater VARCHAR(64) NOT NULL DEFAULT '',
    update_time TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT pk_infra_tag_definition PRIMARY KEY (id),
    CONSTRAINT uk_infra_tag_definition_code UNIQUE (tag_code),
    CONSTRAINT ck_infra_tag_definition_status CHECK (status IN (1, 2)),
    CONSTRAINT ck_infra_tag_definition_deleted CHECK (deleted IN (0, 1))
);
ALTER SEQUENCE public.infra_tag_definition_seq OWNED BY public.infra_tag_definition.id;
COMMENT ON TABLE public.infra_tag_definition IS '当前发布标签定义表';
COMMENT ON COLUMN public.infra_tag_definition.id IS '标签ID，由 infra_tag_definition_seq 生成';
COMMENT ON COLUMN public.infra_tag_definition.tag_code IS '标签编码，当前发布标签树内唯一';
COMMENT ON COLUMN public.infra_tag_definition.tag_name IS '标签名称';
COMMENT ON COLUMN public.infra_tag_definition.category_code IS '标签所属目录编码';
COMMENT ON COLUMN public.infra_tag_definition.tag_path IS '标签完整编码路径';
COMMENT ON COLUMN public.infra_tag_definition.value_type IS '标签值类型：BOOL、ENUM、NUMBER、STRING、JSON';
COMMENT ON COLUMN public.infra_tag_definition.value_config IS '标签值配置JSON，例如枚举项或数值范围';
COMMENT ON COLUMN public.infra_tag_definition.value_unit IS '标签值单位，例如 km/h、m';
COMMENT ON COLUMN public.infra_tag_definition.description IS '标签业务说明';
COMMENT ON COLUMN public.infra_tag_definition.status IS '状态：1启用，2下线';
COMMENT ON COLUMN public.infra_tag_definition.creator IS '创建者';
COMMENT ON COLUMN public.infra_tag_definition.create_time IS '创建时间';
COMMENT ON COLUMN public.infra_tag_definition.updater IS '最后更新者';
COMMENT ON COLUMN public.infra_tag_definition.update_time IS '最后更新时间';
COMMENT ON COLUMN public.infra_tag_definition.deleted IS '逻辑删除标识：0未删除，1已删除';
CREATE INDEX idx_infra_tag_definition_category
    ON public.infra_tag_definition (category_code, status, id);

CREATE TABLE public.infra_tag_tree_version (
    id BIGINT NOT NULL,
    version_code VARCHAR(64) NOT NULL,
    version_name VARCHAR(128) NOT NULL,
    status INTEGER NOT NULL,
    reject_reason VARCHAR(512),
    reviewer VARCHAR(64),
    review_time TIMESTAMP(6),
    is_active INTEGER NOT NULL DEFAULT 0,
    description TEXT,
    snapshot_data JSONB NOT NULL,
    diff_data JSONB,
    published_time TIMESTAMP(6),
    creator VARCHAR(64) NOT NULL DEFAULT '',
    create_time TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater VARCHAR(64) NOT NULL DEFAULT '',
    update_time TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT pk_infra_tag_tree_version PRIMARY KEY (id),
    CONSTRAINT uk_infra_tag_tree_version_code UNIQUE (version_code),
    CONSTRAINT ck_infra_tag_tree_version_status CHECK (status IN (0, 1, 2, 3, 4)),
    CONSTRAINT ck_infra_tag_tree_version_active CHECK (is_active IN (0, 1)),
    CONSTRAINT ck_infra_tag_tree_version_deleted CHECK (deleted IN (0, 1))
);
ALTER SEQUENCE public.infra_tag_tree_version_seq OWNED BY public.infra_tag_tree_version.id;
COMMENT ON TABLE public.infra_tag_tree_version IS '标签树版本表';
COMMENT ON COLUMN public.infra_tag_tree_version.id IS '版本ID，由 infra_tag_tree_version_seq 生成';
COMMENT ON COLUMN public.infra_tag_tree_version.version_code IS '版本编码，全局唯一，例如 v1.0.0';
COMMENT ON COLUMN public.infra_tag_tree_version.version_name IS '版本名称';
COMMENT ON COLUMN public.infra_tag_tree_version.status IS '版本状态：0草稿，1待审核，2已发布，3驳回，4废弃';
COMMENT ON COLUMN public.infra_tag_tree_version.reject_reason IS '审核驳回原因，仅驳回状态有值';
COMMENT ON COLUMN public.infra_tag_tree_version.reviewer IS '审核人';
COMMENT ON COLUMN public.infra_tag_tree_version.review_time IS '审核时间';
COMMENT ON COLUMN public.infra_tag_tree_version.is_active IS '是否关联当前上线版本：1是，0否';
COMMENT ON COLUMN public.infra_tag_tree_version.description IS '版本说明及本次变更内容';
COMMENT ON COLUMN public.infra_tag_tree_version.snapshot_data IS '标签树完整JSON快照，包含目录和标签';
COMMENT ON COLUMN public.infra_tag_tree_version.diff_data IS '相对当前上线版本的结构化变更差异JSON';
COMMENT ON COLUMN public.infra_tag_tree_version.published_time IS '发布时间，未发布时为空';
COMMENT ON COLUMN public.infra_tag_tree_version.creator IS '创建者';
COMMENT ON COLUMN public.infra_tag_tree_version.create_time IS '创建时间';
COMMENT ON COLUMN public.infra_tag_tree_version.updater IS '最后更新者';
COMMENT ON COLUMN public.infra_tag_tree_version.update_time IS '最后更新时间';
COMMENT ON COLUMN public.infra_tag_tree_version.deleted IS '逻辑删除标识：0未删除，1已删除';
CREATE UNIQUE INDEX uk_infra_tag_tree_version_single_active
    ON public.infra_tag_tree_version (is_active)
    WHERE is_active = 1 AND deleted = 0;
CREATE INDEX idx_infra_tag_tree_version_status_time
    ON public.infra_tag_tree_version (status, create_time DESC);

-- 结果表按不可变的创建时间做季度范围分区，主键必须包含分区键。
CREATE TABLE public.infra_tag_result (
    id BIGINT NOT NULL,
    entity_type VARCHAR(64) NOT NULL,
    entity_id VARCHAR(128) NOT NULL,
    entity_vin VARCHAR(128) NOT NULL,
    target_id VARCHAR(128),
    tag_code VARCHAR(64) NOT NULL,
    tag_name VARCHAR(128) NOT NULL,
    value_type VARCHAR(32) NOT NULL,
    tag_value VARCHAR(1024) NOT NULL,
    tag_value_num DOUBLE PRECISION,
    confidence DOUBLE PRECISION NOT NULL DEFAULT 1,
    start_time BIGINT,
    end_time BIGINT,
    source VARCHAR(64) NOT NULL DEFAULT '',
    source_id VARCHAR(128) NOT NULL DEFAULT '',
    source_ext TEXT NOT NULL DEFAULT '',
    result_source VARCHAR(64) NOT NULL DEFAULT '',
    tagger_key VARCHAR(64) NOT NULL DEFAULT '',
    tag_tree_version VARCHAR(64) NOT NULL DEFAULT '',
    status INTEGER NOT NULL,
    creator VARCHAR(64) NOT NULL DEFAULT '',
    create_time TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater VARCHAR(64) NOT NULL DEFAULT '',
    update_time TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT pk_infra_tag_result PRIMARY KEY (create_time, id),
    CONSTRAINT ck_infra_tag_result_status CHECK (status = 1),
    CONSTRAINT ck_infra_tag_result_confidence CHECK (confidence BETWEEN 0 AND 1),
    CONSTRAINT ck_infra_tag_result_time_range CHECK (
        start_time IS NULL OR end_time IS NULL OR end_time >= start_time
    ),
    CONSTRAINT ck_infra_tag_result_deleted CHECK (deleted IN (0, 1))
) PARTITION BY RANGE (create_time);
ALTER SEQUENCE public.infra_tag_result_seq OWNED BY public.infra_tag_result.id;
COMMENT ON TABLE public.infra_tag_result IS '实体标签结果表，按创建时间进行季度分区';
COMMENT ON COLUMN public.infra_tag_result.id IS '标签结果ID，由所有分区共享的 infra_tag_result_seq 生成';
COMMENT ON COLUMN public.infra_tag_result.entity_type IS '实体类型：TRIP、CLIP、FRAME、TRACK、OBJECT、SCENE、TEST_CASE';
COMMENT ON COLUMN public.infra_tag_result.entity_id IS '实体ID';
COMMENT ON COLUMN public.infra_tag_result.entity_vin IS '实体车辆VIN';
COMMENT ON COLUMN public.infra_tag_result.target_id IS '目标物ID，无目标物时为空';
COMMENT ON COLUMN public.infra_tag_result.tag_code IS '标签编码';
COMMENT ON COLUMN public.infra_tag_result.tag_name IS '标签名称快照';
COMMENT ON COLUMN public.infra_tag_result.value_type IS '标签值类型：BOOL、ENUM、NUMBER、STRING、JSON';
COMMENT ON COLUMN public.infra_tag_result.tag_value IS '标签值，按照 value_type 解析';
COMMENT ON COLUMN public.infra_tag_result.tag_value_num IS '数值型标签冗余值，用于范围查询，非数值标签为空';
COMMENT ON COLUMN public.infra_tag_result.confidence IS '置信度，范围为0至1，人工标签通常为1';
COMMENT ON COLUMN public.infra_tag_result.start_time IS '标签生效开始时间，毫秒时间戳，无时间区间时为空';
COMMENT ON COLUMN public.infra_tag_result.end_time IS '标签生效结束时间，毫秒时间戳，无时间区间时为空';
COMMENT ON COLUMN public.infra_tag_result.source_id IS '标签来源记录或版本ID';
COMMENT ON COLUMN public.infra_tag_result.source_ext IS '标签来源扩展信息';
COMMENT ON COLUMN public.infra_tag_result.result_source IS '结果来源，取值限定为 TagResultSourceEnum：MANUAL、RULE、AI、IMPORT、MINING、DC_MANUAL、DC_HISTORY_MANUAL、TOPIC；应用层校验，非法值拒绝写入';
COMMENT ON COLUMN public.infra_tag_result.tagger_key IS '打标器标识，必填：自动打标链路填 tagger 注册表的 tagger_code（即平台发起报文 taggers[].taggerKey、回调报文 results[].tagger），人工与数采链路填 result_source 同值；Service 层拒绝 null、空串与纯空白，DEFAULT '' 仅覆盖加列前的存量行';
COMMENT ON COLUMN public.infra_tag_result.tag_tree_version IS '生成标签结果时使用的标签树版本编码';
COMMENT ON COLUMN public.infra_tag_result.status IS '状态：1有效；失败结果不入库';
COMMENT ON COLUMN public.infra_tag_result.creator IS '创建者';
COMMENT ON COLUMN public.infra_tag_result.create_time IS '创建时间，同时作为结果表分区键';
COMMENT ON COLUMN public.infra_tag_result.updater IS '最后更新者';
COMMENT ON COLUMN public.infra_tag_result.update_time IS '最后更新时间';
COMMENT ON COLUMN public.infra_tag_result.deleted IS '逻辑删除标识：0未删除，1已删除';

-- 从执行脚本时所在月份开始，预创建未来五年共 60 个月度分区。
-- 月粒度的收益是数据保留期能按月 DROP；分区边界由各分区自行声明，父表不强制统一粒度，
-- 存量季度分区与月度分区可以混挂（生产库自 2026-11 起切月度，切换脚本另发）。
DO $partition_creation$
DECLARE
    partition_offset INTEGER;
    partition_start DATE := date_trunc('month', CURRENT_DATE)::DATE;
    partition_end DATE;
    partition_name TEXT;
BEGIN
    FOR partition_offset IN 0..59 LOOP
        partition_end := (partition_start + INTERVAL '1 month')::DATE;
        partition_name := format('infra_tag_result_%s', to_char(partition_start, 'YYYY_MM'));
        EXECUTE format(
            'CREATE TABLE public.%I PARTITION OF public.infra_tag_result '
            'FOR VALUES FROM (%L) TO (%L)',
            partition_name, partition_start, partition_end);
        EXECUTE format(
            'COMMENT ON TABLE public.%I IS %L',
            partition_name, '实体标签结果月度分区');
        partition_start := partition_end;
    END LOOP;
END
$partition_creation$;

-- 兜底分区防止维护遗漏造成写入失败，需定期检查并迁移其中的数据。
CREATE TABLE public.infra_tag_result_default
    PARTITION OF public.infra_tag_result DEFAULT;
COMMENT ON TABLE public.infra_tag_result_default IS '实体标签结果默认兜底分区';

-- 结果表只保留两条二级索引，其余查询形态由这两条加主键 pk_infra_tag_result (create_time, id) 覆盖：
-- 主键前导列是分区键，倒扫即可服务「不填编号、只按时间翻页」的列表默认态，不需要单独的 create_time 索引。
-- entity_id 打头服务分页接口与写入判重；tag_code 留在第 3 位是给写入判重用的，
-- 去掉它后每次插入前的查重回表量会从约 9 行涨到单个 clip 的全部约 2.7 万行。
CREATE INDEX idx_infra_tag_result_entity_time
    ON public.infra_tag_result (entity_id, entity_type, tag_code, create_time DESC, id DESC);
-- 「不填编号、只按结果来源加时间翻页」的唯一支撑索引。result_source 只有 3 个取值且 TOPIC 占 99.9%，
-- 筛主值时与主键倒扫等价，这条只为 AI、DC_HISTORY_MANUAL 两个稀有值存在；
-- 部分索引要求查询带 deleted = 0，MyBatis-Plus 的 @TableLogic 恒拼该条件，门票天然具备。
CREATE INDEX idx_infra_tag_result_result_source_time_alive
    ON public.infra_tag_result (result_source, create_time DESC, id DESC) WHERE deleted = 0;

-- 标签使用登记表：只记「某个标签、某个枚举选项有没有被打过标」，不记次数。
-- 目录级、标签级、值级三类校验全部查这张千行小表，编辑链路的耗时与 infra_tag_result 的数据量彻底脱钩。
-- tag_value 为空串的行是标签级哨兵行，任何值类型都写；非空行只对 ENUM 写，表示这个具体选项被用过。
-- 不存 category_code：目录级的判据是「子树下有哪些标签」，树结构在版本快照里，登记表只回答标签有没有被用过；
-- 而且标签能换目录，只增不减的台账里存目录归属必然变成旧值。
CREATE TABLE public.infra_tag_usage (
    id BIGINT NOT NULL,
    tag_code VARCHAR(64) NOT NULL,
    -- 空串而不是 NULL：PostgreSQL 的唯一索引不约束 NULL，用 NULL 会挡不住同一标签被反复插入哨兵行。
    -- 长度与 infra_tag_result.tag_value 保持一致，登记时不会因为截断报错而丢掉这条键。
    tag_value VARCHAR(1024) NOT NULL DEFAULT '',
    first_used_time TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    creator VARCHAR(64) NOT NULL DEFAULT '',
    create_time TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater VARCHAR(64) NOT NULL DEFAULT '',
    update_time TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT pk_infra_tag_usage PRIMARY KEY (id),
    -- 唯一索引不带 deleted：登记行只增不减，不存在软删后同键复活的场景。
    -- 注意 btree 单条索引项上限约 2704 字节，选项名超过约 800 个汉字时本索引会写入失败；
    -- 登记是旁路，失败只记 WARN 不影响打标，实际枚举选项名长度远小于该阈值。
    CONSTRAINT uk_infra_tag_usage_code_value UNIQUE (tag_code, tag_value),
    CONSTRAINT ck_infra_tag_usage_deleted CHECK (deleted IN (0, 1))
);
ALTER SEQUENCE public.infra_tag_usage_seq OWNED BY public.infra_tag_usage.id;
COMMENT ON TABLE public.infra_tag_usage IS '标签使用登记表，只记标签和枚举选项有没有被打过标，不记次数';
COMMENT ON COLUMN public.infra_tag_usage.id IS '登记ID，由 infra_tag_usage_seq 生成';
COMMENT ON COLUMN public.infra_tag_usage.tag_code IS '标签编码';
COMMENT ON COLUMN public.infra_tag_usage.tag_value IS '被打过标的枚举选项；空串表示标签级哨兵行，即该标签产生过打标结果';
COMMENT ON COLUMN public.infra_tag_usage.first_used_time IS '首次被打标的时间，登记后不再更新';
COMMENT ON COLUMN public.infra_tag_usage.creator IS '创建者，异步登记线程无登录上下文，取建表默认值空串';
COMMENT ON COLUMN public.infra_tag_usage.create_time IS '创建时间';
COMMENT ON COLUMN public.infra_tag_usage.updater IS '最后更新者';
COMMENT ON COLUMN public.infra_tag_usage.update_time IS '最后更新时间';
COMMENT ON COLUMN public.infra_tag_usage.deleted IS '逻辑删除标识：0未删除，1已删除；登记行只增不减，恒为0';

INSERT INTO infra_tag_category
    (id, parent_category_code, category_code, category_name, level, category_path, sort_order,
     description, status, creator, create_time, updater, update_time, deleted)
VALUES
    (1, '', 'cate_road', '基础道路网', 1, 'cate_road', 1, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (2, 'cate_road', 'cate_road_basic_attr', '道路基础属性', 2, 'cate_road.cate_road_basic_attr', 1, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (3, 'cate_road', 'cate_road_type', '道路类型', 2, 'cate_road.cate_road_type', 2, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (4, 'cate_road', 'cate_road_surface', '道路表面', 2, 'cate_road.cate_road_surface', 3, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (5, '', 'cate_roadside', '路侧结构', 1, 'cate_roadside', 2, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (6, 'cate_roadside', 'cate_roadside_element', '路侧要素', 2, 'cate_roadside.cate_roadside_element', 1, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (7, '', 'cate_temp_road', '临时道路变更', 1, 'cate_temp_road', 3, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (8, 'cate_temp_road', 'cate_temp_road_status', '临时变更状态', 2, 'cate_temp_road.cate_temp_road_status', 1, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (9, '', 'cate_participant', '交通参与者', 1, 'cate_participant', 4, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (10, 'cate_participant', 'cate_participant_attr', '目标物属性', 2, 'cate_participant.cate_participant_attr', 1, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (11, 'cate_participant', 'cate_participant_type', '目标物类型', 2, 'cate_participant.cate_participant_type', 2, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (12, '', 'cate_ego', '自车状态', 1, 'cate_ego', 5, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (13, 'cate_ego', 'cate_ego_basic_status', '基础状态', 2, 'cate_ego.cate_ego_basic_status', 1, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (14, 'cate_ego', 'cate_ego_role', '车辆角色', 2, 'cate_ego.cate_ego_role', 2, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (15, 'cate_ego', 'cate_ego_usage', '车辆用途', 2, 'cate_ego.cate_ego_usage', 3, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (16, 'cate_ego', 'cate_ego_load', '载荷', 2, 'cate_ego.cate_ego_load', 4, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (17, '', 'cate_environment', '环境条件', 1, 'cate_environment', 6, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (18, 'cate_environment', 'cate_environment_natural', '自然环境', 2, 'cate_environment.cate_environment_natural', 1, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (19, '', 'cate_digital', '数字信息', 1, 'cate_digital', 7, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (20, 'cate_digital', 'cate_digital_service', '数字服务状态', 2, 'cate_digital.cate_digital_service', 1, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (21, '', 'cate_occupant', '驾乘状态', 1, 'cate_occupant', 8, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (22, 'cate_occupant', 'cate_occupant_person', '驾乘人员状态', 2, 'cate_occupant.cate_occupant_person', 1, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (23, '', 'cate_corner_case', '难例（cornercase）', 1, 'cate_corner_case', 9, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (24, 'cate_corner_case', 'cate_corner_case_scene', '难例场景', 2, 'cate_corner_case.cate_corner_case_scene', 1, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (25, '', 'cate_issue', '问题', 1, 'cate_issue', 10, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (26, 'cate_issue', 'cate_issue_type', '问题类型', 2, 'cate_issue.cate_issue_type', 1, NULL, 1, 'system', NOW(), 'system', NOW(), 0);

INSERT INTO infra_tag_definition
    (id, tag_code, tag_name, category_code, tag_path, value_type, value_config, value_unit,
     description, status, creator, create_time, updater, update_time, deleted)
VALUES
    (1, 'tag_road_facility', '交通设施', 'cate_road_basic_attr', 'cate_road.cate_road_basic_attr.tag_road_facility', 'ENUM', '["信号灯","标识牌","减速带","收费站","铁路交叉","收费站入口","ETC通道（快速）","人工通道（慢速）"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (2, 'tag_road_lane_topology', '车道与拓扑特征', 'cate_road_basic_attr', 'cate_road.cate_road_basic_attr.tag_road_lane_topology', 'ENUM', '["匝道中","匝道入口","出入口","匝道出口","人行横道","停车港湾","应急车道","普通","环岛","立交交叉","路沿","硬路肩","主路车道数量减少","主路车道数量增加","窄道","路口掉头","中央缺口掉头","匝道汇入","分叉路口","十字路口","T字路口","Y字路口","收费站车道边界","国道无标线边界","减速带区域","路口停车线","服务区","加油站","矿区道路","车道数全维度（5档）","收费站通道","上匝道","下匝道","匝道分流"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (3, 'tag_road_geometry', '道路几何', 'cate_road_basic_attr', 'cate_road.cate_road_basic_attr.tag_road_geometry', 'ENUM', '["上坡","下坡","横坡","弯道","直道","小转弯（曲率半径>50m）","大转弯（曲率半径<50m）","掉头","S弯","连续弯道","环岛转弯","减速带","直行","小弯","大弯","连续弯道（S弯）","掉头（360°heading旋转）","连续弯","直角转弯"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (4, 'tag_road_marking', '道路标记', 'cate_road_basic_attr', 'cate_road.cate_road_basic_attr.tag_road_marking', 'ENUM', '["双线","实线","虚线","鱼骨线","白线","黄线","车道线不清晰","被覆盖","车道线附近存在震动标线/文字/箭头等干扰","双黄线","实虚线组合","减速标线","导流线","彩色标线","清晰","磨损","无标线","泥土积雪覆盖","新旧标线重叠","断续标线"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (5, 'tag_road_type_highway', '公路', 'cate_road_type', 'cate_road.cate_road_type.tag_road_type_highway', 'ENUM', '["非高速公路","高速公路","高速长直道","高速变道（车道数变化）","国道直道（双向两车道）","高速大曲率弯道","国道弯道","ETC专用道","桥梁（高速/普通公路）"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (6, 'tag_road_type_urban', '城市道路', 'cate_road_type', 'cate_road.cate_road_type.tag_road_type_urban', 'ENUM', '["快速路","主干路","次干路","支路","高架","城镇主路","城镇窄路"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (7, 'tag_road_type_other', '其他道路类型', 'cate_road_type', 'cate_road.cate_road_type.tag_road_type_other', 'ENUM', '["停车场","港口","内部道路","堆场","特殊封闭区域","非结构化道路"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (8, 'tag_road_surface_condition', '路面状态', 'cate_road_surface', 'cate_road.cate_road_surface.tag_road_surface_condition', 'ENUM', '["路面坑洼","破损","路面车辙","路面湿滑","积水","颠簸路面","积雪路面"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (9, 'tag_road_surface_material', '路面材料', 'cate_road_surface', 'cate_road.cate_road_surface.tag_road_surface_material', 'ENUM', '["柏油路面","水泥路面","石子路面","泥泞路面"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (10, 'tag_roadside_facility', '路侧设施', 'cate_roadside_element', 'cate_roadside.cate_roadside_element.tag_roadside_facility', 'ENUM', '["石墩","绿化带","路灯","广告牌","锥桶线（施工）","水马线（路障）","护栏","花坛边界"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (11, 'tag_roadside_vehicle_constraint', '车辆约束', 'cate_roadside_element', 'cate_roadside.cate_roadside_element.tag_roadside_vehicle_constraint', 'ENUM', '["限高","限宽设施","护栏","限高架"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (12, 'tag_roadside_surrounding_structure', '周围结构', 'cate_roadside_element', 'cate_roadside.cate_roadside_element.tag_roadside_surrounding_structure', 'ENUM', '["桥梁","涵洞","隧道","龙门架","涵洞侧壁","涵洞入口","洞内","连续涵洞（短间距多个）","隧道入口","连续隧道群","桥洞"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (13, 'tag_temp_road_status', '道路临时状态', 'cate_temp_road_status', 'cate_temp_road.cate_temp_road_status.tag_temp_road_status', 'ENUM', '["事故车占道","施工区域","收费站车道封闭","涵洞积水警示","施工区","改道路段","落石","施工锥桶线","施工围挡","铁马","施工设施"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (14, 'tag_participant_attr_position', '位置', 'cate_participant_attr', 'cate_participant.cate_participant_attr.tag_participant_attr_position', 'ENUM', '["前","前前","后方","左侧","右侧","左前","右前","左后","右后","横向偏置","盲区（<3 m）"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (15, 'tag_participant_attr_distance', '距离', 'cate_participant_attr', 'cate_participant.cate_participant_attr.tag_participant_attr_distance', 'NUMBER', NULL, 'm', NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (16, 'tag_participant_attr_azimuth', '方位角', 'cate_participant_attr', 'cate_participant.cate_participant_attr.tag_participant_attr_azimuth', 'NUMBER', NULL, '度（°）', NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (17, 'tag_participant_attr_posture', '姿态', 'cate_participant_attr', 'cate_participant.cate_participant_attr.tag_participant_attr_posture', 'ENUM', '["侧翻","同向","对向","斜向","横向","转弯","直道对向（heading 180°）","弯道对向","夜间（灯光干扰）","直道同向","弯道同向","坡道同向"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (18, 'tag_participant_attr_motion', '运动', 'cate_participant_attr', 'cate_participant.cate_participant_attr.tag_participant_attr_motion', 'ENUM', '["倒车","停车","变道（切入）","变道（切出）","右转弯","左转弯","并行","并行（前方多目标）","急刹","掉头","横穿","直行","起步","超越","被超越","靠边停车","排队","后向来车（-50m~-100m）","侧方换道","并排行驶","后向快速逼近","侧方加塞（cut-in）","对向来车","行人横穿","换道车辆","骑行者","多目标交会","静止→运动","减速→停车","静止等待","起步加速","急停（紧急制动）","领航车变道","自车变道","领航车连续变道","加塞变道","直道并排（heading一致，距离近）","弯道并排","多车并排","侧方切入","切出","匝道汇入","紧急切入","三点掉头","停车场内低速旋转"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (19, 'tag_participant_attr_speed', '速度', 'cate_participant_attr', 'cate_participant.cate_participant_attr.tag_participant_attr_speed', 'NUMBER', NULL, 'm/s', NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (20, 'tag_participant_attr_distance_dimension', '距离维度', 'cate_participant_attr', 'cate_participant.cate_participant_attr.tag_participant_attr_distance_dimension', 'ENUM', '["近距（<50m）","中距（50-150m）","远距（>150m）","远距（>100m）","超远距（>150m）","近距（<30m）","远距（30-80m）","极限远距（>120m）","近距","中距","远距（通用维度）"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (21, 'tag_participant_attr_target_density', '目标密度', 'cate_participant_attr', 'cate_participant.cate_participant_attr.tag_participant_attr_target_density', 'ENUM', '["目标密度（4档）"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (22, 'tag_participant_type_vehicle', '车辆', 'cate_participant_type', 'cate_participant.cate_participant_type.tag_participant_type_vehicle', 'ENUM', '["大型车","小型车","特殊功能车辆","特殊外形车辆","开门车","有附属物","直行头挂车","转弯头挂车（挂角大）","静止挂车","领航车（编队头部）","改装车","超宽车","静止挂车（type混淆","heading不确定）","路边停放","斜向停放","事故车（横在路中）","直行头挂车（车头/挂车微小差异）","转弯头挂车（挂角","分裂）","掉头头挂车（最大挂角）","连续弯","坡道","空载vs满载","领航车头挂车heading分离评测","目标类型（6类）"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (23, 'tag_participant_type_cycling', '骑行', 'cate_participant_type', 'cate_participant.cate_participant_type.tag_participant_type_cycling', 'ENUM', '["三轮骑行","两轮骑行"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (24, 'tag_participant_type_pedestrian_vru', '行人/VRU', 'cate_participant_type', 'cate_participant.cate_participant_type.tag_participant_type_pedestrian_vru', 'ENUM', '["行人","人群（横穿/路边/蹲坐/附属物）","摔倒","躺卧的行人"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (25, 'tag_participant_type_static_object', '静态物体', 'cate_participant_type', 'cate_participant.cate_participant_type.tag_participant_type_static_object', 'ENUM', '["三角警示牌","施工指示牌","遗洒物","锥桶","收费栏杆","护栏","墙体","锥筒","停放车辆","路沿","花坛","电线杆","隔离墩","树木","建筑物墙面","特种车辆","脚手架","铁马","施工围挡","落石","树枝","纸箱","大坑","木材","管材"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (26, 'tag_participant_type_animal', '动物', 'cate_participant_type', 'cate_participant.cate_participant_type.tag_participant_type_animal', 'ENUM', '["动物横穿","牛","羊","狗","动物"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (27, 'tag_ego_load', '载荷', 'cate_ego_basic_status', 'cate_ego.cate_ego_basic_status.tag_ego_load', 'ENUM', '["不带挂","满载","空载"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (28, 'tag_ego_behavior', '行为', 'cate_ego_basic_status', 'cate_ego.cate_ego_basic_status.tag_ego_behavior', 'ENUM', '["倒车","停车","变道（切入）","变道（切出）","右转弯","左转弯","并行","急刹","掉头","横穿","直行","起步","超越","被超越","靠边停车"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (29, 'tag_ego_speed', '速度', 'cate_ego_basic_status', 'cate_ego.cate_ego_basic_status.tag_ego_speed', 'NUMBER', NULL, 'm/s', NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (30, 'tag_ego_role_driving_mode', '驾驶模式', 'cate_ego_role', 'cate_ego.cate_ego_role.tag_ego_role_driving_mode', 'ENUM', '["单车模式"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (31, 'tag_ego_role_convoy', '编队角色', 'cate_ego_role', 'cate_ego.cate_ego_role.tag_ego_role_convoy', 'ENUM', '["编队头车","编队后车"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (32, 'tag_ego_role_convoy_distance', '编队间距', 'cate_ego_role', 'cate_ego.cate_ego_role.tag_ego_role_convoy_distance', 'ENUM', '["编队间距（3档）"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (33, 'tag_ego_usage_vehicle_type', '车辆类型', 'cate_ego_usage', 'cate_ego.cate_ego_usage.tag_ego_usage_vehicle_type', 'ENUM', '["数采车","编队运营车","测试车"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (34, 'tag_ego_load_mount_status', '挂载状态', 'cate_ego_load', 'cate_ego.cate_ego_load.tag_ego_load_mount_status', 'ENUM', '["车头","带挂","半挂满载","半挂空载","半挂部分载荷"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (35, 'tag_ego_load_description', '负载描述', 'cate_ego_load', 'cate_ego.cate_ego_load.tag_ego_load_description', 'STRING', NULL, NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (36, 'tag_environment_weather', '天气', 'cate_environment_natural', 'cate_environment.cate_environment_natural.tag_environment_weather', 'ENUM', '["雨天","晴天","沙尘","烟雾？","阴天","雪天","雾天","大雨","小雨","扬尘","多云","大风"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (37, 'tag_environment_illumination', '光照', 'cate_environment_natural', 'cate_environment.cate_environment_natural.tag_environment_illumination', 'ENUM', '["白天逆光","光线明暗变化","逆光","强光","车灯干扰","强反光","无路灯","对向车灯炫光","正午强光","对向车灯","隧道光照突变"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (38, 'tag_environment_sky_condition', '天色', 'cate_environment_natural', 'cate_environment.cate_environment_natural.tag_environment_sky_condition', 'ENUM', '["夜晚无路灯","夜晚对向强光","夜晚有路灯","日出","日落","正午","清晨","黄昏","白天","夜间"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (39, 'tag_environment_noise_interference', '噪点干扰', 'cate_environment_natural', 'cate_environment.cate_environment_natural.tag_environment_noise_interference', 'ENUM', '["夜间（点云稀疏）","扬尘（噪点→误占据）","扬尘-噪点","雨-噪点","水雾-噪点","前车浓烈尾气-噪点","风沙噪点"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (40, 'tag_digital_rtk_service_status', 'RTK服务状态', 'cate_digital_service', 'cate_digital.cate_digital_service.tag_digital_rtk_service_status', 'ENUM', '["无","良好","弱"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (41, 'tag_digital_rtk_signal_strength', 'RTK强度？', 'cate_digital_service', 'cate_digital.cate_digital_service.tag_digital_rtk_signal_strength', 'NUMBER', NULL, '?', NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (42, 'tag_digital_mobile_network_status', '移动通信状态', 'cate_digital_service', 'cate_digital.cate_digital_service.tag_digital_mobile_network_status', 'ENUM', '["无","良好","无网路段"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (43, 'tag_digital_mobile_signal_strength', '移动通信强度？', 'cate_digital_service', 'cate_digital.cate_digital_service.tag_digital_mobile_signal_strength', 'NUMBER', NULL, '?', NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (44, 'tag_digital_hd_map_status', '高精地图状态', 'cate_digital_service', 'cate_digital.cate_digital_service.tag_digital_hd_map_status', 'ENUM', '["无","有"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (45, 'tag_digital_toll_barrier_status', '收费站抬杆状态', 'cate_digital_service', 'cate_digital.cate_digital_service.tag_digital_toll_barrier_status', 'ENUM', '["未抬杆","已抬杆","杆关闭（静止等待）","杆打开（放行）","关闭→打开切换","打开→关闭切换"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (46, 'tag_digital_traffic_light_status', '信号灯状态', 'cate_digital_service', 'cate_digital.cate_digital_service.tag_digital_traffic_light_status', 'ENUM', '["红灯","黄灯","绿灯","左转","右转","直行箭头","多个红绿灯同时可见","主灯","辅灯","近灯","远灯","闪烁黄灯","灭灯","临时信号灯"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (47, 'tag_occupant_status', '驾乘状态', 'cate_occupant_person', 'cate_occupant.cate_occupant_person.tag_occupant_status', 'ENUM', '["主驾有人","副驾有人","车内无人+远程驾驶员"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (48, 'tag_corner_case_scenario', '具体场景', 'cate_corner_case_scene', 'cate_corner_case.cate_corner_case_scene.tag_corner_case_scenario', 'ENUM', '["对向来车","路口VRU横穿","领航车转弯","自车转弯","跟车掉头","目标切入","近距离VRU","近距离跟车","拥堵","多行人","遮挡","异型车","跟停盲区（领航车丢失）","近距盲区（<15m）","行人盲区","侧向盲区（换道/并排进入盲区）","挂车遮挡盲区","护栏误检为truck","自车挂车误检","标识牌误检","绿化带误检","涵洞壁误检","编队跟车（其他车辆插入领航车与自车间）","施工区（临时标线）","隧道（光照突变）","编队跟车遮挡（领航车遮挡）","前车遮挡部分","树木遮挡","雨雪泥污遮挡","交叉口多目标","编队跟车","拥堵缓行","前车遮挡后方","弯道盲区","建筑物后方","挂车自身遮挡","坡顶遮挡","接近收费站","通过收费站","离开收费站","收费站内领航车跟丢","无路灯高速公路","编队被插入","领航车被遮挡","前车急停至3m内","缓慢靠近（拥堵）","行人正前方横穿","鬼探头","骑行者前方横穿","停在车头前方","骑行者摔倒","电动车逆行","车头前方锥桶阵列","单车道收窄锥桶","锥桶倾倒","锥桶移位","锥桶+水马混合","异形车正前方","路面大坑","散落货物","倒地标识牌","左侧并排行驶","换道汇入","缓慢超越","急加速插入","行人同向行走","行人横穿","骑行者超越","停在左侧","异形车并排","右侧并排行驶","停在右侧","应急车道锥桶","异形车汇入","挂车旁行人行走","侧方鬼探头","挂车旁骑行者超越","停在挂车侧方","并排车辆与挂车并排","倒地行人","车头下方倒地行人","车头下方倒地锥桶","低矮路障","盲区内3+目标","扬尘+盲区","雨天+盲区","夜间+盲区","目标高速穿入盲区再穿出","超大目标","超小目标","大挂角转弯时挂车侧方盲区变化","遮挡程度（5档）","低速跟车","窄道通行（bbox侵入邻车道→heading偏转）"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (49, 'tag_issue_system', '系统', 'cate_issue_type', 'cate_issue.cate_issue_type.tag_issue_system', 'ENUM', '["并行","漏制动问题","其他关联系统","异常制动问题","跟停起步问题","故障问题","关联系统-EHPS","TBOX","无法轨迹跟随","功能模式问题","车道巡航","模式切换","切入切出问题","异常变道问题","压线","偏左","偏右","跟车类问题","收费站","异常转向问题","掉头","传感器问题","功能状态机问题","编队管理问题","V2V问题","MRC问题","单感知跟车","AVCU","编队手册","转向灯问题","关联系统-VDCU","溜车","碰撞风险问题","画龙问题","横向偏移问题","紧急制动问题","体验类问题","PBOX","域控问题","通信问题","HMI问题","关联系统-CDCU","鸣笛","其他","关联系统-EBS"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (50, 'tag_issue_neural_network', 'NN', 'cate_issue_type', 'cate_issue.cate_issue_type.tag_issue_neural_network', 'ENUM', '["抖动","漏检","红绿灯问题","OD 属性-遮挡","距离错误","OD 属性-姿态异常","角度错误","OD 属性-重复框","OD 属性-大小错误","运行异常：coredump","帧率异常等","抬杆检测问题","误检","OD 属性-截断","LD 属性-断线","LD 属性-颜色错误","LD 属性-清晰","磨损","LD 属性-被覆盖","遮挡","LD 属性-重线","视觉OCC问题","类别错误"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (51, 'tag_issue_em_object', 'EM-目标', 'cate_issue_type', 'cate_issue.cate_issue_type.tag_issue_em_object', 'ENUM', '["V2V_异常","Size不准","V2V定位_不可用","融合误检","VOD漏检","位置不准","速度不准","radar_误检","heading不准","FuOD误检","挂角位姿错误","OD误检","预测-目标未选中","LOD误检","预测_复杂道路结构","VOD误检","领航车问题(身份/位姿)","目标分裂","预测-轨迹侵入","融合漏检","运行异常：coredump","帧率异常等","ID跳变","FuOD漏检","OCC漏检","OCC误检","传感器故障","运动状态不准","OD漏检","LOD漏检","预测-目标识别过晚","类型错误","跳变","OD_heading偏"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (52, 'tag_issue_em_lane_marking', 'EM-车道线', 'cate_issue_type', 'cate_issue.cate_issue_type.tag_issue_em_lane_marking', 'ENUM', '["HDMap_地图引擎异常","HDMap_Heading偏左","偏右","跳变","HDMap_位置偏左","routing_无routing消息","运行异常：coredump","帧率异常等","HDMap_地图异常"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (53, 'tag_issue_em_localization', 'EM-定位', 'cate_issue_type', 'cate_issue.cate_issue_type.tag_issue_em_localization', 'ENUM', '["全局定位_网络信号不稳定","全局定位_初始化失败","初始化慢","传感器问题和故障","局部定位_持续偏向左侧","右侧","全局定位_heading偏差大","全局定位_传感器故障","局部定位_帧间变化大","全局定位_状态切换","运行异常：coredump","帧率异常等","全局定位_异常","局部定位_异常","全局定位_位置偏差大"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (54, 'tag_issue_planning_control', 'PNC', 'cate_issue_type', 'cate_issue.cate_issue_type.tag_issue_planning_control', 'ENUM', '["pavaro","刹停不起步","跟起失败","跟车往一侧偏","跟车距离过近","碰撞风险","安全监控模块safety monitor","规划轨迹异常","跨车道画龙","EPB拉起","释放异常","跟车距离近","画龙压线","起步过慢","转向灯","双闪异常开启","关闭","制动响应不足","方向盘左右摆","起步顿挫","不舒适","规划轨迹跳变","纵向控制","与障碍物横向位置过近","跟车距离远","收费站专项","横向避让类","制动不及时","转向过大","过急","减速过大","变道失败","加速过大","巡航顿挫","跟车距离波动","压线行驶","横向控制误差大","变道不平顺","制动过大","路径决策错误","异常点刹","安全模块safety","漏制动","异常急刹","横向控制","轻微画龙","速度决策错误","漏刹","跟停过近","变道决策错误","跟车压线","运行异常：coredump","帧率异常等","安全功能","软件运行异常","异常刹停","跟停顿挫","跟停二次起步","与障碍物横向位置近","模式切换错误","进入错误车道","车道保持不居中","纵向控制误差大","跟停过远","变道异常","横向避让决策错误","制动响应超调","扭矩响应异常","其他"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0),
    (55, 'tag_issue_software', '软件', 'cate_issue_type', 'cate_issue.cate_issue_type.tag_issue_software', 'ENUM', '["ADCU3 功能模块问题","SOC数据接入问题","编队管理问题","域控OS","硬件问题","SOC 性能问题","中间件功能问题","SOC 底软问题","ADCU3 状态机问题","SOC 故障诊断问题","ADCU3 通信问题","HMI 问题","运行异常：coredump","帧率异常等","MCU数据接入问题"]', NULL, NULL, 1, 'system', NOW(), 'system', NOW(), 0);

-- 初始化快照直接按业务编码从发布表生成，避免手写 JSON 与表数据不一致。
CREATE OR REPLACE FUNCTION pg_temp.build_tag_category_node(p_category_code VARCHAR)
RETURNS JSONB
LANGUAGE plpgsql
AS $function$
DECLARE
    current_tag_category public.infra_tag_category%ROWTYPE;
BEGIN
    SELECT *
    INTO STRICT current_tag_category
    FROM public.infra_tag_category
    WHERE category_code = p_category_code AND deleted = 0;

    RETURN jsonb_build_object(
        'parentCategoryCode', current_tag_category.parent_category_code,
        'categoryCode', current_tag_category.category_code,
        'categoryName', current_tag_category.category_name,
        'level', current_tag_category.level,
        'categoryPath', current_tag_category.category_path,
        'sortOrder', current_tag_category.sort_order,
        'description', current_tag_category.description,
        'status', current_tag_category.status,
        'creator', current_tag_category.creator,
        'createTime', current_tag_category.create_time,
        'updater', current_tag_category.updater,
        'updateTime', current_tag_category.update_time,
        'children', COALESCE((
            SELECT jsonb_agg(
                pg_temp.build_tag_category_node(child_tag_category.category_code)
                ORDER BY child_tag_category.sort_order, child_tag_category.category_code)
            FROM public.infra_tag_category child_tag_category
            WHERE child_tag_category.parent_category_code = current_tag_category.category_code
              AND child_tag_category.deleted = 0
        ), '[]'::jsonb),
        'tags', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'tagCode', tag_definition.tag_code,
                'tagName', tag_definition.tag_name,
                'categoryCode', tag_definition.category_code,
                'tagPath', tag_definition.tag_path,
                'valueType', tag_definition.value_type,
                'valueConfig', tag_definition.value_config,
                'valueUnit', tag_definition.value_unit,
                'description', tag_definition.description,
                'status', tag_definition.status,
                'creator', tag_definition.creator,
                'createTime', tag_definition.create_time,
                'updater', tag_definition.updater,
                'updateTime', tag_definition.update_time
            ) ORDER BY tag_definition.tag_code)
            FROM public.infra_tag_definition tag_definition
            WHERE tag_definition.category_code = current_tag_category.category_code
              AND tag_definition.deleted = 0
        ), '[]'::jsonb)
    );
END;
$function$;

INSERT INTO public.infra_tag_tree_version
    (id, version_code, version_name, status, reject_reason, reviewer, review_time, is_active,
     description, snapshot_data, diff_data, published_time, creator, create_time,
     updater, update_time, deleted)
SELECT
    1, 'v1.0.0', '标签树初始版本', 2, NULL, 'system', NOW(), 1,
    '根据标签树_final_v13.xlsx初始化',
    jsonb_build_object(
        'versionCode', 'v1.0.0',
        'totalCategories', (SELECT COUNT(*) FROM public.infra_tag_category WHERE deleted = 0),
        'totalTags', (SELECT COUNT(*) FROM public.infra_tag_definition WHERE deleted = 0),
        'tree', COALESCE((
            SELECT jsonb_agg(
                pg_temp.build_tag_category_node(root_tag_category.category_code)
                ORDER BY root_tag_category.sort_order, root_tag_category.category_code)
            FROM public.infra_tag_category root_tag_category
            WHERE root_tag_category.parent_category_code = ''
              AND root_tag_category.deleted = 0
        ), '[]'::jsonb)
    ),
    NULL, NOW(), 'system', NOW(), 'system', NOW(), 0;
-- 初始化数据显式指定表主键，随后将序列推进到各表最大 ID 的下一位。
SELECT setval('public.infra_tag_category_seq',
    COALESCE((SELECT MAX(id) FROM public.infra_tag_category), 0) + 1, FALSE);
SELECT setval('public.infra_tag_definition_seq',
    COALESCE((SELECT MAX(id) FROM public.infra_tag_definition), 0) + 1, FALSE);
SELECT setval('public.infra_tag_tree_version_seq',
    COALESCE((SELECT MAX(id) FROM public.infra_tag_tree_version), 0) + 1, FALSE);
SELECT setval('public.infra_tag_result_seq',
    COALESCE((SELECT MAX(id) FROM public.infra_tag_result), 0) + 1, FALSE);

COMMIT;

-- Verification queries
SELECT COUNT(*) AS category_count FROM infra_tag_category WHERE deleted = 0;
SELECT COUNT(*) AS tag_count FROM infra_tag_definition WHERE deleted = 0;
SELECT version_code, status, is_active
FROM infra_tag_tree_version
WHERE version_code = 'v1.0.0';
SELECT COUNT(*) AS result_partition_count
FROM pg_inherits
WHERE inhparent = 'public.infra_tag_result'::regclass;
