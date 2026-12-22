# LocationFix Converter 实现

> 技术实现总览见 [README.md](./README.md)

---

## 背景

Map 面板（包括 BMapPanel）只识别 `foxglove.LocationFix` 格式的消息。  
数据源里的定位消息 schema 为 `localization_msgs.msg.LocalizeOutput`，需要 converter 转换。

所有 converter 位于：  
`packages/suite-base/src/messageConverters/laneAndPathConverters.ts`

并在 `packages/suite-base/src/messageConverters/builtinConverters.ts` 的"定位经纬度 → Map 面板"分组下注册。

---

## Converter

### `localizeOutputLocationConverter`

| 项 | 值 |
|---|---|
| fromSchemaName | `localization_msgs.msg.LocalizeOutput` |
| toSchemaName | `foxglove.LocationFix` |
| 说明 | 综合定位输出，包含全局+局部两套结果 |

**字段路径**：
```
msg.global_localize_result.global_level.latitude   → latitude（经 GCJ-02 → BD-09 转换后输出）
msg.global_localize_result.global_level.longitude  → longitude（经 GCJ-02 → BD-09 转换后输出）
msg.global_localize_result.global_level.altitude   → altitude
```

> **注意**：topic 名字里可能带有 `GlobalLocalizeResult` 字样，但 schema 仍是 `localization_msgs.msg.LocalizeOutput`，不要混淆。

---

## 坐标系转换

- 数据源经纬度格式：**GCJ-02**（火星坐标）
- 百度地图坐标格式：**BD-09**
- 转换路径：**GCJ-02 → BD-09**（一步，约 500m 精度）
- 实现：`laneAndPathConverters.ts` 中的 `gcj02ToBd09()` 函数

```typescript
const X_PI = (Math.PI * 3000.0) / 180.0;

function gcj02ToBd09(lng, lat) {
  const z = sqrt(lng*lng + lat*lat) + 0.00002 * sin(lat * X_PI);
  const theta = atan2(lat, lng) + 0.000003 * cos(lng * X_PI);
  return { lng: z * cos(theta) + 0.0065, lat: z * sin(theta) + 0.006 };
}
```

---

## foxglove.LocationFix 输出结构

```typescript
{
  timestamp: event.receiveTime,
  frame_id: "map",
  latitude: number,   // BD-09
  longitude: number,  // BD-09
  altitude: number,
  position_covariance: [0,0,0, 0,0,0, 0,0,0],  // 未知精度，填零
  position_covariance_type: 0,                   // COVARIANCE_TYPE_UNKNOWN
}
```

---

## isSupportedSchema 白名单

`config.ts` 中维护支持的 schema 列表，BMapPanel 用它过滤可用 topic：

```typescript
const SUPPORTED_SCHEMAS = new Set([
  "foxglove.LocationFix",
  "foxglove::LocationFix",
  "foxglove_msgs/LocationFix",
  "foxglove_msgs/msg/LocationFix",
  "sensor_msgs/NavSatFix",
  "sensor_msgs/msg/NavSatFix",
  "ros.sensor_msgs.NavSatFix",
]);
```

topic 的 `convertibleTo` 数组也会被检查，因此即使 topic 原始 schema 不在列表里，只要有 converter 能转换到列表内的 schema，也会出现在面板的 topic 选择中。
