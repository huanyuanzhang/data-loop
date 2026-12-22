-- 开放平台 - 打标台 API 注册脚本（PostgreSQL）
-- 把 collection 的 TagStationApi 10 个接口（/rpc-api/collection/tagging-station/**）批量登记到开放平台，
-- 免去在管控面「API管理」逐个手工添加。
--
-- ⚠️ 执行库：portal 系统库（system_open_* 表所在库），与 dc_tag_schema.sql（collection 业务库）不是同一个库。
--
-- 网关转发原理（已在 adc-open 源码核实）：
--   外部实际调用路径 = /open + system_open_api.path（PathPrefixEnum.OPEN_PREFIX）；
--   网关剥掉 /open 前缀后，剩余串必须与 path 列完全同形，否则鉴权缓存 key 对不上（DispatchServiceImpl#stripOpenPrefix）；
--   invoke_type=FEIGN 时 target = http://{Nacos 服务实例} + path（InvocationServiceImpl#resolveBaseUrl/buildTargetUrl），
--   故 path 列填 collection 后端真实路由 /rpc-api/collection/tagging-station/xxx，service_name 填 Nacos 服务名 adc-data-collection。
--   例：外部调 POST /open/rpc-api/collection/tagging-station/login → 转发到 http://adc-data-collection实例/rpc-api/collection/tagging-station/login
--
-- 字段取值依据：
--   published_status=2（已发布）——只有已发布 API 才进鉴权路由清单（AuthorizationServiceImpl#buildAuthMap）；
--   tenant_check=2（无需租户）——打标台走「访问码 + stationToken」双层鉴权，不带平台登录态/租户；
--   external_visible=2（不展示但网关仍可转发）——列注释原文即「如打标台接口」，打标台不进公开目录；
--   request_schema/response_schema —— 按 TagStationApi 契约的 Req/Resp DTO 逐字段转 JSON Schema 填入：
--     · request_schema 描述入参对象（GET 为 query 串，POST 为请求体；位置由 method 推导）；
--     · response_schema 只描述 CommonResult.data 字段（列注释口径），不含 code/msg 外层包装；
--     · Java Long/Integer → integer（Long 标 format:int64），LocalDate → string(format:date)，Boolean → boolean。
--
-- ⚠️ 调通三要素：API 已发布 + API 属于「启用中的服务组」+「调用方应用被授权该服务组」。
--   本脚本一次性建齐五张表数据，整段在一个事务里，可直接对 portal 系统库执行，无需手工查 id。
--
-- id / code 生成口径（与 portal 应用层完全一致，全部交给数据库自动生成，不硬编码）：
--   id        —— 取各自序列 nextval(...)（portal 全局 id-type:NONE，主键由应用层配合 @KeySequence 生成，列上无 DEFAULT）；
--   api_code  —— OpenCodeGenerator.nextApiCode()：'api' + yyyyMMddHHmmssSSS(17位) + 8位随机；
--   app_code  —— OpenCodeGenerator.nextAppCode()：'app' + 同上；
--   app_key   —— AppServiceImpl.createApp()：IdUtil.fastSimpleUUID()，即 32 位小写十六进制；
--   app_secret—— 同 app_key，32 位小写十六进制（HMAC 验签密钥）。
--   下方用 to_char(now(),'YYYYMMDDHH24MISSMS') 拼 17 位时间戳、md5(random()) 取随机段，格式与 Java 端一致；
--   关联表不写死 id，改用「按 path 前缀 / 服务组名 / 应用名」JOIN 自动解析出 api_id / group_id / app_id。
--
-- ⚠️ app_key / app_secret 由本脚本随机生成，执行后必须用末尾 verification 的 SELECT 读出来交给打标台前端配置，
--    脚本本身不回显密钥到任何文件。app_secret 是验签密钥，泄露即可伪造调用。

START TRANSACTION;

-- ========== 1. API 定义（10 条）==========
INSERT INTO system_open_api
    (id, api_code, name, path, method, invoke_type, service_name, service_url, timeout_ms,
     published_status, tenant_check, external_visible, description, request_schema, response_schema,
     creator, create_time, updater, update_time, deleted)
VALUES
    (nextval('system_open_api_seq'), 'api' || to_char(now(), 'YYYYMMDDHH24MISSMS') || substr(md5(random()::text), 1, 8), '访问码登录', '/rpc-api/collection/tagging-station/login', 'POST', 'FEIGN', 'adc-data-collection', '', 5000, 2, 2, 2, '打标台-访问码登录签发会话令牌',
     '{"type":"object","properties":{"accessCode":{"type":"string","description":"8位访问码"},"planNo":{"type":"string","description":"计划号，来自共享链接"}},"required":["accessCode","planNo"]}',
     '{"type":"object","properties":{"stationToken":{"type":"string","description":"会话令牌，后续请求都要带上"},"planId":{"type":"integer","format":"int64","description":"计划ID"},"planNo":{"type":"string","description":"计划号"},"planName":{"type":"string","description":"计划名称"},"tagger":{"type":"string","description":"打标人员姓名"},"vehicleScope":{"type":"array","items":{"type":"string"},"description":"可选车辆白名单"},"dateFrom":{"type":"string","format":"date","description":"可打标日期范围起"},"dateTo":{"type":"string","format":"date","description":"可打标日期范围止"}}}',
     '1', NOW(), '1', NOW(), 0),
    (nextval('system_open_api_seq'), 'api' || to_char(now(), 'YYYYMMDDHH24MISSMS') || substr(md5(random()::text), 1, 8), '选车打开作业', '/rpc-api/collection/tagging-station/open-task', 'POST', 'FEIGN', 'adc-data-collection', '', 5000, 2, 2, 2, '打标台-选车打开作业',
     '{"type":"object","properties":{"stationToken":{"type":"string","description":"会话令牌"},"vehicleNo":{"type":"string","description":"选定的车编号，必须在计划白名单内"}},"required":["stationToken","vehicleNo"]}',
     '{"type":"object","properties":{"taskId":{"type":"integer","format":"int64","description":"作业ID"},"taskName":{"type":"string","description":"作业名称"},"vehicleNo":{"type":"string","description":"车编号"},"bizDate":{"type":"string","format":"date","description":"业务日期"},"tagger":{"type":"string","description":"打标人员"},"recordCount":{"type":"integer","description":"未作废记录数"},"runningItems":{"type":"array","description":"仍在进行中的打点，断线重连时用于恢复按钮状态","items":{"type":"object","properties":{"planItemId":{"type":"integer","format":"int64","description":"计划明细按钮ID"},"startMillis":{"type":"integer","format":"int64","description":"服务端盖章的开始毫秒"}}}}}}',
     '1', NOW(), '1', NOW(), 0),
    (nextval('system_open_api_seq'), 'api' || to_char(now(), 'YYYYMMDDHH24MISSMS') || substr(md5(random()::text), 1, 8), '拉取打标面板', '/rpc-api/collection/tagging-station/panel', 'GET', 'FEIGN', 'adc-data-collection', '', 5000, 2, 2, 2, '打标台-拉取打标面板',
     '{"type":"object","properties":{"stationToken":{"type":"string","description":"会话令牌（query 参数）"}},"required":["stationToken"]}',
     '{"type":"object","properties":{"taskId":{"type":"integer","format":"int64","description":"作业ID"},"groups":{"type":"array","description":"面板分组，按目录聚合","items":{"type":"object","properties":{"categoryCode":{"type":"string","description":"目录编码"},"categoryPath":{"type":"array","description":"目录链快照，从根到叶子，前端据此还原多级目录树","items":{"type":"object","properties":{"categoryCode":{"type":"string","description":"目录编码"},"categoryName":{"type":"string","description":"目录名称"}}}},"buttons":{"type":"array","description":"组内按钮列表","items":{"type":"object","properties":{"planItemId":{"type":"integer","format":"int64","description":"计划明细按钮ID"},"tagCode":{"type":"string","description":"标签定义编码"},"tagName":{"type":"string","description":"标签定义名称"},"valueType":{"type":"string","description":"标签值类型：ENUM/BOOL"},"tagValue":{"type":"string","description":"标签值"},"sortOrder":{"type":"integer","description":"排序号"}}}}}}}}}',
     '1', NOW(), '1', NOW(), 0),
    (nextval('system_open_api_seq'), 'api' || to_char(now(), 'YYYYMMDDHH24MISSMS') || substr(md5(random()::text), 1, 8), '获取服务端时钟', '/rpc-api/collection/tagging-station/clock', 'GET', 'FEIGN', 'adc-data-collection', '', 5000, 2, 2, 2, '打标台-获取服务端时钟',
     '{"type":"object","properties":{"stationToken":{"type":"string","description":"会话令牌（query 参数）"}},"required":["stationToken"]}',
     '{"type":"object","properties":{"serverTime":{"type":"integer","format":"int64","description":"服务端当前毫秒时间戳"}}}',
     '1', NOW(), '1', NOW(), 0),
    (nextval('system_open_api_seq'), 'api' || to_char(now(), 'YYYYMMDDHH24MISSMS') || substr(md5(random()::text), 1, 8), '开始打点', '/rpc-api/collection/tagging-station/start', 'POST', 'FEIGN', 'adc-data-collection', '', 5000, 2, 2, 2, '打标台-开始打点',
     '{"type":"object","properties":{"stationToken":{"type":"string","description":"会话令牌"},"planItemId":{"type":"integer","format":"int64","description":"计划明细按钮ID"},"clientStartMillis":{"type":"integer","format":"int64","description":"客户端本地开始毫秒，仅记入 client_ext 用于偏差监控"}},"required":["stationToken","planItemId"]}',
     '{"type":"object","properties":{"planItemId":{"type":"integer","format":"int64","description":"计划明细按钮ID"},"startMillis":{"type":"integer","format":"int64","description":"服务端盖章的开始毫秒，停止打点时作为记录 start_time"}}}',
     '1', NOW(), '1', NOW(), 0),
    (nextval('system_open_api_seq'), 'api' || to_char(now(), 'YYYYMMDDHH24MISSMS') || substr(md5(random()::text), 1, 8), '停止打点并结算', '/rpc-api/collection/tagging-station/stop', 'POST', 'FEIGN', 'adc-data-collection', '', 5000, 2, 2, 2, '打标台-停止打点并结算记录',
     '{"type":"object","properties":{"stationToken":{"type":"string","description":"会话令牌"},"planItemId":{"type":"integer","format":"int64","description":"计划明细按钮ID"},"clientRequestId":{"type":"string","description":"客户端请求ID，离线重放幂等键"},"clientEndMillis":{"type":"integer","format":"int64","description":"客户端本地结束毫秒，仅记入 client_ext"},"clockOffsetMillis":{"type":"integer","format":"int64","description":"客户端与服务端时钟偏移毫秒，仅记入 client_ext"}},"required":["stationToken","planItemId"]}',
     '{"type":"object","properties":{"recordId":{"type":"integer","format":"int64","description":"记录ID；幂等命中重放时为空"},"planItemId":{"type":"integer","format":"int64","description":"计划明细按钮ID"},"tagCode":{"type":"string","description":"标签定义编码"},"tagName":{"type":"string","description":"标签定义名称"},"tagValue":{"type":"string","description":"标签值"},"startTime":{"type":"integer","format":"int64","description":"生效开始毫秒"},"endTime":{"type":"integer","format":"int64","description":"生效结束毫秒"},"durationMs":{"type":"integer","format":"int64","description":"时长毫秒数"},"recordStatus":{"type":"integer","description":"记录状态：1待筛选，2已筛选，3已作废"},"inputMode":{"type":"integer","description":"录入方式：1实时打点，2手工补录"},"duplicate":{"type":"boolean","description":"是否为幂等命中的重放请求，true 表示未新建记录"}}}',
     '1', NOW(), '1', NOW(), 0),
    (nextval('system_open_api_seq'), 'api' || to_char(now(), 'YYYYMMDDHH24MISSMS') || substr(md5(random()::text), 1, 8), '手工补录记录', '/rpc-api/collection/tagging-station/manual-record', 'POST', 'FEIGN', 'adc-data-collection', '', 5000, 2, 2, 2, '打标台-手工补录记录',
     '{"type":"object","properties":{"stationToken":{"type":"string","description":"会话令牌"},"planItemId":{"type":"integer","format":"int64","description":"计划明细按钮ID"},"startTime":{"type":"integer","format":"int64","description":"生效开始毫秒"},"endTime":{"type":"integer","format":"int64","description":"生效结束毫秒，左闭右开"},"clientRequestId":{"type":"string","description":"客户端请求ID，离线重放幂等键"}},"required":["stationToken","planItemId","startTime","endTime"]}',
     '{"type":"object","properties":{"recordId":{"type":"integer","format":"int64","description":"记录ID；幂等命中重放时为空"},"planItemId":{"type":"integer","format":"int64","description":"计划明细按钮ID"},"tagCode":{"type":"string","description":"标签定义编码"},"tagName":{"type":"string","description":"标签定义名称"},"tagValue":{"type":"string","description":"标签值"},"startTime":{"type":"integer","format":"int64","description":"生效开始毫秒"},"endTime":{"type":"integer","format":"int64","description":"生效结束毫秒"},"durationMs":{"type":"integer","format":"int64","description":"时长毫秒数"},"recordStatus":{"type":"integer","description":"记录状态：1待筛选，2已筛选，3已作废"},"inputMode":{"type":"integer","description":"录入方式：1实时打点，2手工补录"},"duplicate":{"type":"boolean","description":"是否为幂等命中的重放请求，true 表示未新建记录"}}}',
     '1', NOW(), '1', NOW(), 0),
    (nextval('system_open_api_seq'), 'api' || to_char(now(), 'YYYYMMDDHH24MISSMS') || substr(md5(random()::text), 1, 8), '当前作业记录列表', '/rpc-api/collection/tagging-station/record-list', 'GET', 'FEIGN', 'adc-data-collection', '', 5000, 2, 2, 2, '打标台-当前作业记录列表',
     '{"type":"object","properties":{"stationToken":{"type":"string","description":"会话令牌（query 参数）"}},"required":["stationToken"]}',
     '{"type":"array","description":"当前作业的记录列表","items":{"type":"object","properties":{"recordId":{"type":"integer","format":"int64","description":"记录ID；幂等命中重放时为空"},"planItemId":{"type":"integer","format":"int64","description":"计划明细按钮ID"},"tagCode":{"type":"string","description":"标签定义编码"},"tagName":{"type":"string","description":"标签定义名称"},"tagValue":{"type":"string","description":"标签值"},"startTime":{"type":"integer","format":"int64","description":"生效开始毫秒"},"endTime":{"type":"integer","format":"int64","description":"生效结束毫秒"},"durationMs":{"type":"integer","format":"int64","description":"时长毫秒数"},"recordStatus":{"type":"integer","description":"记录状态：1待筛选，2已筛选，3已作废"},"inputMode":{"type":"integer","description":"录入方式：1实时打点，2手工补录"},"duplicate":{"type":"boolean","description":"是否为幂等命中的重放请求"}}}}',
     '1', NOW(), '1', NOW(), 0),
    (nextval('system_open_api_seq'), 'api' || to_char(now(), 'YYYYMMDDHH24MISSMS') || substr(md5(random()::text), 1, 8), '提交作业', '/rpc-api/collection/tagging-station/submit', 'POST', 'FEIGN', 'adc-data-collection', '', 5000, 2, 2, 2, '打标台-提交作业',
     '{"type":"object","properties":{"stationToken":{"type":"string","description":"会话令牌"},"remark":{"type":"string","maxLength":512,"description":"备注"}},"required":["stationToken"]}',
     '{"type":"object","properties":{"taskId":{"type":"integer","format":"int64","description":"作业ID"},"discardedCount":{"type":"integer","description":"提交时仍未结束、被废弃的打点数"},"discardedPlanItemIds":{"type":"array","items":{"type":"integer","format":"int64"},"description":"被废弃打点对应的计划明细ID列表，供前端提醒哪些按钮忘关"},"recordCount":{"type":"integer","description":"作业最终未作废记录数"},"taskStatus":{"type":"integer","description":"作业状态：2已提交"}}}',
     '1', NOW(), '1', NOW(), 0),
    (nextval('system_open_api_seq'), 'api' || to_char(now(), 'YYYYMMDDHH24MISSMS') || substr(md5(random()::text), 1, 8), '登出', '/rpc-api/collection/tagging-station/logout', 'POST', 'FEIGN', 'adc-data-collection', '', 5000, 2, 2, 2, '打标台-登出',
     '{"type":"object","properties":{"stationToken":{"type":"string","description":"会话令牌（契约用 @RequestParam，挂在 query 串上）"}},"required":["stationToken"]}',
     '{"type":"boolean","description":"是否登出成功"}',
     '1', NOW(), '1', NOW(), 0);

-- ========== 2. 服务组（1 条）==========
INSERT INTO system_open_service_group
    (id, name, description, enabled_status, creator, create_time, updater, update_time, deleted)
VALUES
    (nextval('system_open_service_group_seq'), '数采打标台', '数采打标台接口组', 1, '1', NOW(), '1', NOW(), 0);

-- ========== 3. API ↔ 服务组 关联（10 条）==========
-- 不写死 id：按 path 前缀捞出刚插入的 10 个 API，按服务组名捞出组 id，CROSS JOIN 全量挂接。
INSERT INTO system_open_api_service_group
    (id, api_id, group_id, creator, create_time, updater, update_time, deleted)
SELECT nextval('system_open_api_service_group_seq'), a.id, g.id, '1', NOW(), '1', NOW(), 0
FROM system_open_api a
CROSS JOIN system_open_service_group g
WHERE a.path LIKE '/rpc-api/collection/tagging-station/%' AND a.deleted = 0
  AND g.name = '数采打标台' AND g.deleted = 0;

-- ========== 4. 调用方应用（1 条）==========
-- app_key / app_secret 用 md5 生成 32 位小写十六进制，等价于 IdUtil.fastSimpleUUID()。
INSERT INTO system_open_app
    (id, app_code, app_name, app_key, app_secret, enabled_status, description, creator, create_time, updater, update_time, deleted)
VALUES
    (nextval('system_open_app_seq'),
     'app' || to_char(now(), 'YYYYMMDDHH24MISSMS') || substr(md5(random()::text), 1, 8),
     '数采打标网页',
     md5(random()::text || clock_timestamp()::text || 'key'),
     md5(random()::text || clock_timestamp()::text || 'secret'),
     1, '数采打标网页', '1', NOW(), '1', NOW(), 0);

-- ========== 5. 应用 ↔ 服务组 授权（1 条）==========
-- 网关只放行「被授权该服务组的应用」发起的调用，故必须把上面的应用授权到「数采打标台」组。
INSERT INTO system_open_app_service_group
    (id, app_id, group_id, expire_at, creator, create_time, updater, update_time, deleted)
SELECT nextval('system_open_app_service_group_seq'), a.id, g.id, NULL, '1', NOW(), '1', NOW(), 0
FROM system_open_app a
CROSS JOIN system_open_service_group g
WHERE a.app_name = '数采打标网页' AND a.deleted = 0
  AND g.name = '数采打标台' AND g.deleted = 0;

COMMIT;

-- ========== Verification ==========
-- 1) API：期望 10 行，全部 published_status=2 / invoke_type=FEIGN / external_visible=2 / tenant_check=2
SELECT id, api_code, method, path, service_name, published_status, tenant_check, external_visible
FROM system_open_api WHERE path LIKE '/rpc-api/collection/tagging-station/%' AND deleted = 0 ORDER BY id;

-- 2) schema 非空自检：期望 10 行都有 request_schema 与 response_schema
SELECT id, name, length(request_schema) AS req_len, length(response_schema) AS resp_len
FROM system_open_api WHERE path LIKE '/rpc-api/collection/tagging-station/%' AND deleted = 0 ORDER BY id;

-- 3) 服务组：期望 1 行，enabled_status=1
SELECT id, name, enabled_status FROM system_open_service_group WHERE name = '数采打标台' AND deleted = 0;

-- 4) API↔组关联：期望 link_count=10
SELECT COUNT(*) AS link_count
FROM system_open_api_service_group asg
JOIN system_open_service_group g ON g.id = asg.group_id
WHERE g.name = '数采打标台' AND asg.deleted = 0;

-- 5) ⚠️ 读出本应用的 app_key / app_secret，交给打标台前端配置（脚本不落盘密钥）
SELECT a.id, a.app_code, a.app_name, a.app_key, a.app_secret, a.enabled_status
FROM system_open_app a WHERE a.app_name = '数采打标网页' AND a.deleted = 0;

-- 6) 授权自检：列出有权调用「数采打标台」组的启用应用，期望至少 1 行
SELECT a.id, a.app_code, a.enabled_status
FROM system_open_app a
JOIN system_open_app_service_group asg ON asg.app_id = a.id AND asg.deleted = 0
JOIN system_open_service_group g ON g.id = asg.group_id AND g.name = '数采打标台' AND g.deleted = 0
WHERE a.deleted = 0 AND a.enabled_status = 1;
