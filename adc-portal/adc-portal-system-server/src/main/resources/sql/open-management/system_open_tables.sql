-- 开放平台管控面建表脚本（PostgreSQL）
-- 禁止外键与级联，关联关系在应用层维护
-- 删除策略：应用/服务组/API 属主数据，不允许删除，只允许禁用；
--          授权关系撤销为逻辑删除（deleted=1），重新授权时复活原行
-- 状态列一律 xx_status，取值从 1 开始的数值枚举；唯一例外 tenant_check（开关而非生命周期状态）
-- 唯一索引只建在业务列上，不带 deleted
-- 主键不用 BIGSERIAL：portal 全局 id-type: NONE，主键由应用层配合 @KeySequence 生成，故显式建序列

START TRANSACTION;

-- ========== 1. 应用 ==========
CREATE SEQUENCE public.system_open_app_seq START WITH 1 INCREMENT BY 1;

CREATE TABLE public.system_open_app (
    id              BIGINT        NOT NULL,
    app_code        VARCHAR(64)   NOT NULL,
    app_name        VARCHAR(128)  NOT NULL DEFAULT '',
    app_key         VARCHAR(64)   NOT NULL,
    app_secret      VARCHAR(128)  NOT NULL,
    enabled_status  INTEGER       NOT NULL DEFAULT 1,
    description     VARCHAR(512)  NOT NULL DEFAULT '',
    creator         VARCHAR(64)   NOT NULL DEFAULT '',
    create_time     TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater         VARCHAR(64)   NOT NULL DEFAULT '',
    update_time     TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted         INTEGER       NOT NULL DEFAULT 0,
    CONSTRAINT pk_system_open_app PRIMARY KEY (id),
    CONSTRAINT uk_system_open_app_app_code UNIQUE (app_code),
    CONSTRAINT uk_system_open_app_app_key UNIQUE (app_key),
    CONSTRAINT ck_system_open_app_enabled_status CHECK (enabled_status IN (1, 2)),
    CONSTRAINT ck_system_open_app_deleted CHECK (deleted IN (0, 1))
);
ALTER SEQUENCE public.system_open_app_seq OWNED BY public.system_open_app.id;

COMMENT ON TABLE  public.system_open_app IS '开放平台应用';
COMMENT ON COLUMN public.system_open_app.id IS '应用ID，由 system_open_app_seq 生成';
COMMENT ON COLUMN public.system_open_app.app_code IS '业务唯一标识，创建后不可变更';
COMMENT ON COLUMN public.system_open_app.app_key IS '应用凭证标识';
COMMENT ON COLUMN public.system_open_app.app_secret IS 'HMAC 密钥';
COMMENT ON COLUMN public.system_open_app.enabled_status IS '启用状态：1=启用，2=禁用；应用不做删除，下线即置为禁用';
COMMENT ON COLUMN public.system_open_app.deleted IS '逻辑删除标记：0=未删除，1=已删除';

-- ========== 2. API 定义 ==========
CREATE SEQUENCE public.system_open_api_seq START WITH 1 INCREMENT BY 1;

CREATE TABLE public.system_open_api (
    id               BIGINT        NOT NULL,
    api_code         VARCHAR(64)   NOT NULL,
    name             VARCHAR(128)  NOT NULL DEFAULT '',
    path             VARCHAR(256)  NOT NULL,
    method           VARCHAR(10)   NOT NULL,
    invoke_type      VARCHAR(10)   NOT NULL DEFAULT 'HTTP',
    service_name     VARCHAR(128)  NOT NULL DEFAULT '',
    service_url      VARCHAR(512)  NOT NULL DEFAULT '',
    timeout_ms       INTEGER       NOT NULL DEFAULT 5000,
    published_status INTEGER       NOT NULL DEFAULT 1,
    tenant_check     INTEGER       NOT NULL DEFAULT 2,
    external_visible INTEGER       NOT NULL DEFAULT 1,
    description      VARCHAR(512)  NOT NULL DEFAULT '',
    request_schema   TEXT          NOT NULL DEFAULT '',
    response_schema  TEXT          NOT NULL DEFAULT '',
    creator          VARCHAR(64)   NOT NULL DEFAULT '',
    create_time      TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater          VARCHAR(64)   NOT NULL DEFAULT '',
    update_time      TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted          INTEGER       NOT NULL DEFAULT 0,
    CONSTRAINT pk_system_open_api PRIMARY KEY (id),
    CONSTRAINT uk_system_open_api_api_code UNIQUE (api_code),
    CONSTRAINT uk_system_open_api_path_method UNIQUE (path, method),
    CONSTRAINT ck_system_open_api_published_status CHECK (published_status IN (1, 2, 3)),
    CONSTRAINT ck_system_open_api_tenant_check CHECK (tenant_check IN (1, 2)),
    CONSTRAINT ck_system_open_api_external_visible CHECK (external_visible IN (1, 2)),
    CONSTRAINT ck_system_open_api_deleted CHECK (deleted IN (0, 1))
);
ALTER SEQUENCE public.system_open_api_seq OWNED BY public.system_open_api.id;

COMMENT ON TABLE  public.system_open_api IS '开放平台API定义';
COMMENT ON COLUMN public.system_open_api.api_code IS '业务唯一标识，创建后不可变更';
COMMENT ON COLUMN public.system_open_api.path IS '对外路径，不含 /open 前缀';
COMMENT ON COLUMN public.system_open_api.invoke_type IS '调用类型：HTTP=直连后端地址，FEIGN=Nacos服务发现';
COMMENT ON COLUMN public.system_open_api.service_name IS 'Nacos服务名，仅 invoke_type=FEIGN 时使用';
COMMENT ON COLUMN public.system_open_api.service_url IS 'HTTP地址，仅 host:port，路径由 path 承担；仅 invoke_type=HTTP 时使用';
COMMENT ON COLUMN public.system_open_api.published_status IS '发布状态：1=草稿，2=已发布，3=已下架';
COMMENT ON COLUMN public.system_open_api.tenant_check IS '租户校验：1=需要租户，2=无需租户';
COMMENT ON COLUMN public.system_open_api.external_visible IS '外网是否展示：1=展示在公开目录，2=不展示但网关仍可转发调用（如打标台接口）';
COMMENT ON COLUMN public.system_open_api.request_schema IS '入参定义，JSON Schema 文本；入参位置由 method 推导（GET=query，其余=请求体）；发布前必填';
COMMENT ON COLUMN public.system_open_api.response_schema IS '出参定义，JSON Schema 文本，只描述响应体 data 字段；发布前必填';

-- ========== 3. 服务组 ==========
CREATE SEQUENCE public.system_open_service_group_seq START WITH 1 INCREMENT BY 1;

CREATE TABLE public.system_open_service_group (
    id              BIGINT        NOT NULL,
    name            VARCHAR(128)  NOT NULL DEFAULT '',
    description     VARCHAR(512)  NOT NULL DEFAULT '',
    enabled_status  INTEGER       NOT NULL DEFAULT 1,
    creator         VARCHAR(64)   NOT NULL DEFAULT '',
    create_time     TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater         VARCHAR(64)   NOT NULL DEFAULT '',
    update_time     TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted         INTEGER       NOT NULL DEFAULT 0,
    CONSTRAINT pk_system_open_service_group PRIMARY KEY (id),
    CONSTRAINT ck_system_open_service_group_enabled_status CHECK (enabled_status IN (1, 2)),
    CONSTRAINT ck_system_open_service_group_deleted CHECK (deleted IN (0, 1))
);
ALTER SEQUENCE public.system_open_service_group_seq OWNED BY public.system_open_service_group.id;

COMMENT ON TABLE  public.system_open_service_group IS '开放平台服务组';
COMMENT ON COLUMN public.system_open_service_group.enabled_status IS '启用状态：1=启用，2=禁用；禁用后组内API对所有应用立即不可调用';

-- ========== 4. API 与服务组关联 ==========
CREATE SEQUENCE public.system_open_api_service_group_seq START WITH 1 INCREMENT BY 1;

CREATE TABLE public.system_open_api_service_group (
    id           BIGINT        NOT NULL,
    api_id       BIGINT        NOT NULL,
    group_id     BIGINT        NOT NULL,
    creator      VARCHAR(64)   NOT NULL DEFAULT '',
    create_time  TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater      VARCHAR(64)   NOT NULL DEFAULT '',
    update_time  TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted      INTEGER       NOT NULL DEFAULT 0,
    CONSTRAINT pk_system_open_api_service_group PRIMARY KEY (id),
    CONSTRAINT uk_system_open_api_service_group_api_group UNIQUE (api_id, group_id),
    CONSTRAINT ck_system_open_api_service_group_deleted CHECK (deleted IN (0, 1))
);
ALTER SEQUENCE public.system_open_api_service_group_seq OWNED BY public.system_open_api_service_group.id;
CREATE INDEX idx_system_open_api_service_group_group_id ON public.system_open_api_service_group(group_id);

COMMENT ON TABLE  public.system_open_api_service_group IS 'API与服务组关联';
COMMENT ON COLUMN public.system_open_api_service_group.api_id IS '关联 system_open_api.id（数字主键）';
COMMENT ON COLUMN public.system_open_api_service_group.group_id IS '关联 system_open_service_group.id（数字主键）';
COMMENT ON COLUMN public.system_open_api_service_group.deleted IS '移出服务组置1，重新加入时复活本行而非新增';

-- ========== 5. 应用与服务组授权 ==========
CREATE SEQUENCE public.system_open_app_service_group_seq START WITH 1 INCREMENT BY 1;

CREATE TABLE public.system_open_app_service_group (
    id           BIGINT        NOT NULL,
    app_id       BIGINT        NOT NULL,
    group_id     BIGINT        NOT NULL,
    expire_at    TIMESTAMP(6),
    creator      VARCHAR(64)   NOT NULL DEFAULT '',
    create_time  TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater      VARCHAR(64)   NOT NULL DEFAULT '',
    update_time  TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted      INTEGER       NOT NULL DEFAULT 0,
    CONSTRAINT pk_system_open_app_service_group PRIMARY KEY (id),
    CONSTRAINT uk_system_open_app_service_group_app_group UNIQUE (app_id, group_id),
    CONSTRAINT ck_system_open_app_service_group_deleted CHECK (deleted IN (0, 1))
);
ALTER SEQUENCE public.system_open_app_service_group_seq OWNED BY public.system_open_app_service_group.id;
CREATE INDEX idx_system_open_app_service_group_app_id ON public.system_open_app_service_group(app_id);

COMMENT ON TABLE  public.system_open_app_service_group IS '应用与服务组授权';
COMMENT ON COLUMN public.system_open_app_service_group.app_id IS '关联 system_open_app.id（数字主键）';
COMMENT ON COLUMN public.system_open_app_service_group.group_id IS '关联 system_open_service_group.id（数字主键）';
COMMENT ON COLUMN public.system_open_app_service_group.expire_at IS '过期时间，NULL 表示永不过期';
COMMENT ON COLUMN public.system_open_app_service_group.deleted IS '撤销授权置1，重新授权时复活本行并更新 expire_at';

-- ========== 6. 应用与租户授权 ==========
CREATE SEQUENCE public.system_open_app_tenant_seq START WITH 1 INCREMENT BY 1;

CREATE TABLE public.system_open_app_tenant (
    id           BIGINT        NOT NULL,
    app_id       BIGINT        NOT NULL,
    tenant_id    BIGINT        NOT NULL,
    expire_at    TIMESTAMP(6),
    creator      VARCHAR(64)   NOT NULL DEFAULT '',
    create_time  TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater      VARCHAR(64)   NOT NULL DEFAULT '',
    update_time  TIMESTAMP(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted      INTEGER       NOT NULL DEFAULT 0,
    CONSTRAINT pk_system_open_app_tenant PRIMARY KEY (id),
    CONSTRAINT uk_system_open_app_tenant_app_tenant UNIQUE (app_id, tenant_id),
    CONSTRAINT ck_system_open_app_tenant_deleted CHECK (deleted IN (0, 1))
);
ALTER SEQUENCE public.system_open_app_tenant_seq OWNED BY public.system_open_app_tenant.id;
CREATE INDEX idx_system_open_app_tenant_app_id ON public.system_open_app_tenant(app_id);

COMMENT ON TABLE  public.system_open_app_tenant IS '应用与租户授权';
COMMENT ON COLUMN public.system_open_app_tenant.app_id IS '关联 system_open_app.id（数字主键）';
COMMENT ON COLUMN public.system_open_app_tenant.tenant_id IS '租户ID，对应 system_tenant.id';
COMMENT ON COLUMN public.system_open_app_tenant.expire_at IS '过期时间，NULL 表示永不过期';
COMMENT ON COLUMN public.system_open_app_tenant.deleted IS '撤销授权置1，重新授权时复活本行并更新 expire_at';


COMMIT;

-- Verification
-- SELECT table_name FROM information_schema.tables
--  WHERE table_schema = 'public' AND table_name LIKE 'system_open_%' ORDER BY table_name;
-- 期望 6 行
