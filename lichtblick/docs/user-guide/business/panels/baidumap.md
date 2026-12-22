---
title: 百度地图面板
feature_id: baidumap-panel
order: 1
source_paths:
  - packages/suite-base/src/panels/BMap/
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
ai:
  capabilities:
    - panel.create
    - topic.schema
---

# 百度地图面板

![地图面板示例](../../images/map-panel.png)

## 功能是什么

用百度地图（BMap GL，WebGL 版）替代 OpenStreetMap 的地图面板，在国内网络环境可用。订阅定位消息后渲染车辆定位轨迹，用于回看车辆走过的位置。

## 入口与按钮位置

1. AppBar「添加面板」→ 搜索 **百度地图**。
2. 添加后在面板设置（齿轮图标）→ **Topics** 中勾选定位 topic（默认布局通常已配置 `/localization/output`）。
3. 鼠标拖拽平移、滚轮缩放地图。

## 展示逻辑与"为什么看不到"排查

地图或轨迹不显示时，按顺序排查：

1. **底图空白 / SDK 加载失败**：面板需从 `proxy.deepway.com` 代理加载百度地图 SDK；内网不可达或离线时底图出不来（数据不会丢，恢复网络后重开面板）。
2. **有地图无轨迹**：
   - 未连接数据源，或回放位置早于第一条定位消息；
   - 设置里没有勾选任何 eligible topic——面板只接受能转换为 `foxglove.LocationFix` 的 topic；
   - 定位消息经纬度为 0 / 非法值（车端未定位），轨迹点会被跳过。
3. **从板模式下无轨迹**：从板录制若没有定位 topic，切到「从」后地图自然没有新轨迹，属预期行为。
4. **轨迹不在中国境内**：数据源坐标系异常时会落到海面/境外，检查定位消息坐标系。

## 技术备注

- 消息链路：定位消息（如 `LocalizeOutput`）→ `localizeOutputLocationConverter` 转成 `foxglove.LocationFix`，坐标系 GCJ-02 → BD-09。
- SDK 通过 `document.write` 拦截两步加载，无需服务端配合；dev 模式 webpack `publicPath` 固定为 `"/"`（勿改，否则 chunk 加载失败）。
- 功能文档：`docs/features/baidumap-panel/`
