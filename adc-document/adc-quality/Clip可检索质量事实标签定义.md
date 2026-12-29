# Clip可检索质量事实标签定义

## 变更记录

| 日期 | 变更内容 | 依据 |
| --- | --- | --- |
| 2026-11-03 | 新增仿真完备性相关标签：4D毫米波雷达数据（**front\_4d\_radar**，可选不强制）；底盘数据补 **v2v\_chassis\_info**、**v2v\_vehicle\_body**；定位数据补 **v2v\_output**；新增车辆配置数据（**vehicle\_config**、**v2v\_vehicle\_config**）与 PSC数据（**state\_output**）。同步更新标签树、分类编码表、Topic 映射表；**/v2v** 前缀纳入独立通道识别；统一规则补可选通道口径；新增项加粗标注。 | 仿真数据完备性需求：传感器 topic 完备（9 相机 / 3 激光 / 5 毫米波 / 可选 4D）+ 其他必需 topic 不缺失（chassis、vehicle\_body、hmi vehicle\_config、localization 及其 /v2v 变体、psc state\_output）<br>[《仿真组数据质检需求》](https://alidocs.dingtalk.com/i/nodes/ZgpG2NdyVXMzvA3XC5xBE4qXJMwvDqPk?cid=75489685161&utm_source=im&utm_scene=person_space&iframeQuery=utm_medium%3Dim_card%26utm_source%3Dim&utm_medium=im_card&corpId=dingfda81433c13d1afaacaaa37764f94726) |
| 2026-10-19 | 初始化 |  |

## 一、范围

*   仅 Clip 生成可检索指标标签；RawData、BagFile、SliceData 的质检信息用于查看和追溯。
    
*   tagger 从现有处理产物提取或计算指标，直接写入标签；不另建事实存储，不生成“合格”“送标通过”等用途结论。
    
*   指标绑定 Clip 时间窗口和标准化版本。原始文件字段无需改名，来源及生成版本随标签记录。
    

## 二、标签树

节点采用“中文（English）”，平台可将根节点简称“数据指标”。每组列出的指标适用于该组每个通道，树中仅展开一次。

```text
Clip 数据指标（Clip Data Metrics）
├── 相机数据（Camera Data）
│   ├── 前向长焦相机（front_long_camera）
│   ├── 前向短焦相机（front_short_camera）
│   ├── 前向广角相机（front_wide_camera）
│   ├── 左侧短焦相机（left_short_camera）
│   ├── 左前广角相机（leftfront_wide_camera）
│   ├── 左后广角相机（leftrear_wide_camera）
│   ├── 右侧短焦相机（right_short_camera）
│   ├── 右前广角相机（rightfront_wide_camera）
│   └── 右后广角相机（rightrear_wide_camera）
│       ├── 帧数（frame_count，单位：帧）
│       ├── 帧率（frame_rate，单位：帧/秒）
│       └── 最大帧间隔（max_frame_gap_ms，单位：ms）
├── 激光雷达数据（LiDAR Data）
│   ├── 前向长距激光雷达（front_long_lidar）
│   ├── 左侧激光雷达（left_lidar）
│   ├── 左侧激光雷达（left_lidar_real）
│   ├── 右侧激光雷达（right_lidar）
│   ├── 右侧激光雷达（right_lidar_real）
│   ├── 右前激光雷达（rightfront_lidar_real）
│   ├── 右后激光雷达（rightrear_lidar_real）
│   ├── 前向长距激光雷达（front_long_lidar_real）
│   ├── 前向短距激光雷达（front_short_lidar_real）
│   ├── 左前激光雷达（leftfront_lidar_real）
│   └── 左后激光雷达（leftrear_lidar_real）
│       ├── 帧数（frame_count，单位：帧）
│       ├── 帧率（frame_rate，单位：帧/秒）
│       └── 最大帧间隔（max_frame_gap_ms，单位：ms）
├── 毫米波雷达数据（Radar Data）
│   ├── 前向毫米波雷达（front_radar）
│   ├── 左前毫米波雷达（leftfront_radar）
│   ├── 左后毫米波雷达（leftrear_radar）
│   ├── 右前毫米波雷达（rightfront_radar）
│   └── 右后毫米波雷达（rightrear_radar）
│       ├── 帧数（frame_count，单位：帧）
│       ├── 帧率（frame_rate，单位：帧/秒）
│       └── 最大帧间隔（max_frame_gap_ms，单位：ms）
├── 4D毫米波雷达数据（4D Radar Data，可选不强制）
│   └── 前向4D毫米波雷达（front_4d_radar）
│       ├── 帧数（frame_count，单位：帧）
│       ├── 帧率（frame_rate，单位：帧/秒）
│       └── 最大帧间隔（max_frame_gap_ms，单位：ms）
├── 卫星定位数据（GPS Data）
│   └── 卫星定位消息（gps_data）
│       ├── 帧数（frame_count，单位：帧）
│       ├── 帧率（frame_rate，单位：帧/秒）
│       └── 最大帧间隔（max_frame_gap_ms，单位：ms）
├── 惯性测量数据（IMU Data）
│   └── 惯性测量消息（imu_data）
│       ├── 帧数（frame_count，单位：帧）
│       ├── 帧率（frame_rate，单位：帧/秒）
│       └── 最大帧间隔（max_frame_gap_ms，单位：ms）
├── 惯导数据（INS Data）
│   └── 惯导消息（ins_data）
│       ├── 帧数（frame_count，单位：帧）
│       ├── 帧率（frame_rate，单位：帧/秒）
│       └── 最大帧间隔（max_frame_gap_ms，单位：ms）
├── 定位数据（Localization Data）
│   ├── 定位输出（output）
│   ├── 定位输出V2V（v2v_output）
│       ├── 帧数（frame_count，单位：帧）
│       ├── 帧率（frame_rate，单位：帧/秒）
│       └── 最大帧间隔（max_frame_gap_ms，单位：ms）
├── 底盘数据（Chassis Data）
│   ├── 底盘信息（chassis_info）
│   ├── 底盘信息V2V（v2v_chassis_info）
│   ├── 车身信息（vehicle_body）
│   └── 车身信息V2V（v2v_vehicle_body）
│       ├── 帧数（frame_count，单位：帧）
│       ├── 帧率（frame_rate，单位：帧/秒）
│       └── 最大帧间隔（max_frame_gap_ms，单位：ms）
├── 车辆配置数据（Vehicle Config Data）
│   ├── 车辆配置（vehicle_config）
│   └── 车辆配置V2V（v2v_vehicle_config）
│       ├── 帧数（frame_count，单位：帧）
│       ├── 帧率（frame_rate，单位：帧/秒）
│       └── 最大帧间隔（max_frame_gap_ms，单位：ms）
├── PSC数据（PSC Data）
│   └── 状态输出（state_output）
│       ├── 帧数（frame_count，单位：帧）
│       ├── 帧率（frame_rate，单位：帧/秒）
│       └── 最大帧间隔（max_frame_gap_ms，单位：ms）
├── 时间对齐（Alignment）
│   ├── 主轴实际通道（Anchor Sensor）
│   ├── 主轴成功帧数（anchor_successful_frame_count，单位：帧）
│   └── 完全对齐帧数（fully_aligned_frame_count，单位：帧）
└── 标定（Calibration）
    └── 传感器参数（sensorparam）
        └── 帧数（frame_count，单位：帧）

```

11 路 lidar 为独立通道，不因名称相近或 `_real` 后缀而合并；`lidar_zstd` 是产物编码，不增加传感器路数。sensorparam 只保留帧数。

## 三、标签编码与指标口径

### 1. 通道指标

编码按树从根到叶组成：英文转小写，单词以下划线连接，层级以 `.` 分隔，通道标识不变。

| 分类 | 标签分类编码 | 通道节点 |
| --- | --- | --- |
| 相机数据（Camera Data） | `clip_data_metrics.camera_data` | 9 路相机原始英文标识 |
| 激光雷达数据（LiDAR Data） | `clip_data_metrics.lidar_data` | 11 路 lidar 原始英文标识 |
| 毫米波雷达数据（Radar Data） | `clip_data_metrics.radar_data` | 5 路 radar 原始英文标识 |
| 卫星定位数据（GPS Data） | `clip_data_metrics.gps_data` | `gps_data` |
| 惯性测量数据（IMU Data） | `clip_data_metrics.imu_data` | `imu_data` |
| 惯导数据（INS Data） | `clip_data_metrics.ins_data` | `ins_data` |
| 定位数据（Localization Data） | `clip_data_metrics.localization_data` | `output`、`**v2v_output**` |
| 底盘数据（Chassis Data） | `clip_data_metrics.chassis_data` | `chassis_info`、`**v2v_chassis_info**`、`vehicle_body`、`**v2v_vehicle_body**` |
| **4D毫米波雷达数据（4D Radar Data）** | `clip_data_metrics.4d_radar_data` | `**front_4d_radar**`（可选不强制） |
| **车辆配置数据（Vehicle Config Data）** | `clip_data_metrics.vehicle_config_data` | `**vehicle_config**`、`**v2v_vehicle_config**` |
| **PSC数据（PSC Data）** | `clip_data_metrics.psc_data` | `**state_output**` |

| 标签编码模板 | 类型/单位 | 统计口径与来源 |
| --- | --- | --- |
| `clip_data_metrics.<category>.<channel>.frame_count` | integer / 帧 | 目标窗口内成功解析帧数；相机须成功解码，lidar 按点云帧计，其他已列 Topic 按一条成功解析消息计一帧。可读取 channel\_summary.json 的 exported，前提是其统计窗口一致 |
| `clip_data_metrics.<category>.<channel>.frame_rate` | number / 帧每秒 | frame\_count / Clip 请求时长，时长须大于零；不能直接替换为报告中口径不同的 observed\_rate\_hz |
| `clip_data_metrics.<category>.<channel>.max_frame_gap_ms` | number / ms | diagnostics/channel\_summary.json 对应通道的 frame\_interval\_ns.max / 1,000,000；表示相邻成功帧的最大时间间隔，不含窗口首尾缺口 |

`<category>`、`<channel>` 替换为上表分类和实际通道。报告键通过 Topic/通道映射定位，不假设与标签编码相同。

### 2. 时间对齐

默认使用 `aligned/annotation_10hz/`，检索不选择 Profile，编码不包含 Profile。来源记录保留 Profile 和处理版本，产物缺失不回退到其他 Profile。

| 标签编码 | 类型/单位 | 统计口径与来源 |
| --- | --- | --- |
| `clip_data_metrics.alignment.anchor_sensor` | string | 实际主轴通道，读取 profile.json；通常为 front\_long\_lidar，兼容来源如实记录 |
| `clip_data_metrics.alignment.anchor_successful_frame_count` | integer / 帧 | 目标窗口内主轴成功解析帧数，读取 anchor\_quality.json 的 exported；不等同于最终锚点数 |
| `clip_data_metrics.alignment.fully_aligned_frame_count` | integer / 帧 | 逐锚点统计所需相机/lidar 均有成功可读匹配帧的数量，从对齐索引及通道集合计算 |

完全对齐集合为采集车 9 相机 + 11 lidar、测试车 9 相机 + 3 lidar，记录所用配置和通道集合。Profile 未覆盖整个集合或映射不明时为未知；集合明确但通道缺数据时按实际计数，可能为零。其他 Topic 不加入该计数。

### 3. 标定

| 标签编码 | 类型/单位 | 统计口径与来源 |
| --- | --- | --- |
| `clip_data_metrics.calibration.sensorparam.frame_count` | integer / 帧 | /sensorparam 在目标窗口内成功解析的消息数，读取解析统计或 parsed/topics/sensorparam/data.parquet |

帧数大于零只表示有标定消息，不表示标定准确。

### 4. 统一规则

*   统计范围为 Clip 目标窗口 `[start, end)`，接入时核对实际切片边界；解码预滚数据不计入帧数。
    
*   完整检查确认无成功帧时，帧数和帧率可为零；未处理、报告缺失或口径不明时为未知，不填默认零。
    
*   最大帧间隔须有至少两帧、有效间隔记录和可信统计，否则为未知；合法零间隔不等于未知。
    
*   帧率大于零仅表示通道有数据，不能代替完全对齐帧数，也不能证明连续覆盖。
    
*   可选通道（**front\_4d\_radar**）：部分车辆配备、不强制；无数据记 0 或未知，不视为缺陷，不纳入强制完备集合，可单独筛选。
    
*   文件校验、解析失败及其他诊断细节保留在处理报告，不增加检索标签。
    

## 四、Topic 映射

| 数据分类 | 通道名称 | 原始 Topic |
| --- | --- | --- |
| 相机数据 | front\_long\_camera | /data\_interface/sensor/front\_long\_camera/image\_h265compressed |
| 相机数据 | front\_short\_camera | /data\_interface/sensor/front\_short\_camera/image\_h265compressed |
| 相机数据 | front\_wide\_camera | /data\_interface/sensor/front\_wide\_camera/image\_h265compressed |
| 相机数据 | left\_short\_camera | /data\_interface/sensor/left\_short\_camera/image\_h265compressed |
| 相机数据 | leftfront\_wide\_camera | /data\_interface/sensor/leftfront\_wide\_camera/image\_h265compressed |
| 相机数据 | leftrear\_wide\_camera | /data\_interface/sensor/leftrear\_wide\_camera/image\_h265compressed |
| 相机数据 | right\_short\_camera | /data\_interface/sensor/right\_short\_camera/image\_h265compressed |
| 相机数据 | rightfront\_wide\_camera | /data\_interface/sensor/rightfront\_wide\_camera/image\_h265compressed |
| 相机数据 | rightrear\_wide\_camera | /data\_interface/sensor/rightrear\_wide\_camera/image\_h265compressed |
| 激光雷达数据 | front\_long\_lidar | /data\_interface/sensor/front\_long\_lidar/pointcloud |
| 激光雷达数据 | left\_lidar | /data\_interface/sensor/left\_lidar/pointcloud |
| 激光雷达数据 | left\_lidar\_real | /data\_interface/sensor/left\_lidar\_real/pointcloud |
| 激光雷达数据 | right\_lidar | /data\_interface/sensor/right\_lidar/pointcloud |
| 激光雷达数据 | right\_lidar\_real | /data\_interface/sensor/right\_lidar\_real/pointcloud |
| 激光雷达数据 | rightfront\_lidar\_real | /data\_interface/sensor/rightfront\_lidar\_real/pointcloud |
| 激光雷达数据 | rightrear\_lidar\_real | /data\_interface/sensor/rightrear\_lidar\_real/pointcloud |
| 激光雷达数据 | front\_long\_lidar\_real | /data\_interface/sensor/front\_long\_lidar\_real/pointcloud |
| 激光雷达数据 | front\_short\_lidar\_real | /data\_interface/sensor/front\_short\_lidar\_real/pointcloud |
| 激光雷达数据 | leftfront\_lidar\_real | /data\_interface/sensor/leftfront\_lidar\_real/pointcloud |
| 激光雷达数据 | leftrear\_lidar\_real | /data\_interface/sensor/leftrear\_lidar\_real/pointcloud |
| 毫米波雷达数据 | front\_radar | /data\_interface/sensor/front\_radar |
| 毫米波雷达数据 | leftfront\_radar | /data\_interface/sensor/leftfront\_radar |
| 毫米波雷达数据 | leftrear\_radar | /data\_interface/sensor/leftrear\_radar |
| 毫米波雷达数据 | rightfront\_radar | /data\_interface/sensor/rightfront\_radar |
| 毫米波雷达数据 | rightrear\_radar | /data\_interface/sensor/rightrear\_radar |
| **4D毫米波雷达数据** | **front\_4d\_radar** | **/data\_interface/sensor/front\_4d\_radar** |
| GPS数据 | gps\_data | /data\_interface/sensor/gps\_data |
| IMU数据 | imu\_data | /data\_interface/sensor/imu\_data |
| 惯导数据 | ins\_data | /data\_interface/sensor/ins\_data |
| 定位数据 | output | /localization/output |
| 定位数据 | **v2v\_output** | **/v2v/localization/output** |
| 底盘数据 | chassis\_info | /data\_interface/chassis/chassis\_info |
| 底盘数据 | vehicle\_body | /data\_interface/chassis/vehicle\_body |
| 底盘数据 | **v2v\_chassis\_info** | **/v2v/data\_interface/chassis/chassis\_info** |
| 底盘数据 | **v2v\_vehicle\_body** | **/v2v/data\_interface/chassis/vehicle\_body** |
| **车辆配置数据** | **vehicle\_config** | **/hmi/vehicle\_config** |
| **车辆配置数据** | **v2v\_vehicle\_config** | **/v2v/hmi/vehicle\_config** |
| **PSC数据** | **state\_output** | **/psc/state\_output** |
| 标定 | sensorparam | /sensorparam |

来源 Topic 与通道一一关联。带 /slave 或 **/v2v** 前缀的来源需单独识别为独立通道，不覆盖无前缀数据，也不进行命名规范质检。

## 五、Clip 数据检索挖掘

### 1. 检索示例

| 选数需求 | 条件示例 |
| --- | --- |
| 单通道有数据 | `clip_data_metrics.camera_data.front_long_camera.frame_rate > 0` |
| 指定传感器均有数据 | 指定 9 路相机和 11 路 lidar 的 frame\_rate 逐一 > 0，条件之间使用 AND |
| 超过 280 个完全对齐帧 | `clip_data_metrics.alignment.fully_aligned_frame_count > 280` |
| 限制最大帧间隔 | `clip_data_metrics.camera_data.front_long_camera.max_frame_gap_ms <= 用户输入的毫秒值` |
| 有标定消息 | `clip_data_metrics.calibration.sensorparam.frame_count > 0` |

阈值由使用方输入，不固化成标签。280 帧仅是选数条件，不作为标准化成功门槛。

### 2. 实际业务案例

以下用 `ALL(通道集合, 条件)` 表示集合内每个通道都满足条件，即逐项 AND；是查询语义示例，不指定平台查询语法。通道集合按具体名称匹配，未知值不命中。

**共用通道集合**

```text
CAMERA_9 = {
  front_long_camera, front_short_camera, front_wide_camera,
  left_short_camera, leftfront_wide_camera, leftrear_wide_camera,
  right_short_camera, rightfront_wide_camera, rightrear_wide_camera
}
LIDAR_3 = {front_long_lidar, left_lidar, right_lidar}
LIDAR_11 = {
  front_long_lidar, left_lidar, left_lidar_real,
  right_lidar, right_lidar_real, rightfront_lidar_real,
  rightrear_lidar_real, front_long_lidar_real, front_short_lidar_real,
  leftfront_lidar_real, leftrear_lidar_real
}

```

#### 案例一：送标前数据挖掘

目标：采集车具备 9 路相机 + 11 路 lidar，非采集车按测试车配置具备 9 路相机 + 3 路 lidar；完全对齐帧数大于 280，有标定消息、localization 和 ins\_data。

```text
ALL(CAMERA_9, clip_data_metrics.camera_data.<channel>.frame_rate > 0)
AND (
  (车辆类型 = 采集车 AND ALL(LIDAR_11, clip_data_metrics.lidar_data.<channel>.frame_rate > 0))
  OR
  (车辆类型 = 测试车 AND ALL(LIDAR_3, clip_data_metrics.lidar_data.<channel>.frame_rate > 0))
)
AND clip_data_metrics.alignment.fully_aligned_frame_count > 280
AND clip_data_metrics.calibration.sensorparam.frame_count > 0
AND clip_data_metrics.localization_data.output.frame_count > 0
AND clip_data_metrics.ins_data.ins_data.frame_count > 0

```

车辆类型使用现有元数据；未知或未定义配置的车辆不自动归入测试车。对齐统计来源固定为 `annotation_10hz`。本案例严格使用 `> 280`，280 帧不命中；标定消息存在不等同于标定准确，选数后仍沿用既有标定人工确认流程。

#### 案例二：仿真回灌场景挖掘

目标：所需 9 路相机、3 路 lidar 及 localization 有数据，且回灌文件结构可读。对应上面的 CAMERA\_9、LIDAR\_3 和 `/localization/output`。

```text
ALL(CAMERA_9, clip_data_metrics.camera_data.<channel>.frame_count > 0)
AND ALL(LIDAR_3, clip_data_metrics.lidar_data.<channel>.frame_count > 0)
AND clip_data_metrics.localization_data.output.frame_count > 0

```

以成功帧数大于零筛选所需 Topic 有可解析数据，比仅检查 Topic 名称存在更严格。本案例不要求 11 路 lidar、sensorparam、ins\_data 或超过 280 个完全对齐帧。

标签检索先产生候选 Clip，再按固定版本校验回灌输入：

*   相机/lidar 的 `index.parquet`、载荷文件存在且可打开，索引引用的载荷可读取。
    
*   localization 的 `data.parquet` 可解析，回灌所需字段与时间戳可读取。
    
*   若回灌适配器转换目录或格式，转换后按其输入结构再次校验；失败 Clip 剔除并记录原因。
    

文件可读性沿用处理报告并执行实际读取验证，不新增检索标签，也不以帧数大于零代替最终回灌文件检查。

### 3. 平台约定

*   支持数值/字符串条件和 AND/OR 组合；批选通道时明确“全部满足”或“任一满足”，未知值不命中正向比较，可单独筛选未知。
    
*   同次检索使用同一 Clip 标准化版本；结果可查看指标值及来源。
    
*   标签保留 clip\_id、定义版本、tagger 版本、生成时间和来源；同版本同范围重生成时替换旧值，保留历史。执行失败单独记录，不伪装成零值。
    

## 六、Clip 数据指标标签生成与写入

新增 `ClipDataMetricsTagger`，统一解析 Clip 标准化产物、生成本定义中的指标标签，并写入现有标签结果表。新增与存量数据复用同一套逻辑，不重新录制、切片或标准化。

### 1. 单个 Clip 的处理逻辑

1.  固定 `clip_id`、标准化版本及产物路径，确认该版本已完成标准化；处理过程中不跟随 `latest` 变化。
    
2.  读取 Manifest、`diagnostics/channel_summary.json`、`aligned/annotation_10hz/` 及必要索引，按本文口径提取或计算指标。
    
3.  按标签树生成标签编码及类型化数值。确认缺数据时帧数为零；事实未知时不写默认值，记录缺失原因。
    
4.  将本次结果按固定版本写入标签结果表，成功提交后更新标签生成任务状态；检索只使用对应版本已提交的完整批次。
    

现有报告能直接提供的指标不重复扫描载荷。历史产物字段不足时，可从已有索引补算；仍无法获得可信事实的指标保留未知，不改变口径或回退到其他 Profile。

### 2. 新增 Clip

```text
Clip 标准化完成并发布产物版本
→ 触发 ClipDataMetricsTagger(clip_id, standardization_version)
→ 解析产物并生成指标标签
→ 写入标签结果表
→ 标签可用于 Clip 数据检索

```

标准化失败的版本不触发。标签生成失败单独记录并重试，不将已完成的标准化任务改为失败；重试仍读取同一版本。

### 3. 存量 Clip 回填

1.  分页遍历历史 Clip，为每个 Clip 选择当前已完成并发布的标准化版本；不遍历其全部旧处理版本。
    
2.  没有已发布版本的记录为跳过；相同标准化版本、标签定义版本和 tagger 版本已完成写入的记录跳过。
    
3.  分批调用 `ClipDataMetricsTagger`，使用与新增数据相同的解析和写入逻辑。
    
4.  保存分页进度及逐 Clip 结果，支持中断续跑、失败重试；汇总成功、跳过、失败和未知指标数量。
    

回填期间新增或重跑的 Clip 继续由新增流程处理。旧版本回填结果保留对应版本身份，不能覆盖新版本的当前检索结果。

### 4. 写入与重复执行

以下为现有标签结果表需要承载的逻辑信息，具体列名沿用平台实现。

| 信息 | 内容 |
| --- | --- |
| 归属 | `clip_id`、标准化版本 |
| 指标 | 标签编码、值及类型、单位 |
| 生成依据 | 标签定义版本、tagger 名称 `ClipDataMetricsTagger`、tagger 版本 |
| 追溯 | 生成时间、产物来源及统计口径 |

*   同一 Clip、标准化版本、标签编码及生成版本组合不得重复写入；新增触发和回填同时命中时也应幂等。
    
*   同一版本的一批指标整体提交，避免检索读取到半批标签。重生成时替换该 tagger 管理的指标集合，不影响场景标签或其他 tagger 的结果。
    
*   本次变为未知的指标不得沿用旧值；在任务明细中记录原因，检索表现为未知。
    
*   标准化版本或生成版本不同的历史结果保留，当前检索统一选用对应标准化版本的一批标签，禁止混拼不同批次。
    

### 5. 验收要点

*   新增 Clip 标准化完成后可自动生成并检索指标；相同输入重试不产生重复标签。
    
*   存量任务可续跑，已完成项跳过，失败项可重试；相同输入与新增流程产生相同结果。
    
*   缺失字段不被填零，重生成后未知指标不残留旧值；写入失败不暴露部分结果。
    
*   回填旧版本不覆盖新版本，标签生成失败不改变标准化成功状态。