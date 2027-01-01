## user_confirmed
- 跨计划合并标签去重时，按 sortOrder ASC、planId ASC、id ASC 排序后取第一条保留
- 当查询不到任何命中计划时，接口返回 HTTP 200 空面板数据，不抛业务异常或 404
- bizDate 参数必须显式传入，不允许不传或使用默认值
- 目录分组的排序规则为按明细首次出现顺序（LinkedHashMap 自然顺序）
- dc_tag_plan 和 dc_tag_plan_item 两张表在多租户拦截器中全局忽略，通过 application.yaml 的 ignore-tables 配置实现
- 后台按车反查面板接口独立新建 TagPanelController，不混入现有 TagPlanController
- 查询命中计划时只过滤 planStatus=2（进行中）的计划，不包含已关闭计划
- 新增的两个 Repository 方法按 DO 归属分别放入 TagPlanRepository 和 TagPlanItemRepository
- TagPanel 接口入参从 URL Params 改为 POST Body JSON 传递，bizDate 格式保持 yyyyMMdd，便于后续扩展字段

## user_rejected
- 不采用跨 plan 直接以 tagCode+tagValue 作为全局唯一键的方案
- 不采用无命中时抛业务异常或返回 HTTP 404 的方案
- 不采用 bizDate 不传默认取当日日期的方案
- 不采用按 categoryCode 字典序或组内按钮最小 sortOrder 排序目录分组的方案
- 不采用在 Mapper 方法上加 @InterceptorIgnore 注解的方式处理多租户忽略
- 不将新接口挂到现有 TagPlanController 上
- 不过滤 planStatus 查询所有状态的计划
- 不将两个 Repository 方法都放入 TagPlanRepository