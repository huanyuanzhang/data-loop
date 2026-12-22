# 百度地图面板：产品思考

> 技术实现见 [README.md](./README.md)

---

## 解决了什么问题

Lichtblick 原生 Map 面板使用 OpenStreetMap 作为底图（`https://{s}.tile.openstreetmap.org`），在国内网络环境下**完全不可访问**，导致地图面板对所有国内用户形同虚设——面板打开后一直显示"Waiting for first GPS point..."，即使有定位数据也无法渲染。

同时，原来也没有任何 converter 把定位消息转成 Map 面板能识别的 `foxglove.LocationFix` 格式，定位数据只能通过 Plot 面板查看数字，无法直观看到车辆轨迹。

BMapPanel 同时解决了这两个问题：
1. **底图可用**：使用 `proxy.deepway.com` 代理的百度地图 GL，国内网络正常访问
2. **数据可见**：新增 3 个 converter 覆盖主要定位消息类型

---

## 为什么选百度地图

| 方案 | 可用性 | 接入复杂度 |
|---|---|---|
| OpenStreetMap（原有）| 国内不可用 | 已有 |
| 高德地图 | 可用 | 需 AK，官方 JS API |
| 百度地图 | 可用 | 内网代理已有，fe-iov-op 已验证 |
| 腾讯地图 | 可用 | 需 AK |
| 离线瓦片 | 无网络依赖 | 高，需本地服务 |

选百度地图的核心原因：**`proxy.deepway.com` 代理已在 fe-iov-op 项目中稳定使用**，无需单独申请 AK、配置域名白名单，接入成本最低。

---

## 局限与后续方向

### topic 已确认

经真实 ebag 数据验证，定位数据源为 `localization_msgs.msg.LocalizeOutput`，字段路径：`global_localize_result.global_level.latitude/longitude`。其他两个 converter（`GlobalLocalizeResult`、`SensorGps`）已移除。

> 注意：topic 名字里可能带有 `GlobalLocalizeResult` 字样，但 schema 仍是 `LocalizeOutput`。

### 坐标系已确认

数据源为 **GCJ-02**，converter 层做一步 GCJ-02 → BD-09 转换，偏移约 500m 以内，满足轨迹可视化需求。

### 轨迹性能（大数据量）

当前全量历史点存内存，数据量大时（>10 万点）会有性能问题。  
后续可考虑：
- 按视口裁剪（只渲染可见范围内的点）
- 抽稀算法（Douglas-Peucker，fe-iov-op 中已有实现）
- 分段 Polyline（避免单条线段过长）

### SDK 加载稳定性

当前 `document.write` 拦截依赖百度地图 api 响应格式不变。  
如果百度更改了 api 返回格式，拦截逻辑需要同步更新。  
建议监控：如果 `captured[]` 为空则给出明确错误提示，方便排查。

### AK 管理

当前通过内网代理绕开了 AK 鉴权，无需在前端暴露 AK。  
如果代理下线，需要申请正式 AK 并在 `_BMapSecurityConfig` 中配置。

