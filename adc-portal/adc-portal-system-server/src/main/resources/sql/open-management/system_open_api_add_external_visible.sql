-- 给已存在的 system_open_api 表补 external_visible 列（PostgreSQL 迁移脚本）
--
-- 为什么需要这份：external_visible 是后加的列，建表脚本 system_open_tables.sql 已同步更新（供全新空库用），
-- 但开放平台上线时已建好的库里那张 system_open_api 表没有这列。改 CREATE 脚本对已存在的表无效，
-- 必须用 ALTER 补列，补完才能跑 open_tagging_station_api.sql（其 INSERT 写到了 external_visible）。
--
-- 执行库：portal 系统库。
-- 执行顺序：先跑本脚本补列 → 再跑 open_tagging_station_api.sql 注册打标台接口。
-- 向后兼容：DEFAULT 1（展示），已有的开放平台 API 全部回填为 1，行为不变；打标台接口在 seed 里显式置 2。
-- 幂等：ADD COLUMN IF NOT EXISTS 可重复执行；约束用先删后加，重跑不报错。

START TRANSACTION;

ALTER TABLE public.system_open_api ADD COLUMN IF NOT EXISTS external_visible INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.system_open_api DROP CONSTRAINT IF EXISTS ck_system_open_api_external_visible;
ALTER TABLE public.system_open_api ADD CONSTRAINT ck_system_open_api_external_visible CHECK (external_visible IN (1, 2));

COMMENT ON COLUMN public.system_open_api.external_visible IS '外网是否展示：1=展示在公开目录，2=不展示但网关仍可转发调用（如打标台接口）';

COMMIT;

-- Verification：期望返回 1 行，column_name=external_visible
SELECT column_name, data_type, column_default, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'system_open_api' AND column_name = 'external_visible';
