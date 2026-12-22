# Dataset 菜单路由配置

菜单由后端动态下发。测试环境在「系统管理 → 菜单管理」中按下表配置；不要在
`src/router/modules/remaining.ts` 中重复添加静态菜单。

| 层级 | 菜单名称 | 类型 | 上级菜单 | 路由地址 | 组件地址 | 组件名字 | 显示状态 | 总是显示 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 一级 | 数据看板 | 目录 | 主类目 | `/data-dashboard` | 留空 | 留空 | 显示 | 总是 |
| 二级 | Clip | 菜单 | 数据看板 | `clip-assets-analysis` | `data/mining/dashboard/index` | `ClipAssetAnalysis` | 显示 | 总是 |
| 二级 | 切片 | 菜单 | 数据看板 | `slice-analysis-dashboard` | `micro/MicroAppHost?appKey=slice-analysis-dashboard` | `SliceAnalysisDashboard` | 显示 | 总是 |
| 二级 | Tag | 菜单 | 数据看板 | `tag-analysis` | `data/mining/dashboard/tag` | `TagAnalysis` | 显示 | 总是 |
| 一级 | 数据挖掘 | 目录 | 主类目 | `/data-mining` | 留空 | 留空 | 显示 | 总是 |
| 二级 | 数据搜索 | 菜单 | 数据挖掘 | `search` | `data/mining/search/index` | `DataMiningSearch` | 显示 | 总是 |
| 二级 | 挖掘任务 | 菜单 | 数据挖掘 | `task` | `data/mining/task/index` | `DataMiningTask` | 显示 | 总是 |
| 一级 | 数据集管理 | 菜单 | 主类目 | `/dataset` | `data/dataset/index` | `DataDatasetManagement` | 显示 | 总是 |

其余推荐值：菜单状态为「开启」，缓存状态先设为「不缓存」，权限标识先留空。“数据看板”
排序设为 `0`，“数据挖掘”排序设为 `1`，确保看板位于数据挖掘之前；其它排序按测试环境
现有一级菜单位置填写。图标可按原型分别使用看板/搜索/任务/数据库类图标。

## 调整现有“数据检索”菜单

不要新建第二个搜索菜单。编辑原“数据检索”记录：

1. 菜单名称改为“数据搜索”。
2. 上级菜单改为“数据挖掘”。
3. 路由地址改为相对路径 `search`。
4. 组件地址改为 `data/mining/search/index`。
5. 组件名字改为 `DataMiningSearch`。

保存后给需要测试的角色勾选“数据挖掘”目录、两个子菜单和“数据集管理”。退出并重新登录，
让前端重新获取角色路由缓存。最终 URL 分别为：

- `/data-mining/search`
- `/data-mining/task`
- `/dataset`
- `/data-dashboard/clip-assets-analysis`
- `/data-dashboard/slice-analysis-dashboard`
- `/data-dashboard/tag-analysis`

当前阶段仅“数据搜索”复用已有页面；“挖掘任务”和“数据集管理”只是空路由入口，未包含
参考 HTML 中的业务交互。
