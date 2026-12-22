## Context

- 需求背景见 proposal.md。渲染端模型选择机制：
  `selectCameraModel`（`packages/den/image/selectCameraModel.ts:15-24`）先查
  `customCameraModels`（扩展注册的 `CameraModelsMap`），未命中回退
  `new PinholeCameraModel(cameraInfo)`；`PinholeCameraModel`
  （`packages/den/image/PinholeCameraModel.ts`）只接受空串 / `plumb_bob` /
  `rational_polynomial`。
- `CameraInfo` 解析约定（`PinholeCameraModel`）：`fx=P[0]`、`fy=P[5]`、`cx=P[2]`、`cy=P[6]`，
  D 不足 8 元补齐；`sensorParamsCameraInfoConverter` 生成 `D=distortion[]` 原样（equidistant/mei
  均为 4 参），`xi` 在原消息有但**未进入 CameraInfo**——这是 mei 模型设计的关键约束。
- 数据侧（all.mcap）：`EQUIDISTANT` D=4（front/left/right_short），`MEI` xi=1.2077 D=4
  （rear_short），全部 fx≈1150-1900，视场宽（宽相机 1920×1536，短焦 3840×2160）。

## Goals / Non-Goals

**Goals:**

- 内置 `equidistant` 与 `mei` 模型，可投影 + 去畸变，接入现有 `selectCameraModel` 表。
- 图像面板对这 4 台相机不再报错，图像正常显示。
- 3D 坐标系切换问题用 CDP 复现，收敛根因并修复（若为渲染缺陷）。

**Non-Goals:**

- 不支持 `fisheye` / `KANNALA-BRANDT` 等其它鱼眼别名（未知模型仍走既有报错路径）。
- 不改变 `sensorParamsCameraInfoConverter` 的模型名映射（`equidistant`/`mei` 已正确生成）。
- 不做相机模型的 WebGL 前向投影加速（复用渲染管线现有纹理格点方式）。
- 不实现 mei 模型的非中心投影的标定反投影误差评估（仅保证退化场景可用）。

## Decisions

### D1: 模型实现位置与组织

新增 `packages/den/image/EquidistantCameraModel.ts`（Kannala-Brandt，D=[k1,k2,k3,k4]）与
`packages/den/image/MeiCameraModel.ts`（omni：xi + D=[k1,k2,p1,p2]），均实现
`ICameraModel`（distort / undistort / project 接口与 `PinholeCameraModel` 对齐——先确认该接口
现状，若只有 undistort 一组，以现状为准补最小实现）。
内置注册：`packages/den/image/types.ts` 的 `CameraModelsMap` 或选择入口集中注册
（搜索 Pinhole 是唯一内置时的注入点，跟随现状；确保扩展 `registerCameraModel` 仍可覆盖同名）。

理由：与 `PinholeCameraModel` 同级、无外层依赖；相比放在扩展插件里，内置不需要加载时机与插件
可用性假设。

备选：只实现一个 `OmnidirectionalCameraModel` 通过 xi=0 退化覆盖 equidistant —— 否决，
两模型数学不同（Kannala-Brandt 是中心投影鱼眼，omni 是球面反射模型），分开更清晰、单测更直接。

### D2: `xi` 参数如何进入模型

`CameraInfo` 消息无 `xi` 字段。两条路：
- (a) `sensorParamsCameraInfoConverter` 在转换时把 `xi` 编码进 D 数组（如追加到 D 末尾，
  模型按 D 长度识别）—— 改动了已产出消息内容的约定，语义隐晦；
- (b) mei 模型内置解析规则：`distortion_model="mei"` 时假定 D[0..3]=[k1,k2,p1,p2]，
  xi 从 `D` 元数据推断 —— 违反"xi 缺失时按 plumb_bob 兜底"的 spec（无法区分 xi=0 与缺参），
  且数据 D 恰好 4 参与 xi 无关，信息量不足。
- (c) 扩展 `CameraInfo` 解析（`normalizeCameraInfo` / den 类型）携带可选 `xi` 字段
  （`CameraInfo` 加 `xi?: number`，converter 填入），模型构造签名保持
  `constructor(info: CameraInfo)` 兼容 —— 改动面小、语义清晰。

选 (c)：den `CameraInfo` 类型增加可选 `xi`，`sensorParamsCameraInfoConverter.toCameraInfo`
把 `entry.xi` 落入该字段；`MeiCameraModel` 构造时 `info.xi == undefined || xi === 0` 时
退化为 plumb_bob 逻辑（满足 spec 兜底场景）。`normalizeCameraInfo`（projections.ts）透传；
其余模型/面板不受影响（可选字段向后兼容）。

### D3: clearSteps——失真模型数学口径

- equidistant：Kannala-Brandt 畸变模型 `θd = θ(1 + k1θ² + k2θ⁴ + k3θ⁶ + k4θ⁸)`，
  投影 `u = fx * x_rd + cx`（x_rd = θd/r * x_norm）。**与"equidistant 当作 fisheye 5 参
  [k1..k4, s] 工厂"区分**：内置实现只支持 4 参 D，`D.length` 非 4/0 视为无效输入抛错走既有
  错误路径。
- mei：C. Mei 全向模型（xi, k1, k2, p1, p2），投影走球面→针孔两步，反投影按通用 omni
  公式。`xi=0` 时退化为 Pinhole 行为，实现上直接复用退化分支而不是单独类。
- 数值边界：θ 接近 π 时归一化除零 → 投影返回 NaN 时渲染端现有纹理路径已容忍或需要防御；
  实现时对 `r < ε` 与 `cosθ ≤ -1/xi` 分支做守卫，单测覆盖。

### D4: 3D 坐标系问题（待 CDP 复现收敛）

候选解释（在 README known-issue 已列）：(1) 数据侧无动态 TF、全部对象锚定 vehicle →
"切换坐标系"只是静态参考系变化；(2) `CameraStateSettings.#updateFollowFrameId` 对树外帧
静默回退；(3) `getEffectiveEmbeddedTime` 时间戳替换（本数据无影响）。
复现目标：确认"切换后视角是否变化"分属 (1)/(2)/(3) 哪一类，再决定修复面：
- 若属 (2)：在回退时落 `frameNotFound` 错误并同步 `followTf` 配置为实际生效帧（或保留
  用户选择但明确提示），spec 中"提示明确"即达成；
- 若属 (1)：验收以"提示明确 + 回退可见"为准，不强行制造动态 TF；
- 若属 (3)：修 `getEffectiveEmbeddedTime` 容差/时间轴使用，回归 timeline 相关用例。

## Risks / Trade-offs

- [鱼眼投影/去畸变数值误差] → 单测用已知 K/D 数据回代验证（投影→反投影误差 < 阈值），
  无 ground truth 时至少保证不自洽 NaN。
- [`CameraInfo.xi` 可选字段侵入 den 类型] → 向后兼容（可选），`cameraInfosEqual` /
  `normalizeCameraInfo` 保持值透传即可，不影响 Pinhole 与 ImageMode 既有逻辑。
- [模型构建抛错路径变宽（D 长度校验）] → 只对 equidistant/mei 生效，未知模型仍走
  `Unrecognized distortion_model`；Pinhole 行为零变化。
- [3D 修复范围漂移] → tasks 先把 CDP 复现列为前置任务，结论产出后再细化实施项；若复现
  证明属数据特性，则缩小为非代码任务并更新 spec 备注。

## Migration Plan

- 纯增量：新增模型类 + 类型可选字段 + 注册；无数据迁移、无配置兼容问题。
- 回滚：删除注册即可回到现状（报错复现）；3D 修复按小改动单独可回滚。

## Open Questions

- `ICameraModel` 实际接口形态（distort/undistort/project 全量还是仅 undistort）需在任务中
  先读 `den/image` 现状确认——这影响实现面但不影响 spec。
- 3D 坐标系问题以 CDP 复现结论为准，复现后如与 D4 假设不符，在 tasks 阶段调整实施范围。