# Data Mining 组任务分解

# 目前进展

1.  少量 clip
    
2.  一些标签
    

# 背景梳理

1.  总的标签有哪些？
    
2.  能打标的要哪些？
    
3.  近期需求有哪些？
    

[请至钉钉文档查看附件《感知任务评测标签需求\_V1》。](https://alidocs.dingtalk.com/i/nodes/gvNG4YZ7JnwlBLPAsAw1abg482LD0oRE?iframeQuery=anchorId%3DX02mt8cg76rgow45cwb965)

[请至钉钉文档查看附件《感知数采用例-ODD.xlsx》。](https://alidocs.dingtalk.com/i/nodes/gvNG4YZ7JnwlBLPAsAw1abg482LD0oRE?iframeQuery=anchorId%3DX02mt8ccqxh6112qa0zvl9)

[请至钉钉文档查看附件《标签树\_final\_v13.xlsx》。](https://alidocs.dingtalk.com/i/nodes/gvNG4YZ7JnwlBLPAsAw1abg482LD0oRE?iframeQuery=anchorId%3DX02mt8ccrvssd6bo8q7nt)

[请至钉钉文档查看附件《可打标签》。](https://alidocs.dingtalk.com/i/nodes/gvNG4YZ7JnwlBLPAsAw1abg482LD0oRE?iframeQuery=anchorId%3DX02mt8cfuo8xb4wjr0qswo)

[请至钉钉文档查看附件《数据生命周期管理》。](https://alidocs.dingtalk.com/i/nodes/gvNG4YZ7JnwlBLPAsAw1abg482LD0oRE?iframeQuery=anchorId%3DX02mt8gdmzmk745otyn38)每日标签详情

*   采集车端打标出来的表格数据：[请至钉钉文档查看附件《数据生命周期管理》。](https://alidocs.dingtalk.com/i/nodes/gvNG4YZ7JnwlBLPAsAw1abg482LD0oRE?iframeQuery=anchorId%3DX02mt8gyqnytasdx3wclgd)
    
*   打标页面：
    
    [请至钉钉文档查看附件《tag\_new.html》。](https://alidocs.dingtalk.com/i/nodes/gvNG4YZ7JnwlBLPAsAw1abg482LD0oRE?iframeQuery=anchorId%3DX02mt8gzkwhjct7l8kplwa)
    
*   送标数据加工后的结果
    

[请至钉钉文档查看附件《3d\_fusion\_haitian\_301\_20260822031256.csv》。](https://alidocs.dingtalk.com/i/nodes/gvNG4YZ7JnwlBLPAsAw1abg482LD0oRE?iframeQuery=anchorId%3DX02mt8h10cwbyuz3uv3m4d)

# 任务分解

## 打tag

### 哪些tag 可以从已有的 topic 中提取

[请至钉钉文档查看附件《interface\_v1.7.3\_Topic字段字典.xlsx》。](https://alidocs.dingtalk.com/i/nodes/gvNG4YZ7JnwlBLPAsAw1abg482LD0oRE?iframeQuery=anchorId%3DX02mtcalx8u6bnjqcu9nvs)

[请至钉钉文档查看附件《标签树\_v13\_Topic可提取性分析.xlsx》。](https://alidocs.dingtalk.com/i/nodes/gvNG4YZ7JnwlBLPAsAw1abg482LD0oRE?iframeQuery=anchorId%3DX02mt9r8anc8k78oj0ddz4)

本文档基于《标签树 v13 Topic 可提取性分析》中的 `标签分配明细` 与 `分工总览` 生成。

统计口径：共 261 个标签行，其中 79 个属于 Topic 直接提取或简单加工，182 个属于条件可提取。表中的“当前实现数”按现有打标精确项或相关上位标签统计，共 39 个；它表示已有实现基础，不等于已经稳定通过生产验收。

### Tagger 分工

| **Tagger** | **工作内容** | **能力与范围** | **总标签数 + 当前实现数** | **建议实现方式（直接提取或其他）** | **数据的可能来源与逻辑** | **相对工作量** |
| --- | --- | --- | --- | --- | --- | --- |
| **TG01** `**RoadTopologySceneTagger**`建议 Owner：同事B | 实现道路拓扑和可直接识别的道路场景标签。 | 交通设施、车道与拓扑特征、路侧结构、临时道路状态；包括减速带、收费站、匝道、应急车道、施工和隧道等。 | **19 + 0**直接/简单加工 19，条件 0 | **以直接提取为主。** 对布尔告警直接映射；对 `lane_type`、`link_type` 做枚举映射；车道数变化增加短窗口防抖。 | 来源：`LocalizeOutput`、`HmiVehicleData`、`HmiData`。逻辑：读取 HMI 告警；根据定位中的 lane/link 类型判断匝道和应急车道；按稳定窗口统计车道数变化。 | **中：22 点** |
| **TG02** `**RoadGeometrySurfaceTagger**`建议 Owner：同事C | 实现道路几何、坡度、弯道和路面状态规则。 | 上下坡、横坡、弯道/直道、连续弯、颠簸、湿滑和破损等，共覆盖道路几何 19 项、路面状态 3 项。 | **22 + 0**直接/简单加工 5，条件 17 | **以信号加工和条件规则为主。** 少量告警字段直接提取；其余使用曲率、姿态和垂向加速度的滤波、持续时间与状态机。 | 来源：`Trajectory.path_point.kappa/theta`、`LocalizeOutput.euler_ypr/angular_velocity`、`SensorIns.pitch/roll/heading`、底盘 `Line.curvature` 和 HMI 路面告警。逻辑：按曲率和航向变化识别弯道；按 pitch/roll 识别坡度；垂向加速度去重力并做窗口统计识别颠簸。 | **大：56 点** |
| **TG03** `**LaneMarkingTagger**`建议 Owner：同事C | 实现车道线类型、颜色、组合和车道数量变化。 | 双线、实线、虚线、鱼骨线、白线、黄线、实虚线组合等 20 个道路标记标签。 | **20 + 7**直接/简单加工 0，条件 20 | **枚举归一 + 时序防抖。** 必须先补齐 LaneMark 的 type/color 枚举，将原始值归一到 v13 标签树；连续稳定后再输出 Span 标签。 | 来源：`HmiData.lines[].type/color/pts_vehicle_coord`、`chassis_msgs/Line.type/quality/curvature`，现有实现还使用 `/perception/em/lanes` 的 `lane_mark`。逻辑：按位置维护车道线状态，使用多数投票过滤单帧跳变，只输出标签树合法的 code/value。 | **大：68.5 点** |
| **TG04** `**ObstacleFrameAttributeTagger**`建议 Owner：同事D | 实现目标物帧级属性和几何派生标签。 | 位置、距离、方位角、速度、距离分档、姿态和目标密度，共 35 项。 | **35 + 16**直接/简单加工 20，条件 15 | **直接提取 + 几何计算。** 读取位置、速度和类型；计算距离、方位角和区域；姿态、密度和距离档位在口径确认后配置化实现。 | 来源：`Objects.obj_list[]`、`DeepwayRadarObsArray.radar_obs[]`、`HmiData.obstacles[]`、`TargetInfoArray.*[]`。逻辑：在自车坐标系计算 `sqrt(x²+y²)` 与 `atan2(y,x)`；按象限/角度映射前后左右；跨源按目标 ID 去重。缺字段时跳过，禁止补 0。 | **大：45 点** |
| **TG05** `**ObstacleTypeTagger**`建议 Owner：同事D | 实现目标物类型与子类型映射。 | 大/小型车、特殊车辆、骑行、行人/VRU、静态物体及特殊类别，共 14 项。 | **14 + 7**直接/简单加工 5，条件 9 | **枚举直接映射为主，尺寸/角色规则为辅。** 建立一个版本化 type/sub\_type 映射表；不能识别的类型保持 Unknown，不猜测映射。 | 来源：`TargetInfoArray.target_type`、`Objects.type`、`HmiData.obstacles[].type/sub_type/length/width/height`。逻辑：先按明确枚举映射车辆、骑行和行人；特殊功能/外形类别再结合 subtype、包围盒尺寸或业务角色。 | **中：34.5 点** |
| **TG06** `**ObstacleMotionTagger**`建议 Owner：同事E | 实现目标物跨帧运动事件和行为状态机。 | 停车、起步、急刹、切入/切出、变道、转弯、掉头、横穿、并行、超越、排队等 45 项。 | **45 + 0**直接/简单加工 3，条件 42 | **以时序状态机为主。** 少量显式 cut-in 字段可直接提取；其他标签通过轨迹、速度、加速度、航向和车道关系检测。 | 来源：目标物 `position/velocity/acceleration/heading/id`、自车速度、车道边界和 Planning 状态。逻辑：按目标 ID 建轨迹；统一将纳秒转换为秒；计算纵横向速度、加速度、航向变化和 TTC；使用可版本化阈值生成 Span 事件。 | **超大：129 点** |
| **TG07** `**EgoStateBehaviorTagger**`建议 Owner：同事E | 实现自车帧级状态和时序行为。 | 自车速度、停车、起步、急刹、倒车、直行、转弯、掉头和换道，共 14 项。 | **14 + 5**直接/简单加工 5，条件 9 | **直接状态 + 时序规则。** 速度、挡位、紧急制动标志直接提取；停车、起步、直行、转弯和变道使用底盘、IMU、Planning 对齐后的状态机。 | 来源：`ChassisInfo.speed/acceleration/gearbox/steer_angle`、IMU `gyro/acce`、`LocalizeOutput.lane_change_status/euler_ypr`、HMI 转向灯。逻辑：显式状态优先；速度/加速度作为回退；事件开始、结束、合并间隔和最短持续时间配置化。 | **中：27.5 点** |
| **TG08** `**VehicleRoleLoadOccupancyTagger**`建议 Owner：同事F | 实现车辆挂载、载荷、编队角色和驾乘状态。 | 带挂/不带挂、车头、载荷档位、编队头后车、编队间距、驾驶模式、主副驾乘员，共 14 项。 | **14 + 0**直接/简单加工 8，条件 6 | **直接状态为主，车型参数计算为辅。** 挂接、角色、座椅状态直接映射；载荷和编队间距基于车型配置与阈值分档。 | 来源：`VehicleBodyInfo`、`HmiVehicleData`、`HmiVehicleConfig`、`HmiPlatoonMsg`、`Control.vehicle_mass`。逻辑：实际挂接状态优先；使用空车质量和额定载荷计算载荷比例；依据编队状态、车序和 follow 标志确定角色。 | **中：21 点** |
| **TG09** `**EnvironmentTimeTagger**`建议 Owner：同事F | 实现天气和自然时间标签。 | 雨、雪、雾等天气，以及白天、夜间、清晨、黄昏、日出/日落等 12 项。 | **12 + 4**直接/简单加工 7，条件 5 | **Topic 枚举 + 时间地理计算。** 天气优先读取明确 weather 枚举；天色使用 UTC 时间、经纬度和太阳高度角，必要时再由 VLM 补充。 | 来源：`HmiVehicleData.weather_mode`、`HmiData.weather_mode`、`SensorGps.timestamp/longitude/latitude`、`LocalizeOutput.utc_time/longitude/latitude`。逻辑：天气枚举直接映射；根据地点和时间计算太阳高度角，再按需求方确认的边界生成天色标签。 | **小：15 点** |
| **TG10** `**LocalizationServiceTagger**`建议 Owner：同事B | 实现 RTK 服务状态、强度与高精地图状态。 | RTK 异常/可用/fix、RTK 强度、高精地图有/无，共 6 项。 | **6 + 0**直接/简单加工 3，条件 3 | **状态直接映射 + 质量评分。** RTK 状态直接映射；强度依据卫星数、DOP、标准差组合评分；地图状态根据定位有效性和 link/lane 标识判断。 | 来源：`SensorGps.status/err_code/hdop/pdop/satenum/std/diff_age`、`HmiVehicleData.is_rtk_ready`、`LocalizeOutput.global_localize_state/link_id/lane_id/quality`。逻辑：定义多源优先级和消息有效期；定位失效不直接等价于地图不存在。 | **小：12 点** |
| **TG11** `**TrafficLightTagger**`建议 Owner：同事G | 实现交通信号灯状态。 | 红黄绿、箭头方向、闪烁、灭灯、主辅灯和远近灯等 13 项。 | **13 + 0**直接/简单加工 0，条件 13 | **先补协议，再实现枚举解析。** 当前单一 `color` 字段不足以证明全部状态；在枚举和多灯结构确认前仅做数据探索，不生产标签。 | 来源：`HmiData.traffic_light.color`、`HmiTrafficLightData.color`，可能还需 perception traffic-light 结构。逻辑：先确认 color 编码、箭头/闪烁位和主辅灯关系，再按灯 ID 和时间连续性生成状态。 | **大：65 点** |
| **TG12** `**InteractionCornercaseTagger**`建议 Owner：同事H | 实现交通参与者交互类复合难例。 | VRU 横穿、盲区目标、拥堵、编队插入、超越/被超越、车辆汇入、异形车、鬼探头等 41 项。 | **41 + 0**直接/简单加工 4，条件 37 | **多 Topic 规则编排，必要时转 VLM/Embedding。** 每个场景建立独立规则卡，不做一个巨型通用状态机；按小批次滚动交付。 | 来源：目标物类别/尺寸/轨迹、自车状态、车道关系、编队状态、路口告警等。逻辑：组合 ROI、角色关系、相对速度、TTC、车道穿越和持续时间；每个场景都必须配置正负样本和事件边界。Topic 证据不足的标签转视觉方案。 | **超大：117 点** |
| **TG13** `**RoadContextCornercaseTagger**`建议 Owner：同事G | 实现道路上下文类复合难例。 | 施工区临时标线、接近/通过/离开收费站、应急车道锥桶、窄道通行等 6 项。 | **6 + 0**直接/简单加工 0，条件 6 | **多 Topic 组合规则。** 联合道路/HMI 告警、车道关系和目标物轨迹；对临时标线和复杂道路外观预留 VLM 路由。 | 来源：`HmiVehicleData` 道路/收费站告警、`LocalizeOutput` 车道关系、目标物 `position/type/bbox/heading`。逻辑：根据告警状态变化构造收费站阶段；用锥桶类别与应急车道关系识别施工场景；用 bbox 侵入和 heading 偏转识别窄道。 | **中：18 点**标签少但单项复杂 |

### 基础建设  $\color{#0089FF}{@李雄}$ 

| **公共工作包** | **建议 Owner** | **工作内容** | **完成条件** |
| --- | --- | --- | --- |
| `PL00 TaggerPlatformFoundation` | 同事A | 统一 Topic 配置、标签树契约、写入失败传播、规则 metadata、真实 `pipeline_instance_id` 和公共测试基座。 | Tagger 可启动、可失败、可重试；输出 code/value/type/unit 经过当前标签树版本校验。 |
| `QA00 TaggerIntegrationQA` | 同事A | 建立黄金 clip、契约测试、写入回执检查、回归报表和外部验收包。 | 每个波次都有覆盖清单、正负样本、失败统计、版本记录和可签收结论。 |

### 分工与排期建议

*   第一阶段先完成 `PL00`，并治理已有基线：`TG03`、`TG04`、`TG05`、`TG07`、`TG09` 中的 39 个当前实现标签。
    
*   第一批新增优先推进直接提取比例较高的 `TG01`、`TG04`、`TG05`、`TG07`、`TG08`、`TG09`、`TG10`。
    
*   `TG06` 与 `TG12` 是两个超大工作包，不建议由单人一次性交付；应拆成两周一个行为簇或场景簇，并分别由障碍物属性、时序规则同事协助评审。
    
*   `TG11` 虽然只有 13 个标签，但当前接口语义不足，实际工作量主要是协议确认和数据能力补齐，不能按普通 13 个枚举标签估算。
    
*   `TG13` 标签数量少，但属于多 Topic 复合判断，应按场景规则卡验收，不按单字段 Tagger 的节奏承诺。
    

## 演示目标：从标签到典型场景，能挖什么数据，解决什么问题

展示当前已打标签如何通过组合筛选形成典型场景，重点证明：

*   可以按目标物类型、位置、距离、姿态、自车状态、天气和道路标记组合检索；
    
*   筛选结果能够定位到对应 clip，并展示命中的标签及关键证据；
    
*   对时序规则尚未确认的场景，明确标记为“候选场景”，不作为稳定能力承诺。
    

### 建议准备的演示 Case

| **优先级** | **演示场景** | **建议筛选条件** | **Case 数量** | **准备要点** |
| --- | --- | --- | --- | --- |
| P0 | 大车近距离跟车 | 大型车＋前＋同向＋近距离＋自车/目标物速度 | 2～3 | 选择距离变化清晰、目标物稳定的 clip；展示同一目标物的类型、位置、距离和速度。 |
| P0 | 邻车盲区 | 车辆＋左侧/右侧或左后/右后＋距离 `<3 m` | 2～3 | 左右两侧各准备一个；画面中目标物位置应明显。 |
| P0 | 行人横穿风险 | 行人/人群＋横向/斜向＋前方或侧前方＋近距离 | 2～3 | 优先选择行人轨迹完整、无遮挡、距离变化明显的 clip。 |
| P0 | 两轮/三轮车邻近 | 两轮或三轮骑行＋侧方/侧前方＋同向或斜向＋近距离 | 2～3 | 覆盖一个同向并行、一个斜向接近场景。 |
| P0 | 前方静态障碍 | 锥桶或三角警示牌＋前方＋近距离 | 2～3 | 锥桶和三角牌各至少一个，展示目标类型与距离筛选。 |
| P1 | 夜雨复合场景 | 雨天＋夜晚＋前方车辆/行人/静态障碍 | 2 | 选择雨夜特征明显且目标物可辨认的 clip。 |
| P1 | 特殊车道线 | 鱼骨线、双实线、实虚组合＋车道线颜色 | 3～4 | 至少覆盖两种线型和两种颜色；核对标签值与画面一致。 |
| P1 | 收费栏杆接近 | 收费栏杆＋前方＋距离减小＋自车减速 | 2 | 展示接近过程；如使用停车/起步，仅标为候选规则。 |
| P2 | 前方障碍急刹 | 自车急刹＋前方目标物＋距离减小 | 2 | 当前急刹规则待确认，演示时标注“候选场景/规则调试中”。 |
| P2 | 跟车启停 | 前方同向车辆＋自车“停车→起步” | 2 | 当前停车、起步规则待确认，重点展示时序组合思路。 |

## tag 分布统计  $\color{#0089FF}{@王坤}$ 

1.  有多少 clip 打了标签
    
2.  打了哪些标签
    
3.  对应值的分布
    
4.  不同维度的组合
    

## 数采标签  $\color{#0089FF}{@李凯凯}$  找 $\color{#0089FF}{@叶玉兰}$ 

1.  数采界面统一用我们的标签树
    
2.  数采的标签如何映射到 clip 上
    

## 预研 

[《时空语义Scene挖掘体系\_时间-空间-时空融合（调研 ING）》](https://alidocs.dingtalk.com/i/nodes/YMyQA2dXW7DZp2eBs1PD0ob3VzlwrZgb)