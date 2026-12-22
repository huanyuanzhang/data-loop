---
status: done
owner: dw
source_paths:
  - packages/suite-base/src/panels/BMap/
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
  - packages/suite-base/src/messageConverters/builtinConverters.ts
  - packages/suite-web/src/webpackConfigs.ts
last_updated: 2026-06-02
---

# 百度地图面板（BMapPanel）

> 用户帮助文档：[baidumap-panel 使用说明](../../user-guide/panels/baidumap.md)

替代 OpenStreetMap 的国内可用地图面板，使用百度地图 GL（WebGL 版）渲染车辆定位轨迹。

> 产品思考见 [design.md](./design.md)

## 架构全貌

```
LocationFix 消息流
  ↓
messageConverters（1 个 converter → foxglove.LocationFix）
  ↓
BMapPanel 订阅 eligible topics
  ↓
ensureBMapSDK()  ←  document.write 拦截两步加载
  ↓
BMapGL.Map + Polyline 轨迹渲染
```

## 设计决策表

| 决策点 | 选择 | 原因 |
|---|---|---|
| SDK 加载方式 | document.write 拦截两步加载 | 百度地图 api 返回 `document.write`，SPA 页面 complete 后无效；fetch 受 CORS 限制；拦截方案无需服务端配合 |
| publicPath | dev 模式强制 `"/"` | 百度地图 api script 动态插入 getscript 标签，webpack `"auto"` 模式会从该 script URL 推断出错误的 publicPath，导致所有 chunk 加载失败 |
| 消息 schema | `foxglove.LocationFix` | Map 面板生态标准，converter 统一输出该格式 |
| 坐标系 | GCJ-02 → BD-09 | 数据源为 GCJ-02，百度地图使用 BD-09，converter 层做一步转换 |
| SDK 代理 | `proxy.deepway.com/_BMapService/` | 内网可达，与 fe-iov-op 保持一致 |

## 文件清单

| 文件 | 作用 |
|---|---|
| `packages/suite-base/src/panels/BMap/BMapPanel.tsx` | 核心面板组件：SDK 加载、地图初始化、轨迹渲染 |
| `packages/suite-base/src/panels/BMap/initPanel.tsx` | panel 挂载入口 |
| `packages/suite-base/src/panels/BMap/index.tsx` | Panel 包装，`panelType = "BMap"` |
| `packages/suite-base/src/panels/BMap/config.ts` | 面板配置类型、settings tree、支持的 schema 列表 |
| `packages/suite-base/src/panels/BMap/types.ts` | `LocationFixMsg`、`BMapConfig`、BMapGL 接口类型 |
| `packages/suite-base/src/panels/index.ts` | 注册"百度地图"面板 |
| `packages/suite-base/src/messageConverters/laneAndPathConverters.ts` | `localizeOutputLocationConverter`：LocalizeOutput → LocationFix，含 GCJ-02 → BD-09 转换 |
| `packages/suite-web/src/webpackConfigs.ts` | `publicPath` dev 模式固定为 `"/"` |

## 子文档路由

| 文档 | 内容 |
|---|---|
| [impl-sdk-loading.md](./impl-sdk-loading.md) | 百度地图 SDK 加载机制与 document.write 拦截方案 |
| [impl-location-converters.md](./impl-location-converters.md) | LocationFix converter 实现：字段映射与坐标系转换 |
| [design.md](./design.md) | 产品思考：为什么替换、局限与后续方向 |
