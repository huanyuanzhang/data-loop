---
title: 3D 可视化总览
order: 0
---

# 3D 可视化总览

![3D 面板设置、Topic 显隐、坐标系和图例标注](../../images/3d-controls-overview.png)

3D 面板（ThreeDeeRender）是 Dviz 的主视图：点云、目标框、车道线、轨迹、红绿灯、抬杆、OCC、相机图像叠加等都在同一场景内渲染。

## 先看懂设置和场景

点击 3D 面板右上角的 **Settings（齿轮）** 打开设置。设置面板中的 **Topics** 列表对应当前 3D 面板的图层：点击 topic 左侧的眼睛/复选框即可控制该 topic 显示或隐藏，不会删除原始数据。点击某个 topic 右侧的 **更多操作**，可以进入该 topic 或图层自身的显示配置。

**显示坐标系** 用来选择场景参考帧。选择 `vehicle` 是以车体坐标系观察，选择传感器坐标系则以该传感器帧重新组织 3D 视角；切换坐标系不会更换消息 topic。**跟随模式** 决定相机是否跟随选定的姿态/坐标变换。
![3d视角切换](../../images/3d-viewer-change.png)

每个 topic 的样式由它对应的 message converter/renderable 提供；跨多个 topic 关联或发布合成图层的 `SceneExtension` 则由扩展自己的设置提供。进入对应的设置后，可按该图层支持的选项调整颜色、线宽、透明度、标签和显示开关。不同 topic 不一定提供完全相同的配置项。

点击 3D 画布工具栏的 **显示图例** 可以核对当前场景中的图层、来源 topic、颜色和语义。图例中的条目也可用于控制对应图层的显示；因此排查“画面里看不到某层”时，要同时检查 Topics 显隐、图例显隐和数据是否存在。

各能力的入口都在 **3D 面板设置（齿轮图标）→ Topics / Layers / 场景设置** 分组中；分区文档：

| 首次开发时间（Git） | 主题                  | 文档                                                                                                  |
| ------------------- | --------------------- | ----------------------------------------------------------------------------------------------------- |
| 2026-05-19          | PNC 规划              | [PNC 规划（/pnc/planning）](./pnc/pnc-planning-topic)                                                 |
| 2026-05-20          | Radar                 | [普通 Radar 点云](./data-interface/sensor/radar-topic)                                                |
| 2026-05-20          | LiDAR                 | [LiDAR 点云](./data-interface/sensor/lidar-topic)                                                     |
| 2026-08-27          | 前向 4D 雷达          | [前向 4D 雷达（/data_interface/sensor/front_4d_radar）](./data-interface/sensor/front-4d-radar)       |
| 2026-05-25          | EM 车道线             | [EM 车道线（/perception/em/lanes）](./perception/em/em-lanes)                                         |
| 2026-05-25          | EM 障碍物             | [EM 障碍物（/perception/em/obstacles）](./perception/em/em-obstacles)                                 |
| 2026-05-25          | NN / Objects          | [NN Objects 目标](./perception/nn/nn-objects/)                                                        |
| 2026-05-25          | ↳ LOD                 | [LOD 目标（/perception/nn/lod）](./perception/nn/nn-objects/lod)                                      |
| 2026-05-25          | ↳ FUOD                | [FUOD 目标（/perception/nn/fuod）](./perception/nn/nn-objects/fuod)                                   |
| 2026-05-25          | ↳ FU25D               | [FU25D 目标（/perception/nn/fu25d）](./perception/nn/nn-objects/fu25d)                                |
| 2026-05-25          | Localization Pose     | [Localization Pose 定位姿态](./common/localization-pose-topic)                                        |
| 2026-05-28          | EM 预测信息           | [EM 预测（/perception/em/prediction）](./perception/em/em-prediction)                                 |
| 2026-09-20          | 安全虚拟场景预测      | [安全虚拟场景预测（/pnc/safety/virtual_scene/prediction）](./pnc/pnc-safety-virtual-scene-prediction) |
| 2026-05-28          | PNC 安全控制          | [PNC 安全控制（/pnc/safety_control）](./pnc/pnc-safety-control-topic)                                 |
| 2026-05-28          | PNC 参考线            | [PNC 参考线（/pnc/ref_lines）](./pnc/pnc-ref-lines-topic)                                             |
| 2026-05-28          | Inner 传感器障碍物    | [Inner 传感器障碍物（/perception/em/inner/obstacles）](./perception/inner/inner-obstacles-topic)      |
| 2026-09-15          | Inner OCC 多边形      | [Inner OCC 多边形（/perception/em/inner/occ_polygons）](./perception/inner/inner-occ-polygons-topic)  |
| 2026-06-04          | 自车模型              | [自车模型（ego_model）](./ego-model)                                                                  |
| 2026-07-02          | EM 领航车预测         | [EM 领航车预测](./perception/em/em-prediction-leader)                                                 |
| 2026-07-07          | 红绿灯状态            | [红绿灯状态层](./perception/nn/traffic-light-state)                                                   |
| 2026-07-07          | 收费站抬杆状态        | [抬杆状态层](./perception/nn/toll-gate-state)                                                         |
| 2026-07-10          | 本车/领航车历史轨迹   | [历史轨迹点](./perception/em/track-history)                                                           |
| 2026-07-16          | NN OCC 体素           | [NN OCC 体素](./perception/nn/nn-occupancy)                                                           |
| 2026-08-04          | EM/OCC 多边形         | [EM OCC 多边形（/perception/em/occ_polygons）](./perception/em/em-occ-polygons)                       |
| 2026-09-03          | Fusion OCC            | [Fusion OCC（/perception/nn/fusion_occ）](./perception/nn/fusion-occ-topic)                           |
| 2026-07-30          | VLD 车道线            | [VLD 车道线（/perception/nn/vld）](./perception/nn/nn-vld-lanes)                                      |
| 2026-08-04          | NN VOCC 多边形        | [NN VOCC 多边形](./perception/nn/nn-vocc-polygons)                                                    |
| 2026-09-15          | AVM Edge 近场车道线   | [AVM Edge 近场车道线（/perception/nn/avm_edge）](./perception/nn/nn-avm-edge-lanes)                   |
| 2026-09-02          | EM 安全相关障碍物     | [EM 安全相关障碍物](./perception/em/em-safety-related-obstacles)                                      |
| 2026-09-04          | AEB 安全目标          | [AEB 安全目标](./perception/em/safety-aeb-targets-topic)                                              |
| 2026-09-15          | 自定义网格层          | [自定义网格层](./common/grid)                                                                         |
| —                   | 字段信息覆盖层        | [信息覆盖层](./common/info-overlay)                                                                   |
| —                   | 断更 topic 自动隐藏   | [Topic 过期隐藏](./common/topic-staleness)                                                            |
| —                   | 摄像头显示方式        | [摄像头显示方式](./data-interface/camera-display)                                                     |
| —                   | SensorParams 标定处理 | [SensorParams 标定处理](./data-interface/sensorparams)                                                |
| —                   | 主 / 从板切换         | [主从板可视化](./common/multi-board)                                                                  |
| —                   | PNC 规划控制可视化    | [PNC 可视化](./pnc/)                                                                                  |

3D 面板通用操作（视角、坐标系、Display 树）见[3D 基础与公共能力](./common/)。
