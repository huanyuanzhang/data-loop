# 实现细节

## 路由

`src/router/modules/remaining.ts` 注册 `/open-platform-admin` 页面组，四个子页面使用 `MicroLayout` 承载。旧的 `/open/open-platform-admin/*` 地址保留为重定向，只用于兼容历史入口，不再加载 `MicroAppHost`。

## 请求

`src/api/open/` 按 Controller 拆分请求模块。`src/config/axios/service.ts` 统一注入 `Authorization: Bearer <token>`，页面不自行读取或拼接 Token。

## 页面数据流

- 应用和服务组使用 `ContentWrap`、查询表单、`el-table` 和 `Pagination`；编辑时重新请求详情。
- API 表单根据 HTTP/FEIGN 切换后端寻址字段，入参和出参只校验合法 JSON，不限制根节点类型；提交前紧凑化存储。
- 服务组弹窗分别请求组内 API 和 API 分页，候选项排除已加入 API。
- 授权页面先选择应用，再请求服务组/租户授权列表；授权和撤销完成后重新加载列表。
- 时间展示兼容 ISO 字符串、秒/毫秒时间戳和空值。
