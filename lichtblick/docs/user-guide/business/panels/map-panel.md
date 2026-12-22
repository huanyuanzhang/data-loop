---
title: 地图面板
description: 在地图上显示 GPS 和 GeoJSON 数据。
---

# 地图面板

地图面板用于在世界地图上显示 GPS 和 GeoJSON 数据。

![地图面板](./images/map-panel.png)

## 支持的 Message

要使用地图面板，数据必须包含以下支持的 Schema 之一。

#### `LocationFix`

用于显示 GPS 坐标；如果 Message 包含信号精度信息，也会一并显示。若 Message 包含 metadata 字段（键值对数组），将鼠标悬停在点位上时，可以在提示框中查看这些信息。

| 框架   | Schema                                                                                                           |
| ------ | ---------------------------------------------------------------------------------------------------------------- |
| ROS 1  | [sensor_msgs/NavSatFix](https://docs.ros.org/en/api/sensor_msgs/html/msg/NavSatFix.html)                         |
| ROS 2  | [sensor_msgs/msg/NavSatFix](https://github.com/ros2/common_interfaces/blob/master/sensor_msgs/msg/NavSatFix.msg) |
| Custom | [foxglove.LocationFix](../message-schemas/location-fix)                                                          |

#### `GeoJSON`

用于显示任意形状或点。

| 框架   | Schema                                         |
| ------ | ---------------------------------------------- |
| Custom | [foxglove.GeoJSON](../message-schemas/geojson) |

将鼠标悬停在要素上时，`properties` 中的以下字段会显示在提示框中：

- **`name`**：显示为“Name”行。
- **`metadata`**：额外的键值信息，支持以下格式：
  - 字符串：显示为一行“Metadata”。
  - `{ "key": "Zone", "value": "north" }` 对象数组：每个对象显示为单独的带标签行。
  - 普通对象（例如 `{ "Zone": "north", "Priority": "high" }`）：每个属性显示为单独的带标签行。

要设置地图要素的视觉样式，在要素的 `properties` 中添加 `style` 字段：

```json
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "properties": {
        "name": "Name of map entity",
        "metadata": [
          { "key": "Zone", "value": "north-sector" },
          { "key": "Status", "value": "active" }
        ],
        "style": {
          "color": "#ff0000",
          "dashArray": "4 4",
          "lineCap": "butt",
          "opacity": "1",
          "weight": 4
        }
      },
      "geometry": "..."
    }
  ]
}
```

其他可用样式属性见 [Leaflet 文档](https://leafletjs.com/reference.html#path)。

## 设置

### 常规

| 字段                    | 说明                                                                                                                                                                                                     |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Base layer**          | 设置地图背景图层：**Street**（© OpenStreetMap contributors）、**Satellite**（© Esri）、**Shaded relief**（GEBCO 灰度测深图）或 **Custom**（使用自定义 URL 获取瓦片，仅 Team 和 Enterprise 计划支持）。 |
| **Custom map tile URL** | 选择 **Custom** 时显示。填写符合 Tile Map Service 规范的瓦片 URL，例如 `https://my.custom.url/{x}/{y}/{z}.png`。                                                                                         |
| **Max tile level**      | 选择 **Custom** 时显示，表示自定义瓦片源支持的最大缩放级别。详细说明见 Leaflet 文档。                                                                                                                    |
| **Follow topic**        | 设置地图视口要跟随的 Topic。                                                                                                                                                                             |
| **Location fix**        | 设置要跟随的具体定位。当 Follow topic 包含多个定位时才显示，例如 [`foxglove.LocationFixes`](../message-schemas/location-fix)。                                                                           |

### 图层

可以在底图上添加额外图层，用于显示海图、地形图或自定义瓦片数据。

| 字段                    | 说明                                                                                                                                                                                   |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Type**                | 图层样式：**Street**、**Satellite**、**Shaded relief**、**Sea marks**（OpenSeaMap 航标）、**Isobaths**（OpenSeaMap 等深线）或 **Custom**。                                             |
| **Custom map tile URL** | 选择 **Custom** 时显示。填写符合 Tile Map Service 规范的瓦片 URL。大多数 [OpenStreetMap-based services](https://wiki.openstreetmap.org/wiki/List_of_OSM-based_services) 也兼容该格式。 |
| **Opacity**             | 设置图层透明度，`0` 完全透明，`1` 完全不透明。                                                                                                                                         |

使用图层操作控件可以：

- 开启或关闭单个图层；
- 上移或下移图层，调整图层叠加顺序；
- 移除图层。

### Topics

Topics 区域用于管理每个 Topic 的显示状态和配置。

| 字段           | 说明                                                                                                                                                                                                 |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Coloring**   | 设置 GPS 或 GeoJSON 要素的着色方式：**Automatic** 自动分配颜色，**Custom** 使用自定义颜色。                                                                                                          |
| **Marker**     | GPS 点位的形状：**Pin** 固定蓝色图钉、**Dot** 圆点、**Diamond** 菱形、**Square** 方形、**Plus** 加号、**Cross** 叉号。                                                                               |
| **Point size** | 设置该 Topic 的点位直径，单位为像素。                                                                                                                                                                |
| **Time range** | 设置显示哪些 Message：**Latest** 仅显示最新消息；**All previous** 显示从开始到当前播放位置的所有消息；**Last N seconds** 显示当前播放时间附近时间窗口内的消息；**All** 显示该 Topic 的全部可用消息。 |
| **Seconds**    | 选择 **Last N seconds** 时显示，设置相对于当前播放时间的时间窗口，默认值为 `30` 秒。                                                                                                                 |

### 使用自定义地图

要加载自定义地图图层，需要提供符合 [Tile Map Service 规范](https://wiki.osgeo.org/wiki/Tile_Map_Service_Specification)并使用 Web Mercator 投影的栅格瓦片 URL。URL 模板的构造方式见 [Leaflet TileLayer 文档](https://leafletjs.com/reference.html#tilelayer)。大多数 OpenStreetMap-based services 都可以使用，也可以参考 [Switch2OSM](https://switch2osm.org/serving-tiles/) 自行搭建瓦片服务。

### 控制与快捷键

- 将鼠标悬停在 Playback 工具条上，可高亮该时刻对应的地图点位；
- 将鼠标悬停在地图点位上，可在 Playback 工具条中高亮其时间位置；
- 点击地图点位，可将 Playback 跳转到该点位的时间戳；
- 在地图上滚动可缩放，拖动可平移；缩放和平移状态会保存到 Layout。
