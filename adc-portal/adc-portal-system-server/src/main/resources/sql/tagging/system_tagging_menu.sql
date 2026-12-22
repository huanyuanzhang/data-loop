-- 标签打标管控面菜单初始化脚本（PostgreSQL）
-- 新建「数采打标」一级目录，下挂 4 个二级菜单，与前端交互原型侧边栏一致：
--   打标计划 / 打标记录 / CLIP台账 / 人员访问码
-- 只建菜单，不建按钮级权限点（type=3）。collection 6 个 Controller 均未加 @PreAuthorize，
-- 后端不依赖权限串；前端若要按钮级显隐再按需补。
--
-- 二级菜单 ↔ collection 管理端 Controller 路径：
--   打标计划   /collection/tagging/plan       打标记录 /collection/tagging/record
--   CLIP台账   /collection/tagging/clip       人员访问码 /collection/tagging/access-code
--
-- ⚠️ 执行库：portal 系统库的 system_menu 表，与 collection 业务库的 dc_tag_schema.sql 不是同一个库。
-- ⚠️ 层级：原型把这 4 个页面挂在已有「标签管理」组下。本脚本用独立顶级目录「数采打标」，不依赖其 menu id。
--    若要挂到「标签管理」下：删掉第 1 段目录 INSERT，并把第 2 段的 parent_id 子查询换成「标签管理」目录的 id。
--
-- id 全部交给数据库自动生成，不硬编码：portal 全局 id-type:NONE，主键由应用层配合 @KeySequence("system_menu_seq") 生成，
-- 列上无 DEFAULT nextval(...)。这里显式取 nextval('system_menu_seq')，二级菜单的 parent_id 用子查询按目录名自动解析，
-- 因此无需先查出目录 id 再手填，整段一次执行完。
--
-- component / component_name 是占位：Vue 页面就绪前点菜单会报组件未找到，属预期。

START TRANSACTION;

-- ========== 1. 一级目录 ==========
INSERT INTO system_menu
    (id, name, permission, type, sort, parent_id, path, icon, component, component_name,
     status, visible, keep_alive, always_show, creator, create_time, updater, update_time, deleted)
VALUES
    (nextval('system_menu_seq'), '数采打标', '', 1, 95, 0, 'tagging', 'ep:collection-tag', '', NULL,
     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0);

-- ========== 2. 二级菜单（4 个）==========
-- parent_id 用子查询按目录名「数采打标」自动解析，不写死。
INSERT INTO system_menu
    (id, name, permission, type, sort, parent_id, path, icon, component, component_name,
     status, visible, keep_alive, always_show, creator, create_time, updater, update_time, deleted)
VALUES
    (nextval('system_menu_seq'), '打标计划',   '', 2, 1, (SELECT id FROM system_menu WHERE name = '数采打标' AND type = 1 AND parent_id = 0 AND deleted = 0 ORDER BY id DESC LIMIT 1), 'plan',        '', 'collection/tagging/plan/index',       'TagPlan',       0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (nextval('system_menu_seq'), '打标记录',   '', 2, 2, (SELECT id FROM system_menu WHERE name = '数采打标' AND type = 1 AND parent_id = 0 AND deleted = 0 ORDER BY id DESC LIMIT 1), 'record',      '', 'collection/tagging/record/index',     'TagRecord',     0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (nextval('system_menu_seq'), 'CLIP台账',   '', 2, 3, (SELECT id FROM system_menu WHERE name = '数采打标' AND type = 1 AND parent_id = 0 AND deleted = 0 ORDER BY id DESC LIMIT 1), 'clip',        '', 'collection/tagging/clip/index',       'TagClip',       0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0),
    (nextval('system_menu_seq'), '人员访问码', '', 2, 4, (SELECT id FROM system_menu WHERE name = '数采打标' AND type = 1 AND parent_id = 0 AND deleted = 0 ORDER BY id DESC LIMIT 1), 'access-code', '', 'collection/tagging/accesscode/index', 'TagAccessCode', 0, TRUE, TRUE, TRUE, '1', NOW(), '1', NOW(), 0);

COMMIT;

-- Verification：期望目录 1 行 + 二级菜单 4 行 = 5 行
SELECT id, name, type, parent_id, path, component
FROM system_menu
WHERE deleted = 0
  AND (name = '数采打标' AND type = 1 AND parent_id = 0
       OR parent_id = (SELECT id FROM system_menu WHERE name = '数采打标' AND type = 1 AND parent_id = 0 AND deleted = 0 ORDER BY id DESC LIMIT 1))
ORDER BY type, sort;
