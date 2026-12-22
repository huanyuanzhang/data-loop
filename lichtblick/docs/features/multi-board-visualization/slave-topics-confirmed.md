# 从板 Topic 清单（业务确认版）

> 主从板设计见 [README.md](README.md)；实现路由见 [impl.md](impl.md)。本文件是从板 topic 的唯一权威清单，从板能力以本文件为准。

## 判定规则

| 标注     | 含义                                                                                     |
| -------- | ---------------------------------------------------------------------------------------- |
| 从板自有 | 从板以 `/slave/...` 前缀独立发布，主板故障时照常可发                                     |
| 主从共用 | 两块板发布**同一个未前缀 topic**；"只落主板"仅指落盘位置，不代表从板不发布，不做主从切换 |
| 暂不处理 | 从板尚未实现该能力；保留预期 `/slave/...` 映射，数据缺失自然不显示，不回退主板输入       |

## A. 从板自有 topic（`/slave/` 前缀，确认发布）

| Topic                                           | 备注 |
| ----------------------------------------------- | ---- |
| `/slave/app_version`                            |      |
| `/slave/data_interface/chassis/chassis_info`    |      |
| `/slave/data_interface/chassis/vehicle_body`    |      |
| `/slave/data_interface/sensor/front_4d_radar`   |      |
| `/slave/data_interface/sensor/front_radar`      |      |
| `/slave/data_interface/sensor/leftfront_radar`  |      |
| `/slave/data_interface/sensor/leftrear_radar`   |      |
| `/slave/data_interface/sensor/rightfront_radar` |      |
| `/slave/data_interface/sensor/rightrear_radar`  |      |
| `/slave/data_interface/sensor/gps_data`         |      |
| `/slave/data_interface/sensor/imu_data`         |      |
| `/slave/data_interface/sensor/ins_data`         |      |
| `/slave/gps_offset_data`                        |      |
| `/slave/imu_offset_data`                        |      |
| `/slave/ins_offset_data`                        |      |
| `/slave/diagnosis_output`                       |      |
| `/slave/mcu_data_source/radar`                  |      |
| `/slave/localization/output`                    |      |
| `/slave/perception/em/obstacles`                |      |
| `/slave/perception/em/inner/obstacles`          |      |
| `/slave/perception/em/prediction`               |      |
| `/slave/perception/em/predictionleadervehicle`  |      |
| `/slave/pnc/control`                            |      |
| `/slave/pnc/control_debug`                      |      |
| `/slave/pnc/planning`                           |      |
| `/slave/pnc/ref_lines`                          |      |
| `/slave/pnc/safety_control`                     |      |
| `/slave/pnc/safety_guardian`                    |      |
| `/slave/pnc/safety_monitor`                     |      |
| `/slave/soft/slave_heartbeat`                   |      |
| `/slave/soft/slave_heartbeat_output`            |      |
| `/slave/imu_data_flag`                          |      |

## B. 主从共用 topic（两板同名未前缀，不做主从切换）

| Topic                                                | 备注                                                 |
| ---------------------------------------------------- | ---------------------------------------------------- |
| `/data_interface/sensor/front_long_lidar/pointcloud` |                                                      |
| `/data_interface/sensor/left_lidar/pointcloud`       |                                                      |
| `/data_interface/sensor/right_lidar/pointcloud`      |                                                      |
| `/gps_data_flag`                                     |                                                      |
| `/vehicle_data_flag`                                 |                                                      |
| `/sensorparam`                                       |                                                      |
| `/SERVICE/GetDescriptor_REQ`                         |                                                      |
| `/mcu_data_source/gga`                               |                                                      |
| `/hmi/vehicle_config`                                |                                                      |
| `/localization/inner/debugeskf`                      |                                                      |
| `/master_proxy_resmon`                               |                                                      |
| `/perception/em/inner/lidar_trailer_detection`       |                                                      |
| `/perception/em/inner/occ_points`                    |                                                      |
| `/perception/em/inner/occ_polygons`                  |                                                      |
| `/perception/em/occ_polygons`                        |                                                      |
| `/perception/nn/lod`                                 |                                                      |
| `/psc/state_output`                                  |                                                      |
| `/record_cmd`                                        |                                                      |
| `/software_error_slave`                              | 从板错误经主板上报                                   |
| `/soft/master_heartbeat`                             | 发布方是主板，主板故障即停止；共用名称不代表从板补发 |
