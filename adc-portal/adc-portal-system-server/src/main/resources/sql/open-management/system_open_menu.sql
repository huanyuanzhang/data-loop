-- 开放平台管控面菜单与权限点初始化脚本（PostgreSQL）
-- 新建「开放平台」一级目录，与「系统管理」平级；4 个二级菜单挂其下，22 个按钮权限点
--
-- 为什么显式硬编码 id 而不用 lastval()：
--   MenuDO 使用 @KeySequence("system_menu_seq") + 裸 @TableId，配合 portal 全局 id-type: NONE，
--   主键由应用层生成，system_menu.id 列上没有 DEFAULT nextval(...)。
--   因此裸 INSERT 会撞 NOT NULL 约束，lastval() 会报 lastval is not yet defined in this session。
--   脚本形态参照 infra 模块的 sql/tag-management/tag_initial_data.sql。
--
-- 执行前必须先跑号段占用检查，两条都要通过：
--   SELECT COUNT(*) FROM system_menu WHERE id BETWEEN 3000 AND 3099;   -- 必须为 0
--   SELECT MAX(id) FROM system_menu;                                    -- 确认号段不冲突
-- 若 3000-3099 已被占用，整段平移到空闲号段后再执行（同步修改末尾 verification 的范围）。
--
-- 菜单插入后无需再往 system_role_menu 写数据：超级管理员角色在 PermissionServiceImpl 中直接
-- 短路放行全部权限，联调时使用管理员账号即可。非超管角色需在前端「角色管理」界面勾选后才有权限。
--
-- component 与 component_name 目前是占位：本次迁移只做后端，Vue 页面另开任务，
-- 页面就绪前点击菜单会报组件未找到，属预期状态。

START TRANSACTION;

INSERT INTO system_menu
    (id, name, permission, type, sort, parent_id, path, icon, component, component_name,
     status, visible, keep_alive, always_show, creator, create_time, updater, update_time, deleted)
VALUES
    -- 一级目录：开放平台，与「系统管理」平级
    (3000, '开放平台', '', 1, 90, 0, 'open', 'ep:connection', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),

    -- 应用管理
    (3010, '应用管理', '', 2, 1, 3000, 'app', '', 'system/open/app/index', 'OpenApp',
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3011, '应用查询', 'open:app:query',         3, 1, 3010, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3012, '应用创建', 'open:app:create',        3, 2, 3010, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3013, '应用修改', 'open:app:update',        3, 3, 3010, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3014, '重置密钥', 'open:app:reset-secret',  3, 4, 3010, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3015, '启用禁用', 'open:app:update-status', 3, 5, 3010, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),

    -- API 管理
    (3020, 'API管理', '', 2, 2, 3000, 'api', '', 'system/open/api/index', 'OpenApi',
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3021, 'API查询', 'open:api:query',     3, 1, 3020, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3022, 'API创建', 'open:api:create',    3, 2, 3020, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3023, 'API修改', 'open:api:update',    3, 3, 3020, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3024, 'API发布', 'open:api:publish',   3, 4, 3020, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3025, 'API下架', 'open:api:unpublish', 3, 5, 3020, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),

    -- 服务组管理
    (3030, '服务组管理', '', 2, 3, 3000, 'service-group', '', 'system/open/servicegroup/index', 'OpenServiceGroup',
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3031, '服务组查询', 'open:service-group:query',         3, 1, 3030, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3032, '服务组创建', 'open:service-group:create',        3, 2, 3030, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3033, '服务组修改', 'open:service-group:update',        3, 3, 3030, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3034, '服务组启停', 'open:service-group:update-status', 3, 4, 3030, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3035, '加入API',   'open:service-group:add-api',       3, 5, 3030, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3036, '移出API',   'open:service-group:remove-api',    3, 6, 3030, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),

    -- 授权管理
    (3040, '授权管理', '', 2, 4, 3000, 'authorization', '', 'system/open/authorization/index', 'OpenAuthorization',
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3041, '服务组授权查询', 'open:authorization:query-service-group',  3, 1, 3040, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3042, '服务组授权',     'open:authorization:grant-service-group',  3, 2, 3040, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3043, '服务组撤销授权', 'open:authorization:revoke-service-group', 3, 3, 3040, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3044, '租户授权查询',   'open:authorization:query-tenant',         3, 4, 3040, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3045, '租户授权',       'open:authorization:grant-tenant',         3, 5, 3040, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (3046, '租户撤销授权',   'open:authorization:revoke-tenant',        3, 6, 3040, '', '', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0);

-- 初始化数据显式指定表主键，随后将序列推进到最大 ID 的下一位。
SELECT setval('system_menu_seq', COALESCE((SELECT MAX(id) FROM system_menu), 0) + 1, FALSE);

COMMIT;

-- Verification
-- 期望：1 → 1 行，2 → 4 行，3 → 22 行，合计 27 行
SELECT type, COUNT(*) FROM system_menu WHERE id BETWEEN 3000 AND 3099 GROUP BY type ORDER BY type;
SELECT id, name, permission, type, parent_id, path, component
FROM system_menu
WHERE id BETWEEN 3000 AND 3099
ORDER BY id;
