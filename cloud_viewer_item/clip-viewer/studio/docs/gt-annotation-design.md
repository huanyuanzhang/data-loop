# GT 真值标注可视化 · 深度设计（v17 失败处理定稿 · 设计收敛）

> 状态：**设计已收敛（v17 冻结），开发需用户明确批准**。本文档是后续所有设计迭代会话的基线。
> 创建：2026-11-27；v3 修订：非关键帧策略改「纯关键帧 2Hz 播放」（§1.5）；v4 修订（2026-11-27）：坐标系单位变换 + yaw 约定实证闭环、heading_direction 语义破解、属性类型修正、拍板「不画朝向箭头 + 共享单位几何」（§1.4 / §5）；v5 修订（2026-11-27）：三视图拍板「scissor 单 renderer + auto-fit、type1 剔除、框轴中性标签、仅选中显示/消失自动取消选中」+ uniform 上传机制实证（§6）；v6 修订（2026-11-27）：六路 2D 拍板「线框 + gtBoxEdges 全旋转 + 统一 16 段细分 + 类别色/选中高亮」+ 实测修正六路全 PINHOLE rational、draftBoxEdges 不可复用（§7）；v7 修订（2026-11-27）：关键帧播放拍板「稀疏可播 A（真实索引域 + 关键帧谓词 + 500ms 基础节拍）+ 倍速沿用 [0.5,1,1.5,3]×2Hz + 均匀 60 格序数域帧条」+ 修正主时钟 usePlayback / 图像缓存 useFramePlayer 职责拆分（§4.7）；v8 修订（2026-11-27）：性能与内存验收拍板「点云逐关键帧重载 + PCD LRU ±2 预取（不继承播放冻结）、静止 0 rAF 口径（无交互 1s 后归零、GT 主视图用 PointCloudEngine 按需范式而非 AnnotationCanvas 连续循环）、内存手动记账 + heap 辅助」+ 实测修正点云 ~10 万点/帧、相机源图 640×360、相机下载解码负载不降（§4 / §4.7 / §8 / §9）；v9 修订（2026-11-27）：细节1 UI 设计拍板「右工作台隐藏 + 对象列表入左栏 Labels tab + 六路相机单行横向滚动 + 右栏通高（三视图+属性卡）+ GT 工具栏/入口/空态/类别色」（§3.1）；v10 修订（2026-11-29）：细节2 路由改造影响拍板「A1 单 catch-all + useLocation 内部零 remount / B1 沿用 wujie sync=true / C1 接受默认后退语义」+ 路由扩展性「兄弟路由隔离新壳层、MainLayout 下沉、壳层常驻作用域=viewer family」+ 路由回归清单（§3.2 / §3.3）；v11 修订（2026-11-29）：路由范式 A1→A2 升级（用户预期 viewer family 内将增多个中央视图）——createHashRouter + pathless layout route + Outlet/useOutletContext，CameraStage 留常驻壳层保 video 恒等，中央视图=child route 可扩展；跨壳层往返 E1 接受重建（§3.4）；v12 修订（2026-11-29）：H1 内存预算矛盾修正（GT 增量目标 <10MB→~20MB 上限，分项≈16MB 占相机基线<2%，PCD 口径改 M5 实测 geometry bytes）+ M5 PCD 缓存定稿（新建 GtPcdLoader.ts、存解析数据非原始字节、MultiPointCloudViewer 零改动）+ M6 预取窗口 vs 容量显式化（容量≥窗口，JSON 20 / PCD=窗口5，>2 步回退重载接受）（§0 / §3 / §4 / §8 / §9）；v13 修订（2026-11-29）：H2 拾取外扩补偿定稿（方案 A：pick Mesh 仍共享单位几何 + 仍为 scale=lwh Group 子节点，绝对 0.15m 边距经 pickMesh 局部 scale=(lwh+0.3)/lwh 逐轴补偿实现；澄清「照抄 EmObstaclesLayer.pick」仅指射线遍历/parent 链段，几何构造不照抄——参考是逐框几何烘焙边距 + Group scale=1，范式不同）（§5）；v14 修订（2026-11-29）：M1 GT 标注版本切换行为定稿（①currentFrame 重吸附新域最近关键帧不归零 ②selectedId 清空 ③PCD/相机 LRU 保留、仅 JSON LRU 清空+版本号 ref bump ④播放暂停；kfIndices 重算 + GtBoxLayer 全量重建不做跨版本 id diff）+ §8「版本」消歧为标准化版本（§4.8 / §8）；v15 修订（2026-11-29）：M2 状态投递架构拍板 B（Zustand v5 取代 god-ctx，17–26 props/组件坏味道根治）——①干净迁移 store 唯一事实源、usePlayback/useFramePlayer/useAnnotation 退化为行为引擎 ②每实例 store+Provider ③逐 slice 渐进；领域 slice 划分、Outlet ctx 取消、selector 窄订阅；§9 加 M0 迁移里程碑（§3.4 / §9）；v16 修订（2026-11-29）：M3 renderer 生命周期拍板（D1-A 全 dispose 补 forceContextLoss 真归还 context / D2 GT 主引擎 GtAnnotationView mount 新建、unmount dispose / D3 三视图 renderer 常驻 GT mount、无选中隐藏不渲染避 context churn / D4 共享几何/材质所有权归主引擎、卸载先三视图后主引擎）+ context 预算普通≤1/GT=2、峰值2不累积（§6 / §8 / §9）；v17 修订（2026-11-29）：M4 GT 失败处理拍板（F1 目录级空态区分无数据vs可重试 / F2 帧级网络重试1次损坏0次 / F3 聚合节流 toast / F4 逐帧 try/catch 隔离）+ selectedId 残留措辞同步 store.gt + **设计收敛冻结进入开发**（§4.9 / §3.1 / §0 / §9）。需求：在 clip 点云上展示标注真值（GT）长方体 + 框上标注值 + 点击框看包裹点云三视图 + 六路相机 2D 矩形 + 性能优先。
> 参考项目：/Users/deepway/workshop/gitcode/xtreme1（frontend/pc-tool，引擎 packages/pc-render，业务 packages/pc-editor）。

## 0. 用户已拍板决策（勿再询问）

| 决策点 | 结论 |
|---|---|
| 非关键帧策略 | **纯关键帧 2Hz 播放（v3 修订）**：GT 模式只播放 60 个关键帧（索引 1,6,...,296），非关键帧不进入播放域；零错位、纯原始 GT。最近邻保持已否决：逐帧自车系下实测错位典型 0.78m / 最坏 2.93m（§1.5）；平滑预览（10fps+插值）为保留项 |
| 页面形态 | **壳层常驻 + 路由驱动中央视图**：点按钮跳转新路由，左侧目录树（数据源输入/BOS/文件树）不变，中央内容区切换为标注页面；底部帧条组件常驻、刻度域随路由切换（GT 模式 60 关键帧刻度） |
| 框上标签 | **类别 + 跟踪 ID**（如「#12 轿车」），完整属性在选中后右侧属性卡展示 |
| 校验数据 | 本地 clip 根目录：`/Users/deepway/Downloads/error_cache/ground_truth`（含 clip_slice_manifest.json；GT 与 `Downloads/gt` 同份，60 文件清单逐项一致，已 diff 核实） |
| 播放能力 | 复用既有播放链路不新建：**主时钟 usePlayback**（步进/节拍/门控）+ **图像缓存 useFramePlayer**（分区 LRU，零改动）；GT 模式帧条 60 格、双帧号、±1 关键帧步进 |
| 时钟帧域机制 | **A 稀疏可播（v7）**：时钟仍在真实索引域（totalFrames=300），isFramePlayable 加「是关键帧」谓词 + 基础节拍参数化 500ms（2Hz），复用现有「逐 +1 跳过不可播帧」循环自动 1→6→…→296；currentFrameIndex 恒落关键帧，点云/相机/GT/缓存零改动，退出保留索引天然成立。否决 B 稠密序数域（双索引翻译层、与壳层状态零丢失冲突）（§4.7） |
| GT 倍速档位 | **沿用现有 [0.5,1,1.5,3]（v7）**：× 2Hz 基础 = 有效 1/2/3/6 Hz；6Hz 仍纯关键帧零错位，解码负载回升接近普通模式（接受） |
| 帧条刻度排布 | **均匀 60 格序数域（v7）**：喂 PlaybackBar totalFrames=60/currentFrame=序数 k，onSeek(k) 映射回真实索引 kfIndices[k]；鱼眼刻度尺零结构改动，首尾无留白（§4.7） |
| 路由形态 | HashRouter（技术决策：wujie 嵌入态友好、部署零改动） |
| 页面性质 | 只读查看器，本期不做编辑 |
| 朝向箭头 | **不画**（v4）：yaw 车头语义对 heading=1 对向车不可靠（实测位移与 yaw 反向），中心对称盒 yaw+180 渲染相同；heading_direction 放属性卡（§1.4） |
| 盒几何 | **共享单位立方体**（v4）：棱边/面/拾取盒全局共享，每框 Group scale=lwh；偏离现有逐框新建范式但更省内存、dispose 更简 |
| 三视图架构 | **1 额外 renderer + scissor 三视口 + auto-fit**（v5）：全应用 2 context、无逐视图手动 zoom/pan；备选 3 独立 renderer 仅未来要手动 zoom 时升级 |
| 三视图框内点 | **type=1 剔除只留框内**（v5）+ near=0/far=框深度 slab；主视图选中高亮另用 type=0 染色，互不串扰 |
| 三视图轴向 | **框轴对齐 + 中性轴向标签**（v5，顶/正+x/侧+y），不语义车头，与「不画朝向箭头」一致 |
| 三视图可见性/消失 | **仅选中才显示、无选中隐藏；播放中下一帧无此 ID 自动取消选中**（v5）；不冻结陈旧帧、不禁止播放 |
| 2D 形态 | **3D 线框**（v6）：12 棱边投影，保留姿态、与 3D 盒一致；非轴对齐外接矩形（需求措辞「矩形」按盒轮廓理解） |
| 2D 棱边生成 | **新建 gtBoxEdges 全旋转**（v6）：中心锚定 + yaw/pitch/roll，与 GtBoxLayer 同约定；不复用 draftBoxEdges（底面+仅 yaw），实测仅 yaw 最坏 18px 偏差且与 3D 不一致（§7.1） |
| 2D 棱边细分 | **统一 16 段**（v6）：实测六路全 PINHOLE rational，wide 路直线近似最坏 22.5px；N=16 最坏 ≤1.6px，~15k 投影/帧 ≪1ms（§7.1） |
| 2D 配色 | **类别色 + 选中高亮**（v6）：与 3D 色表一致，小扩展 CameraCell/drawAnnotationPolylines 逐线颜色；默认仅选中 + 全部框开关 |
| 点云播放加载 | **逐关键帧重载 + PCD LRU ±2 预取（v8）**：GT 播放点云必须随关键帧更新（框点同帧零错位），不继承现有 frozenLidarUrlsRef 播放冻结；PCD 无现成缓存，新建 PCD LRU（模块/粒度/容量见 M5/M6 行），与 GT JSON 同构（§4 / §8） |
| PCD 缓存模块/粒度 | **GtPcdLoader + 存解析数据（v12/M5）**：新建 gt/GtPcdLoader.ts（与 GtFrameLoader 对称，管 URL 推导+LRU+预取+版本号ref/cancelled），普通模式 MultiPointCloudViewer 零改动；LRU 存解析后 {position,intensity} Float32Array（命中零解析），非原始字节；内存按 typed-array 实测（关联 H1）（§3 目录 / §4） |
| 预取窗口 vs LRU 容量 | **容量≥窗口、按成本定（v12/M6）**：窗口=±2 关键帧=5 帧；JSON 廉价→容量 20（远距回退友好）；PCD 昂贵→容量=窗口 5，>2 步回退重载为接受行为（放大容量改善 scrub 为保留项）（§4） |
| 静止 0 rAF 口径 | **无交互 1s 后 rAF=0（v8）**：容忍 OrbitControls damping 衰减尾迹；GT 主 3D 用 PointCloudEngine 一次性 requestRender 范式，禁用 AnnotationCanvas 连续 60fps 循环；播放中允许 1 个 usePlayback 时钟 rAF（§8） |
| 内存验收口径 | **手动记账 + heap 辅助（v8，v12/H1 修正）**：ImageBitmap 数×分辨率×4 + geometry bytes 为主，performance.memory.usedJSHeapSize 辅助（ImageBitmap 属外部/GPU 内存，heap 漏算）；主导内存=相机缓存（沿用普通模式），**GT 增量上限 ~20MB（估算≈16MB，占基线<2%；原 <10MB 与分项矛盾已废）**，PCD 按 M5 实测 geometry bytes 校准（§8） |
| GT 右工作台 | **隐藏（v9）**：GT 态 WorkbenchPanel 收起（保持挂载、宽度归零不丢状态），中央多拿 ~350px 宽；ViewerLayout 加「强制右收起」prop（类比 focusMode 仅右栏）（§3.1） |
| GT 对象列表 | **左栏 Labels tab（v9）**：GT 态左栏第二 tab 由 Topics 改 Labels，内容=当前关键帧 GT 对象列表（#id+类别色点+类别名，点击行=选中）；复用 FileTree SegmentedControl tab 机制；selectedId 入 store.gt 共享（v15/M2，§3.1） |
| GT 相机带 | **单行横向滚动（v9）**：六路 flex 单行 overflow-x:auto，格宽 ~290px（16:9），带高 ~195px，把高度让给点云；同屏 ~4 路、手动滚动，自动滚到含框相机为保留项（§3.1） |
| GT 右栏 | **通高（v9）**：三视图(~350px)+属性卡(~350px) 从上贯到下，相机带只垫主 3D 下方左半区；三视图每视口 ~115px（§3.1） |
| GT 工具栏/入口 | **GT 态隐藏 ViewTabs + 返回按钮 + 关键帧 Pager；普通态 ViewTabs 旁「GT 标注」入口（v9）**；GT 视图内 title 条=版本选择+显隐开关+对象计数（§3.1） |
| 路由挂载方式 | **A2 layout route + Outlet（v11 升级，原 v10 A1）**：createHashRouter + pathless layout route `element={<ViewerShell/>}` + children（index→NormalWorkspace、gt→GtAnnotationView，未来中央视图=加 child）；ViewerPage 为 layout element 常驻零 remount，中央视图 selector 读 zustand store（v15/M2，Outlet ctx 取消）。**CameraStage 留常驻壳层（非 Outlet child）保 video 恒等**。升级理由：用户预期 viewer family 内将增多个中央视图，A1 内部 switch 会膨胀成 god component（§3.4） |
| wujie sync 取舍 | **B1 沿用 sync=true（v10）**：刷新可恢复 GT 路由（syncUrlToIframe 冷启动还原）、宿主 replaceState 不触发 vue-router 重建无闪烁、与其他 React Router 子应用同范式；代价宿主 URL 多 `clip-viewer` query（接受）。否决 B2 关 sync（刷新丢 GT 路由）（§3.2） |
| 浏览器后退语义 | **C1 接受 wujie 默认（v10）**：sync 用 replaceState 不产生宿主历史条目 → 后退离开子应用回宿主上一页；应用内「返回」按钮（v9）承担回普通视图。否决 C2 pushState 同步（污染宿主历史、与宿主路由冲突）（§3.2） |
| 路由扩展性 | **兄弟路由隔离新壳层 + family 内 child 扩展（v11）**：「壳层常驻」作用域=共享壳层的 viewer family，非全应用；全新壳层页面走兄弟路由 `{ path:'/newpage', element:<NewPage/> }`，离开 family 时 ViewerPage 卸载是预期；family 内新中央视图=加 child route（不动壳层）；MainLayout 下沉各壳层、鉴权门禁/entrySource 留 App 层；跨壳层往返 **E1 接受重建**（耐久态提升 store 按需再做）（§3.3 / §3.4） |

## 1. GT 数据契约（60 个真实文件全量实测 + clip 索引交叉验证）

### 1.1 文件布局
```
{clipRoot}/gt/three_d_fusion/{日期YYYYMMDD}/{序号:06d}_{时间戳ns}.json
```
- **GT 位于 clip 根目录级，与 `clip_standardization/` 平级**（不在标准化版本目录内部）。实测 clip 根 = `/Users/deepway/Downloads/error_cache/ground_truth`，含 `clip_slice_manifest.json / clip_standardization / gt / raw_segment / viewer`；标准化版本 = `clip_standardization/20261027214041649`，300 帧（0-based 0..299），10fps
- 应用现有约定即「clip 根 = 含 clip_standardization/ 的目录」（fetchVersions(clipRoot)，api.ts L113）→ GT 目录发现直接复用现有 clipRoot 状态，本地/BOS 同构（BOS 侧 clip_path 即 manifest 的 clip_path）
- GT：60 个关键帧，序号 1→296、间隔恒 5（2Hz）；每帧约 25 对象（共 1526 框），单文件 ≈25KB，全量 ≈1.5MB
- 日期目录 = 标注版本，可能多个；默认取最新，工具栏可切换（实测仅 `20261125` 单版本）

### 1.2 JSON 结构
```jsonc
{
  "version": "1.0", "annotation_version": "v2.6.6",
  "objects": [{
    "version": 1,
    "objects_2d": [],                    // 实测 1526/1526 全空 → 2D 框必须 3D 投影
    "objects_3d": [{                     // 实测全部单传感器单框
      "sensor_name": "front_long_lidar",
      "box": {
        "xyz_m": [x, y, z],              // 盒中心（全 clip 盒底 z−h/2 均值 0.154m ≈ 地面）
        "lwh_m": [l, w, h],
        "ypr_deg": [yaw, pitch, roll]    // 角度制；yaw ±180，pitch [-1.17,1.47]° / roll [-3.31,3.69]°，普遍非零
      },
      "truncation": 0, "occluded": 0,
      "class_score": 0, "confidence_score": 0   // 实测有 0，非恒 1
    }],
    "tracking_info": { "version": "1.0.0", "id": "1" },  // 跨帧跟踪键（增量更新依据）
    "class_name": "car",                 // car/trailer/freight_hauler/light_truck
    "attributes": {                      // 实测全为 int 0/1（非 bool/string），属性卡中文化
      "version": "1.0.0",
      "heading_direction": 0,            // 分类整数：0=同向 1=反向 2=左横穿 3=右横穿（§1.4）
      "is_door_open": 0, "is_same_lane": 1, "is_moving": 0,
      "leader_car": 0,                   // 仅 trailer 类有
      "is_police_vehicle": 0,            // 部分对象有
      "is_municipal_vehicle": 0          // 仅 light_truck 有
    }
  }]
}
```

### 1.3 帧对齐（已实证，关键结论）
- **GT 文件名时间戳 == front_long_lidar 的 frame_id，60/60 精确命中**；与 left/right_lidar、相机索引 0 命中
- **GT 文件序号 == front_long_lidar 0-based 帧索引**（实测 (1,1),(6,6),(11,11)…；序号 000001 对应索引 1，即 GT 序号是 0-based 索引值，不是 1-based 展示帧号）
- 对齐实现：以 `datasetIndex.frames[].timestamp`（主时间轴 = front_long_lidar）精确匹配为主，文件名序号交叉校验；clip 首尾无关键帧覆盖的帧（0、297-299）直接排除在 GT 播放域外（v3）
- 帧号映射（v3）：关键帧序数（1..60）↔ 原帧索引（0-based，= 文件名序号）↔ 展示帧号（1-based）；GT 模式帧条双显示「关键帧 k/60 · 帧 n」（n = 索引+1，沿用现有 1-based 展示约定）

### 1.4 坐标系与旋转（v4 实证闭环，旋转序 M1 目视终验）

**坐标系三层核对（单位变换成立）**：
- GT 数据系：calib.json front_long_lidar 外参 x=6.043m、z=3.197m（车顶）；全 clip 盒底 z−h/2 均值 0.154m（p5 -0.32 / p95 0.88）≈ 地面 → GT 在自车系 z-up（若在雷达系地面应 z≈−3.2）
- 点云系：PointCloudEngine.loadPCD 无任何坐标变换，对齐点云原样渲染；GT 标注在对齐点云（annotation_10hz）上完成 → 同系 by construction；sensor_name 仅记录主传感器
- 引擎世界系：camera.up=(0,0,1)、GridHelper 旋到 XY 平面、AnnotationCanvas REP-103 注释（+x 前 / +y 左 / +z 上）
- 结论：GT 盒以单位变换直接挂 annotateGroup 渲染；M1 叠盒目视终验，偏差挂可配置 GtFrameTransform 兜底

**旋转约定（yaw 已实证）**：
- ypr_deg→弧度，R = Rz(yaw)·Ry(pitch)·Rx(roll) → three.js Euler(roll, pitch, yaw, 'ZYX')
- yaw 实证：静止物体 Kabsch 拟合扣除自车运动（自车 p50 3.32m/s、yaw 角速度 p50 1.07°/s）后，运动物体位移方向与 yaw 模 180° 误差 p50 7°（75% <15°）→ yaw 从 +x 逆时针、z-up 成立
- pitch/roll 普遍非零（70.8% / 85.6%，幅值 ≤3.7°）→ 旋转序对多数框有影响但角点偏差 <0.1m；M1 用高 roll 样本（3.69°）目视终验旋转序
- **车头/车尾歧义**：heading=1 物体 yaw 与行进方向系统性相反（模 360° p90 166.6°），但中心对称长方体绕 z 转 180° 占据相同空间 → yaw 与 yaw+180 盒体渲染一致，歧义不影响盒体、仅影响朝向箭头（已决策不画，§0）

**heading_direction 语义（实测破解，int 分类）**：

| 值 | n | yaw 特征 | 含义 |
|---|---|---|---|
| 0 | 971 | 100% \|yaw\|<45° | 同向（车头 +x） |
| 1 | 510 | 92% \|\|yaw\|-180\|<45° | 反向/对向（车头 -x） |
| 2 | 37 | yaw≈+90° | 左横穿（+y） |
| 3 | 8 | yaw≈-90° | 右横穿（-y） |

### 1.5 非关键帧策略实测依据（v3 修订依据，ground_truth clip 全量统计）
- **坐标系为逐帧自车系**：is_moving=False 的对象相邻关键帧（0.5s）同 ID 位移 0.19~3.27m，1s 间隔位移约翻倍（id18：3.27m→6.70m）→ GT 与 label_10hz 点云均随自车坐标系运动；非关键帧「借框」必然与点云空间错位（不只是跳变）
- **相对运动速度分布**（60 关键帧 1443 对同 ID 位移）：p50=2.77、p90=7.82、p99=11.93、max=14.63 m/s → 最近邻错位典型 0.78m（0.1s×p90）、最坏 2.93m（0.2s×max，≈轿车长度 2/3）
- **跟踪稳定性**：相邻关键帧 ID 重合率均值 94%（min 84%），每对最多新增/消失 4 个 ID，全 clip 累计 63 ID → 线性插值可行（恒速残差 = 加速度×T²/8 ≈ 厘米级），但本期采用更纯粹的关键帧播放，插值留作保留项
- **结论**：纯关键帧 2Hz 播放——零错位、纯原始 GT、点云/相机解码负载降至约 1/5；代价为 2fps 幻灯片式顿挫，用户已确认接受
- **附带修正**：原「等距取较早帧」规则永不触发（关键帧间隔 5 为奇数，整数帧索引不可能等距），已随最近邻策略一并删除

## 2. 可复用能力清单（调研已核实）

| 能力 | 位置（cloud_viewer/src 下） | 复用方式 |
|---|---|---|
| 点云引擎（xtreme1 pc-render 精简移植） | engine/PointCloudEngine.ts | 主 3D 基座；按需渲染 requestRender；addObject/selectObject 是空壳 TODO |
| **OBB 框内点染色/剔除 shader** | engine/PointsMaterial.ts L86-L219（boxInfo/isInBox，type0 染色/type1 剔除） | **三视图核心**，xtreme1 同款机制已随引擎保留 |
| 3D→2D 投影 | utils/projection.ts：projectPolylineToCamera(L404)，近平面 0.3 裁剪 + Liang-Barsky(L498)，PINHOLE rational + EQUIDISTANT KB；**draftBoxEdges(L573) 是底面+仅 yaw 草稿生成器，GT 需新建 gtBoxEdges（v6）** | 六路 2D 框投影裁剪复用；棱边生成新建（§7） |
| 相机叠画 | media/CameraCell.tsx（annotationLines L264）+ utils/canvasDraw.ts drawAnnotationPolylines(L260) | 同一 canvas 叠画、contain 变换 + native 折算 + 图片区裁剪；逐线颜色需小扩展（v6） |
| 盒体渲染 + 放大拾取 | QuickAnnotateView/AnnotationCanvas.tsx createBoxGroup(L191)；layers/instances/EmObstaclesLayer.ts pick(L181)/pickGeo(L334) | GT 框与点击拾取范式 |
| 文字标签 Sprite | AnnotationCanvas makeLabelSprite(L95)；obstacleSubTypes getTypeLabelMaterial(L220) | 框上标签，纹理缓存范式 |
| 多相机播放器 | hooks/useFramePlayer.ts（入参 source/index，与页面解耦；主相机 LRU300/次 100、BIMG 批量、水位门控） | 原样复用，不新建 |
| BOS gt/ STS 直连 | services/annotationBosApi.ts bosRequest(L188)（STS 整目录权限覆盖 gt/） | BOS 源 GT 读取，Java 后端零改动 |
| 本地文件读取 | services/api.ts fetchTree(L550)/buildFileUrl(L562) | 本地源 GT 读取 |
| react-router-dom@7 | package.json 已装、全 src 未启用 | 新路由直接启用 |
| 六路相机清单 | QuickAnnotateView/stripCameras.ts L21 | GT 视图相机条 |
| 标定 CameraInfo | /clips/index 组装（api.ts L334），fx/fy/cx/cy + distortion + ypr 外参 + cameraModel | 2D 投影输入，链路不动 |

**缺口**：① GT 逐帧加载/对齐层；② GtBoxLayer；③ 三视图（引擎仅透视+单正交俯视）；④ 路由骨架；⑤ gtBoxEdges 全旋转棱边生成 + 16 段细分（v6，§7）；⑥ CameraCell 逐线颜色小扩展（v6）。

**xtreme1 借鉴要点（源码核实）**：
- 三视图 = renderView/SideRenderView.ts：共享 scene/点云 + 每视图独立 OrthographicCamera；相机位姿 = box.matrixWorld × 轴偏移，up 经框矩阵变换（视图随框 yaw 对齐）；far=投影深度；框内点判定走 shader boxInfo（inverse(box.matrixWorld) + isInBox），**不做 CPU 点提取**
- 框 = objects/Box.ts：共享单位立方体几何（12 棱边+朝向箭头），scale=size/position=center/rotation=Euler；拾取 = 射线逆变换到局部 intersectsBox
- 标签 = action/LabelAction.ts：屏幕空间 2D canvas 投影写字（本项目改用已成熟的 Sprite 范式）
- 2D 框 = Image2DRenderView.ts + utils reformProjectPoints：8 角点分前后组、near 平面裁剪 12 棱边再投影；**无畸变处理**（本项目 rational + KB 双模型且 16 段细分，优于参考）
- xtreme1 不存在：点云 LOD/八叉树/worker 解码/GPU picking（本项目同规模无需）

## 3. 路由与页面架构（v2 核心）

**createHashRouter + layout route 壳层常驻（A2，v11）**：ViewerPage 为 pathless layout route 的 element，family 内所有 child 路由共享同一实例，中央视图经 Outlet 切换。

```
App（鉴权门禁 UnauthenticatedView + parseEntrySource，覆盖所有路由）
└── RouterProvider router={createHashRouter([
      { path:'/newpage', element:<NewPage/> },            // 未来新壳层（兄弟路由，§3.3）
      { element:<ViewerShell/>,                            // pathless layout route（壳层常驻）
        children:[
          { index:true, element:<NormalWorkspace/> },      // /   现有四视图（viewMode 内分支）
          { path:'gt',  element:<GtAnnotationView/> },     // /gt
          // 未来中央视图 = 加 child，不动壳层
        ] },
    ])}
    ViewerShell = MainLayout（wujie 头部隐藏逻辑不变）+ ViewerPage(entrySource)
    ViewerPage（layout element，常驻零 remount，全部 useState 存活）
    ├── 左侧栏：数据源输入/BOS/文件目录树/标定 —— 不动（GT 态第二 tab→Labels）
    ├── 中央内容区 = CameraStage wrapper（常驻壳层，非 Outlet）+ <Outlet/>（子视图 selector 读 store）
    │     CameraStage display:none = isGt || viewMode∈{quick,point}（跨 viewMode/路由不卸载）
    │     Outlet child：/ → NormalWorkspace（viewMode 分支）；/gt → GtAnnotationView
    └── 底部帧条：组件常驻；GT 模式切关键帧域（60 格/双帧号/±1 关键帧步进），普通模式 300 帧域
```

- 工具栏新增「GT 标注」按钮 → navigate('/gt')；GT 视图「返回」→ navigate('/')
- ViewerPage（layout element）不卸载 → source/datasetIndex/currentFrameIndex/播放缓存零丢失；中央视图 selector 读 zustand store（v15/M2，Outlet ctx 取消，每实例 store+Provider）
- 左侧切 clip/切文件 → 状态自动流入 GT 视图（与 QuickAnnotateView 同一 props 契约）
- 帧条域适配（v7）：路由决定帧域（普通 300 帧 / GT 60 关键帧）。**主时钟 usePlayback 走稀疏可播（真实索引域 + 关键帧谓词 + 500ms 基础节拍）**，图像缓存 useFramePlayer 零改动；帧条 UI 喂序数域（60 格），onSeek 序数→真实索引映射。进入 GT 当前帧吸附最近关键帧、退出保留索引，由 ViewerPage currentFrameIndex 统一处理（详见 §4.7）
- URL 可分享：`https://host/?src=...&raw=...#/gt`；入口参数继续留 window.location.search，parseEntrySource 零改动
- 鉴权兜底（UnauthenticatedView）留在 App 层共享

### 中央视图布局（v9 定稿）
```
GT 中央白卡（左目录树/底部帧条/顶部工具栏 壳层不变）
┌──────────────────────────────────────────────────────────────────┐
│ GT title条: [标注版本▾] [GT框✓][标签✓][全部2D✓]   25对象·关键帧k/60 │ ~36px
├────────────────────────────────────────────────┬─────────────────┤
│                                                │ 三视图(顶/正/侧) │
│   主 3D 点云 + GT框 + 标签（高度最大化）          │  ~350px         │
│                                                ├─────────────────┤
│                                                │ 属性卡          │
│                                                │  类别/ID/属性   │
├────────────────────────────────────────────────┤  ~350px         │
│ 六路相机 单行横向滚动 ←→                         │                 │
│ [FL-LONG][FL-WIDE][LF-WIDE][RF-WIDE][LR][RR]   │                 │
└────────────────────────────────────────────────┴─────────────────┘
左栏 GT 态：资源文件 / Labels（对象列表，点击行=选中）
```

### 3.1 GT 页面 UI 设计（v9 细节1 拍板）

**布局骨架**：GT 视图套 `.quick-annotate-view` 白卡范式（title 条 + 主体 grid + 底部），注入 `viz-workspace`。主体 grid 两列：左 = 主 3D（上）+ 六路相机带（下，单行横滚），右 = 通高右栏（三视图 + 属性卡）。右栏宽 ~340px（可拖 280–440，复用 Resizer）；主 3D 与相机带间横向分隔可拖（默认 ~60:40，相机带 ~195px）。

**右工作台隐藏**：GT 态 WorkbenchPanel 收起（保持挂载、宽度归零，不丢内部状态），中央多拿 ~350px 宽。ViewerLayout 加「强制右收起」prop（类比 focusMode 但仅右栏），GT 路由激活时置位。

**对象列表入左栏 Labels tab**：GT 态左栏 FileTree 第二 tab 由「Topics」改「Labels」（ResourceTab 扩 'labels'），内容 = 当前关键帧 GT 对象列表（~25 行：#id + 类别色点 + 类别名，选中行高亮，点击行 = 选中）。复用现有 SegmentedControl tab 机制 + 刷新分发（Labels 刷新 = 重拉当前帧 GT）。GtObjectList 由 ViewerPage 注入 DataSidebar（类比 topicContent）。**selectedId 入 store.gt（v15/M2）**：左栏列表与中央三视图/2D/属性卡 selector 订阅同一选中态。

**六路相机带单行横滚**：flex 单行 + overflow-x:auto，格宽 ~290px（16:9 画面 ~290×163 + 标题条 ~24px），带高 ~195px；6 格总宽 ~1780px > 中央宽 → 横向滚动，把高度让给点云。复用 CameraCell（固定 6 路、无添加/移除）。同屏仅 ~4 路，选中物体 2D 框需滑动看全六路；本期手动滚动，「选中后自动滚到首个含框相机」为保留项（需逐路可见性判定）。

**右栏通高**：三视图 ~350px（每视口 ~115px）+ 属性卡 ~350px，从上贯到下；相机带只垫主 3D 下方左半区，不截短右栏。

**顶部工具栏**：GT 态隐藏 ViewTabs，左 = [返回普通视图] + Pager（关键帧域 ±1），右 = 沉浸按钮；「返回」→ navigate('/')。普通态 ViewTabs 旁加「GT 标注」入口按钮 → navigate('/gt')（无 GT 数据也可进，视图内显空态）。GT 视图内 title 条 = 标注版本（日期目录）选择 + GT框/标签/全部2D 显隐开关 + 对象计数。

**类别色表（深色底区分度）**：car #4da3ff / trailer #ffb020 / freight_hauler #ff6b6b / light_truck #3ddc97；选中 = 提亮加粗。框标签 Sprite `#id 类别中文`（§5）。

**空态/loading**：无 GT 目录/0 文件 → 横幅「该 clip 无 GT 标注数据」+ 返回；首次 LIST 网络失败 → 「GT 目录加载失败」+ 重试（v17/M4 区分，§4.9）；无选中 → 三视图占位「点击长方体查看三视图」、属性卡占位；缺图 → 沿用 CameraCell「加载中」；点云独立加载不入播放门控（§4.7）。

**帧条 GT 文本（v7 已定，落位确认）**：TimelineBar time-sub 显示「关键帧 k/60 · 帧 n · 2Hz · 倍速」，PlaybackBar tooltip 双帧号；±1 步进 = 序数 ±1（真实 ±5）。

### 目录结构规划
```
src/pages/GtAnnotationPage/          # 中央视图组件族（被 ViewerPage 中央分支挂载）
├── index.tsx                        # GtAnnotationView：布局 + 选中态/显隐态编排
├── gt/
│   ├── gtTypes.ts                   # GT JSON TS 镜像类型
│   ├── GtFrameLoader.ts             # 日期目录发现 + 逐帧 JSON 拉取 + LRU + 预取
│   ├── GtPcdLoader.ts               # 逐关键帧 PCD URL 推导 + 解析数据 LRU（容量=窗口5）+ ±2 预取 + 竞态防护（v12/M5）
│   ├── GtFrameAligner.ts            # ts→帧精确对齐 + 关键帧序列/帧号映射
│   └── GtBoxLayer.ts                # 框渲染/标签/拾取/增量更新
├── components/
│   ├── GtThreeViewPanel.tsx         # 三视图（独立 renderer + scissor 三视口）
│   ├── GtCameraGrid.tsx             # 六路相机单行横滚 + 2D 框叠画（v9）
│   ├── GtObjectList.tsx             # 对象列表（注入左栏 Labels tab，v9）
│   ├── GtPropertyCard.tsx           # 选中对象属性卡（右栏，v9）
│   └── GtToolbar.tsx                # GT title条：版本选择/显隐开关/对象计数（v9）
└── hooks/useGtFrame.ts              # 当前关键帧 GT 供给 + 关键帧序数↔原帧索引映射
```

### 3.2 路由改造对当前功能的影响（v10 细节2 拍板）

**证据三层**：子应用全 src 无 hash/history/router 存量（纯增量）；宿主 adc-portal-admin 用 createWebHistory（history 模式）、MicroAppHost 把宿主 route.fullPath 的 query 后缀拼进子应用 URL（src/raw/frame_sid 由此流入）、WujieView 传 **sync=true**；wujie 2.0.2 sync.js：syncUrlToWindow 把子应用 pathname+search+hash 写进宿主 query `?clip-viewer=...`（宿主 replaceState），syncUrlToIframe 冷启动读该 query 还原 iframe location，且 sync 在脚本执行前完成（sandbox.js）。

**逐功能影响判定**：

| 现有功能 | 影响 | 依据 |
|---|---|---|
| 四视图 quick/grid/main/point | 零影响 | `/` 分支原样；viewMode 是页面态非路由态 |
| CameraStage 常驻 tile / video 恒等 | 零影响（有前提） | GT 分支须与 quick/point 一样让 CameraStage `display:none` 保持挂载，不替换整个 workspace fragment |
| 入口参数 src/raw/frame_sid | 零影响 | HashRouter 只动 hash 不动 search；wujie 冷启动 sync 在 parseEntrySource 前还原 search |
| 播放状态 / 帧域 | 零影响 | usePlayback/useFramePlayer 页面级，路由不重置；GT 帧域由 isGt 驱动（v7） |
| Space/Q/E 热键、Esc 退沉浸 | 零影响 | window 监听路由无关；GT 下空格控播放、Q/E 切 clip |
| 左栏 Tab | 可控 | isGt 覆盖第二 tab 为 Labels；viewMode 不变，退出自动恢复 Topics |
| 鉴权兜底 | 零影响 | 门禁在 App 层、路由之上，覆盖 /gt 与未来新路由 |
| wujie 头部隐藏 / MainLayout 尺寸 | 零影响 | isInWujie 判断与路由正交 |

**关键交互链（HashRouter × sync=true）**：
1. navigate('/gt') → HashRouter pushState → iframe hash='#/gt' → syncUrlToWindow → 宿主 URL 追加 `?clip-viewer=...`。
2. 宿主用 replaceState，vue-router 不响应（无 popstate）→ microAppUrl computed 不变 → WujieView 不重建、无闪烁。
3. 浏览器刷新：宿主解析含 clip-viewer 的 fullPath → MicroAppHost 拼进子应用初始 URL（瞬时嵌套参数）→ syncUrlToIframe 在脚本执行前用 getSyncUrl 还原 iframe 为 `/?src=...&raw=...#/gt`（丢弃嵌套参数）→ parseEntrySource 读干净 search、GT 路由恢复。（依赖 wujie 内部时序，回归测试兜底）
4. 浏览器后退：sync 用 replaceState 不产生宿主历史条目 → 后退离开子应用回宿主上一页（C1 接受，应用内「返回」承担回退）。

**拍板**：A1 单 catch-all + useLocation 内部零 remount；B1 沿用 sync=true；C1 接受默认后退语义（详见 §0）。

**路由回归测试清单**：
- [ ] 独立态 `?src=...&raw=...#/gt` 冷启动 → GT 视图 + 入口帧跳转 frame_sid 生效
- [ ] 嵌入态宿主带 src/raw 进入 → 子应用 parseEntrySource 正确（无嵌套 clip-viewer 污染）
- [ ] `/`↔`/gt` 往返 → ViewerPage 不卸载（React DevTools 实例恒等）、播放缓存/当前帧/左栏状态零丢失
- [ ] GT 态 CameraStage 仍挂载（display:none）、tile video 元素恒等不重建
- [ ] 嵌入态 GT 路由下浏览器刷新 → syncUrlToIframe 恢复 #/gt + search 干净
- [ ] 嵌入态 navigate('/gt') → 宿主 URL 追加 clip-viewer query 但 WujieView 不重建（无闪烁）
- [ ] 鉴权失效 → UnauthenticatedView 覆盖 /gt
- [ ] Space/Q/E/Esc 在 GT 态行为与普通态一致

### 3.3 路由扩展性：全新壳层页面（v11）

**概念修正**：「壳层常驻」作用域 = **共享壳层的 viewer family**，非全应用。未来「左侧目录树等全换新组件」的页面 = 不同壳层 = 不同路由子树；离开 viewer family 时 ViewerPage 卸载是**正确且预期**（新页面不复用 viewer 状态）。

**方案（兄弟逃生口 + family 内 child 扩展）**：
- 兄弟路由 `{ path:'/newpage', element:<NewPage/> }` 与 viewer layout route 并列；React Router 静态段优先匹配，无冲突。
- **family 内新中央视图 = 加 child route**（如 `{ path:'gt/compare', element:<GtCompareView/> }`），不动壳层——这是 v11 选 A2 而非 A1 的核心收益（A1 内部 switch 会随视图增多膨胀成 god component）。
- **MainLayout 下沉**：从 App 移入各壳层（ViewerShell 含 MainLayout，NewPage 自带布局）；wujie sizeClass 逻辑不变。
- **鉴权/入口参数留 App 层**：UnauthenticatedView 与 parseEntrySource 在 RouterProvider 之上，覆盖所有路由；entrySource 只传 ViewerShell。
- **跨壳层往返状态（E1）**：`/gt`→`/newpage`→`/gt` 回来时 ViewerPage 重建（重新拉 index/缓存）——接受；若后续要恢复位置，把耐久态（clipRoot/version/currentFrameIndex）提升 Routes 之上 store，按需再做（避免过度设计）。

### 3.4 A2 路由范式工程要点（v11）

**库版本**：react-router-dom 7.18.4（`export * from 'react-router'`，含 Outlet/useOutletContext/createHashRouter）；v7 惯用 createHashRouter + RouterProvider（数据路由），layout route + children 原生支持。

**成败关键：CameraStage 必须留常驻壳层，不能进 Outlet child。**
- 若中央视图整体塞进 Outlet children，`/`→`/gt` 卸载 `/` child → CameraStage 随之卸载 → video 恒等破坏。
- 正解：ViewerPage（layout element）渲染 CameraStage wrapper（常驻）+ `<Outlet/>`（子视图 selector 读 store）；CameraStage `display:none = isGt || viewMode∈{quick,point}`，跨 viewMode 与跨路由均不卸载。
- NormalWorkspace（index child）：selector 读 store → viewMode quick→QuickAnnotateView、point→PointView、main/grid→null（壳层 CameraStage 显示）。
- GtAnnotationView（gt child）：selector 读 store → GT 中央。

**保证**：layout element 稳定 → ViewerPage 零 remount、useState 全活；CameraStage 在壳层 → 恒等；加中央视图=加 child（扩展性）；新壳层=兄弟路由。

**状态投递架构（v15/M2 拍板 B：Zustand store，取代 god-ctx）**：

原「~30 props memoized ctx」方案否决——QuickAnnotateView 16 / PointView 26 / CameraStage 17 props 是 god component 坏味道，god-ctx 只是 prop-drilling 搬家、未解耦。改用 **Zustand v5**（React 19 兼容、selector + useShallow、vanilla store 可被 rAF/LRU 在 React 外写入）。项目原无状态库、仅 TopicVisibilityContext 一个聚焦 context；B 为企业级 selector 粒度方案。

- **唯一事实源（①干净迁移）**：共享 viewer 状态迁入 store；usePlayback/useFramePlayer/useAnnotation 退化为**行为引擎**（rAF 循环/LRU/预取仍用本地 ref，但读写 store 而非 useState）。组件 selector 窄订阅，不经 props/ctx 拿对象。**否决桥接**（hook 仍持 useState、镜像进 store）= 双事实源反模式。
- **领域 slice**（state + actions 同置）：`data`{source,datasetIndex,clipRoot,version,profile} / `frameClock`{currentFrameIndex,totalFrames,isPlaying,isWaiting,speed,play,pause,toggle,seek} / `camera`{currentFrames,projections,selectedCameraId,相机清单,selectCamera} / `pointCloud`{lidarUrls,selectedLidarIds,colorMode,totalPoints,toggleLidar} / `annotation`{annotationEnabled,lines,handlers} / `gt`{selectedId,gtDomain{kfIndices,version}} / `ui`{viewMode,focusMode,statusSwitch,header*}。常量（PC_POINT_SIZE/PROJECTION_OPACITY）直接 import 不入 store。
- **作用域（②每实例 store+Provider）**：ViewerPage 内 `useRef(createStore())` + zustand Provider，每实例隔离、切 clip 天然重置，契合「viewer family 作用域」；否决模块单例（全局态、wujie 多实例风险）。
- **迁移节奏（③逐 slice 渐进）**：先 frameClock+data 跑通 → camera/pointCloud/annotation/gt 逐 slice；每步可回归、风险可控。
- **与 A2/Outlet 关系**：路由不变（layout route + CameraStage 留壳层）；**Outlet ctx 取消**，组件直接 selector 读 store。原「hook return 未 memo 致 ctx memo 失效」陷阱自然消失（消费者不再拿对象引用）。
- **重渲染粒度**：`useStore(s=>s.pointCloud.lidarUrls)` 精确订阅、多字段 useShallow；帧时钟每帧变仅帧订阅者重渲染（必要），点云/标注/相机互不串扰——B 相对领域 context（A）的实质优势。
- **改造代价（正视）**：触及 usePlayback/useFramePlayer/useAnnotation + ViewerPage + QuickAnnotateView/PointView/CameraStage + GT 新视图；workspace IIFE 仍抽成 NormalWorkspace，但 props 降到接近 0（读 store）。§9 加 M0 迁移里程碑、§3.2 回归加 store 订阅项。此为 A2 相对 A1 的额外成本，换 family 可扩展 + 企业级状态架构。

**回归补充**：§3.2 清单中「CameraStage 仍挂载/video 恒等」一项在 A2 下尤为关键——须验证 `/`↔`/gt` 切换 CameraStage 不卸载（因其在壳层而非 Outlet child）。

## 4. 数据层设计

1. **目录发现**：路径基准 = clip 根目录（与 clip_standardization 平级，见 §1.1）。本地源走 fetchTree/buildFileUrl 读 `{clipRoot}/gt/three_d_fusion/`；BOS 源 STS LIST `{clip_path}/gt/three_d_fusion/` 前缀。多日期目录默认取最新、可切换。
2. **索引**：一次 LIST 得全部文件名 → Map<tsNs, {index, url}>（60 条零下载）；与 frames[].timestamp 精确匹配。
3. **加载**：当前帧 ±2 关键帧预取（窗口=5 帧），LRU 容量 20（≈500KB；容量≫窗口→多 15 帧历史余量、远距 seek 回退命中，M6）；JSON.parse 主线程（<1ms/文件）；竞态防护沿用版本号 ref + cancelled。
4. **关键帧帧域（v7）**：GT 模式播放域 = 60 个关键帧索引（1,6,...,296）。主时钟 usePlayback 走「稀疏可播」（§4.7）：真实索引域逐 +1 + 关键帧谓词跳过非关键帧，currentFrameIndex 恒落在关键帧上，GT = 该帧 objects 原样，无插值、无最近邻映射、无 id 配对。进入 GT 吸附最近关键帧、退出保留索引；首尾未覆盖帧（0、297-299）排除在播放域外。
5. **后端零改动**：不新增 Java 端点。
6. **播放门控**：GT 加载失败不阻塞播放（沿用 topic 门控兜底经验）。
7. **点云 PCD 加载/缓存（v8 新增，v12/M5/M6 定稿）**：GT 播放点云逐关键帧重载（框点同帧），不继承 ViewerPage frozenLidarUrlsRef 播放冻结。MultiPointCloudViewer 现无 PCD 缓存（urlsKey 变即 dispose 全部 + 重载，仅 cancelled 标志）→ **新建 `gt/GtPcdLoader.ts`**（与 GtFrameLoader 对称，普通模式 MultiPointCloudViewer 零改动）：管 URL 推导（datasetIndex.frames[kf].pointClouds[id] → buildMemberUrlBySource）+ LRU + ±2 关键帧预取 + 版本号 ref/cancelled 竞态防护。**缓存粒度（M5）= 解析后数据**（{position,intensity} Float32Array，命中零解析直接 updateData），非原始 PCD 字节；内存按 typed-array 实测 geometry bytes（关联 H1，非文件尺寸代理）。**容量=窗口（M6）= ±2 关键帧 = 5 帧**（实测 101305 点/帧）；>2 步 seek 回退未命中→重载为接受行为（放大容量改善 scrub 为保留项）。播放领先预取，2Hz 下零等待。点云就绪不入播放门控（缺失则沿用上一帧点云或空场景，播放照常）。

### 4.7 关键帧播放机制（v7 拍板：稀疏可播 A）

**三层职责拆分（修正旧文档「useFramePlayer 接收帧序列」措辞）**：
- 主时钟 = usePlayback（rAF + 时间累加器）：步进 / 节拍 / 跳过不可播帧 / 末帧停止 / 就绪门控
- 图像缓存 = useFramePlayer：多相机分区 LRU + 批量预取 + 水位续传，**GT 模式零改动**
- 帧条 UI = PlaybackBar（域无关 N 格鱼眼尺）+ TimelineBar（帧号 / 倍速 / 播放按钮）

**时钟改造（最小两处）**：
1. usePlayback 基础节拍参数化：现 FRAME_INTERVAL=100ms 写死（L28），新增 frameInterval 入参（普通 100 / GT 500）；interval = frameInterval / speed（L149 逻辑不变）
2. ViewerPage isFramePlayable（L516）GT 模式追加「是关键帧」判定：isKeyframe(i) && 有图。复用现有跳过循环（L154-159：next=current+1，while !isFramePlayable(next) next++），关键帧间隔 4 帧 ≪ MAX_SKIPS_PER_TICK=50；末帧 296 后跳过 297-299 → next≥300 自动停止

**为何 A 而非 B**：A 保持 currentFrameIndex 在真实索引域（0..299），点云 / 六路相机 / GT 加载器 / seek / 门控全部零改动，退出 GT 保留索引天然成立；B（稠密序数域 totalFrames=60）需在全应用加序数↔真实索引翻译层，与「壳层常驻状态零丢失」冲突。

**帧条序数域适配**：PlaybackBar 按 Array.from({length:totalFrames}) 渲染刻度（L63-72）、onSeek 直传整数，域无关。GT 喂 totalFrames=60、currentFrame=序数 k（0..59），onSeek(k) → ViewerPage setCurrentFrameIndex(kfIndices[k])。鱼眼尺 / 拖拽零结构改动；仅 TimelineBar 帧号文本（L236）与 PlaybackBar tooltip（L107）GT 感知 → 双帧号「关键帧 k/60 · 帧 n」（n=真实索引+1）、Hz 显示 2Hz。±1 步进 = 序数 ±1（真实 ±5）。

**倍速**：沿用 [0.5,1,1.5,3] × 2Hz = 有效 1/2/3/6 Hz；speedRef 即时生效不重启循环（usePlayback L94-96）。6Hz 仍纯关键帧零错位。

**门控（GT 失败不阻塞）**：isFrameReady（L575）只查相机图 + topic 句柄，**GT JSON 就绪绝不加入此谓词**；GT 层渲染已加载内容、缺失则空框，播放照常推进。六路相机沿用 primary（front_wide/front_long）/ secondary 分区 + strictWait，2Hz 下追帧轻松领先。

**进入/退出**：进入 GT 暂停 + currentFrameIndex 吸附最近关键帧（间隔 5 为奇数，整数帧无等距歧义）；退出 GT 保留索引（关键帧索引在普通 300 域合法），普通模式恢复全帧播放。

**点云加载节拍（v8 修正「点云零改动」措辞）**：引擎/材质/索引域零改动成立，但**加载节拍必须改**——现有 ViewerPage L756-772 frozenLidarUrlsRef 在播放中冻结点云 URL（点云停起播帧、仅相机动），与 GT「框点同帧零错位」冲突。GT 视图独立管理逐关键帧 PCD 加载（§4.7 新增 PCD LRU），不继承冻结逻辑。相机仍 useFramePlayer 零改动（下载解码全 300 帧不变、仅显示降频，§8）。

### 4.8 GT 标注版本切换（v14/M1 拍板：①重吸附 ②清空 ③保留 ④暂停）

**正交性前提**：GT 标注版本（日期目录）只改 GT JSON 的 URL 前缀与 kfIndices（文件清单）；**PCD/相机图 URL 来自标准化版本 datasetIndex.frames[kf]，与日期目录无关**。故切 GT 标注版本 ≠ 切标准化版本，缓存失效必须选择性（§8 内存释放行已消歧）。

**切换时序**（GtToolbar 版本选择触发）：
1. **暂停播放**（④，与进入 GT 一致）：切换是异步 LIST+重载，避免对着陈旧/加载中域播放、避免重吸附 mid-play 跳变；手动恢复。
2. **重新 LIST 新日期目录** → 重建 Map<ts,{index,url}> + kfIndices（1 次 LIST、廉价）；帧条 totalFrames=新关键帧数（未必 60）。LIST 失败 → 选择器回退旧版本 + toast，不留破损域；0 文件 → 空态（v17/M4 已定稿，§4.9）。
3. **currentFrameIndex 重吸附**（①）：吸附到**新域最近关键帧**（复用 §4.7 进入吸附逻辑）；域不变时吸附=恒等无跳变。**不归零**（区别于普通模式 source 切换 setCurrentFrameIndex(0)，保留位置便于同 clip 跨版本对比）。例：旧域 {1,6,…,296} 当前 101，新域 {0,5,…,295} → 吸附 100。
4. **selectedId 清空**（②）：tracking id 逐标注版本、R2 不做跨版本合并，同 id 不保证同物体 → 一律清空（不做「存在即保留」，规避同 id 不同物体误导）；三视图/属性卡/2D 隐藏（与 v5「ID 消失自动取消选中」一致）。
5. **缓存选择性失效**（③）：
   - GtFrameLoader JSON LRU **清空** + 版本号 ref bump（取消旧版本在途请求；URL 含日期目录，旧条目永不命中，清空释放容量 20）。
   - GtPcdLoader PCD LRU **保留**（URL 键、GT 版本无关：域不变→命中零重解析；域变→旧条目自然 miss 被 LRU 淘汰，无需显式清）。
   - 相机 useFramePlayer LRU **保留**（GT 零改动）。
6. **GtBoxLayer 全量重建**：旧 Group dispose、按新版本当前帧 objects 重建；**不做跨版本 id diff**（会错误合并同 id 不同物体）。

### 4.9 GT 失败处理（v17/M4 拍板：F1 区分 / F2 网络1损坏0 / F3 聚合节流 / F4 逐帧隔离）

**镜像现有范式**：useFramePlayer failedFrames 哨兵（L432，标记不循环重试、不阻塞）；surfacing 复用 components/ui/Toast。

| 类别 | 场景 | 策略 | surfacing |
|---|---|---|---|
| 目录级·无数据 | 无 gt/ 目录 / 非空但 0 文件 | 空态横幅「该 clip 无 GT 标注数据」+ 返回（不可重试） | 横幅 |
| 目录级·网络 | 首次进入 LIST 失败 | 「GT 目录加载失败」+ 重试按钮（不误报无数据） | 横幅+重试 |
| 目录级·切版本 | 版本切换 LIST 失败 | 回退旧版本（§4.8 已定） | toast |
| 帧级·网络 | 单帧 JSON fetch 失败 | 自动重试 1 次；仍败→标记 GT failedFrames + 空框/上一帧，不阻塞播放 | 聚合 toast |
| 帧级·损坏 | JSON.parse 抛错 / schema 缺字段 | 0 重试；逐帧 try/catch→objects=[] + 标记 + warn；缺字段边界防御跳过该对象 | 聚合 toast |

- **F2 重试边界**：仅网络错误重试 1 次；损坏数据不重试；abort（版本号 bump/卸载）忽略不计失败（镜像 isAbortError）。
- **F3 聚合节流**：帧级失败合并「N 帧 GT 加载失败」单 toast（同帧不重复、切帧/切版本重置计数），避 2Hz 连弹；目录级用横幅。
- **F4 逐帧隔离**：try/catch 包单帧 parse，损坏帧不崩整个 GT 视图；schema 校验仅在边界（objects_3d/box/tracking_info 缺→跳过该对象）。
- **门控一致**：failed 帧绝不入 isFrameReady（§4.7），播放照常；点云缺失沿用上一帧/空场景；failedFrames 随切版本/切 clip 清空。

## 5. GtBoxLayer（3D 框渲染与交互）

- **几何共享（v4 拍板）**：单位立方体（±0.5）棱边/面/拾取盒几何全局共享；每框 Group：scale=lwh、position=xyz、rotation=Euler(roll,pitch,yaw,'ZYX')。~25 框×3 子对象 ≈75 Object3D。全 clip 仅 63 唯一 id，共享几何省内存 + 简化 dispose。
- **不画朝向箭头（v4 拍板）**：yaw 车头语义对 heading=1 对向车不可靠（§1.4），只读查看器盒轴已足够；heading_direction 放属性卡。区别于 EmObstaclesLayer 的白色车头箭头。
- **增量更新**：按 tracking id diff（照抄 EmObstaclesLayer.updateFrame）——新增建 Group、消失移除 dispose、存续仅改 transform；关键帧播放下每播放步（0.5s）一次位姿更新，无逐帧更新。
- **颜色**：class 色表（car/trailer/freight_hauler/light_truck 四色，freight_hauler+trailer 占多数，区分度优先）；选中态高亮材质 + boxInfo.type=0 框内点云染色（主视图即时反馈）。
- **标签**：`#id 类别中文`（car→轿车/trailer→挂车/freight_hauler→货运车/light_truck→轻卡）；Sprite 纹理按文本缓存、按 id 复用；距离/屏幕尺寸剔除。
- **拾取（v13/H2 拍板 A）**：每框不可见 pick Mesh 仍用共享单位几何(±0.5)、仍是 scale=lwh Group 子节点；绝对外扩 0.15m/边经 **pickMesh 局部 scale 逐轴补偿** `pickMesh.scale=((l+0.3)/l, (w+0.3)/w, (h+0.3)/h)` 实现 → 世界拾取尺寸 = lwh×pickScale = lwh+0.3（绝对边距，不随框尺寸等比缩放；轿车 lwh=(4.2,1.7,1.4)→pickScale=(1.071,1.176,1.214)、货运车 (12,2.5,3.5)→(1.025,1.12,1.086)，外扩恒 0.15m）。尺寸变化随 Group scale 更新重算 pickMesh.scale（3 除法/框，l/w/h>0 由 GT 数据保证）。raycaster intersectObjects(children,true) + parent 链 userData.gtId 最近命中。**「照抄 EmObstaclesLayer.pick」仅指射线遍历/parent 链段，几何构造不照抄**：参考是逐框 `BoxGeometry(l+0.3,…)` + Group scale=1 烘焙绝对边距（EmObstaclesLayer.ts L304-338 / updateObstacleGroup L436 不改 scale），与本文「共享单位几何 + scale=lwh」范式不同——若直接照抄（pick 用共享单位几何且局部 scale=1）世界尺寸=lwh、外扩=0；若整体放大单位几何 δ 则外扩=δ×lwh 等比缩放（大框误选邻框、小框漏选），均得不到绝对 0.15m。hover 节流 rAF 改棱边色；click 选中、空击取消；与 OrbitControls 左键旋转冲突用 CLICK_DRAG_THRESHOLD=4px 区分拖拽/点击。
- **选中联动**：selectedId 单一状态驱动三视图 fit + 六路 2D 框 + 属性卡 + 列表高亮；三视图/2D/属性卡 仅当 selectedId 非空才显示。**播放步 diff 后若 selectedId 不在当前帧 objects → 清 selectedId（自动取消选中，v5）**→ 三视图隐藏，播放继续；ID 回归不自动恢复、需重点。
- **属性卡**：class、tracking id、occluded/truncation、class_score/confidence_score（实测有 0）、全部 attributes（int 0/1 中文化；heading_direction 0/1/2/3→同向/反向/左横穿/右横穿）。

## 6. 三视图设计（v5 拍板：scissor 单 renderer + type1 剔除 + 框轴中性 + 消失自动取消选中）

- **架构（拍板 A）**：1 个额外 WebGLRenderer + 单 canvas + 3 scissor 视口 + 3 OrthographicCamera；共享主引擎点云几何/材质（全应用 2 个 WebGL context；相机图像走 2D canvas 不占 context）。**auto-fit、不做逐视图手动 zoom/pan**（只读查看器，auto-fit+跟随已居中框满，故无需指针→视口命中路由）。boxInfo 三视图相同，整块 set 一次、渲染后 restore。右栏三行（顶/正/侧），setViewport/setScissor 按 DPR 换算矩形、autoClear=false 逐视口 clear；轴向标签 DOM 叠层。备选 B（3 独立 renderer，xtreme1 原样）仅未来要手动 zoom 时升级；渲染计算量与 A 相同（按需 3×全点云顶点），差异仅 context/上传/事件代码。
- **框内点（拍板 type=1 剔除）**：boxInfo = { matrix: inverse(box.matrixWorld), min/max: ±0.5, type: 1 }，只留框内点、背景全黑；near=0/far=框深度 slab 双保险；零 CPU 提取。主视图选中高亮另用 type=0 染色（§5），set/restore 互不串扰。
- **视图轴向（拍板框轴+中性标签）**：相机位置 = box.matrixWorld × 轴偏移、up 经框矩阵变换、lookAt 框中心 → 顶/正(+x)/侧(+y) 沿框自身轴；中性轴向标签（不语义车头，规避 heading=1 歧义）。视图随框 yaw/pitch/roll 对齐，物体在视图内轴对齐。
- **fit**：视图随框对齐后框在相机空间轴对齐，2 角点即够（xtreme1 同款）；保守用 8 角点变换相机空间 → 宽高比+padding 设 ortho 边界，far=投影深度。auto-fit 无用户 zoom 状态。
- **可见性/消失（拍板）**：仅 selectedId 非空才显示三视图（无选中→隐藏占位）；播放中下一帧无此 ID → 自动取消选中（§5）→ 隐藏；不冻结陈旧帧、不禁止播放。
- **渲染时机**：纯按需（选中/帧/resize 才渲染）；选中存续期每关键帧（2Hz）re-fit 居中，3 小视口成本可忽略。
- **uniform 上传机制（实证，支撑共享材质 set/restore）**：three r185 每次 render() 结束重置 _currentMaterialId=-1（WebGLRenderer.js L1791-1793），下次 render 因 material id 变化 refreshMaterial=true 全量上传 uniform（L2538-2541）→ 无需 needsUpdate；set→render→restore 同步串行即安全。xtreme1 与本项目移植版 setUniforms 均不 bump needsUpdate，靠此机制。
- **xtreme1 参考修正（源码核实）**：SideRenderView 实为每视图独立 renderer（L84，非 scissor）；框内 type=0 染色+深度 slab（L308/L255，非 type1）；fit 2 角点（L182-199）；SELECT zoom=1+fit、OBJECT_TRANSFORM re-fit 保留 zoom（L117-138）。本文档取 scissor/type1/auto-fit/自动取消选中，与参考不同处均为有意决策。

- **生命周期 / context 预算（v16/M3 拍板）**：
  - **D1-A dispose 真归还 context**：PointCloudEngine.dispose / AnnotationCanvas cleanup / GtThreeView dispose 均在 `renderer.dispose()` 后补 `renderer.forceContextLoss()`（现状仅 dispose 不释放 context，PointCloudEngine.ts L702）。预算成立前提=旧视图卸载真释放。
  - **D2 GT 主引擎新建**：GtAnnotationView mount 建（PointCloudEngine 按需 requestRender）、unmount dispose；不复用普通模式引擎（中央视图条件挂载已卸载、壳层只留 CameraStage/帧条）；代价=切换重传 ~10 万点一次（E1 同范式，接受）。
  - **D3 三视图 renderer 常驻**：GtThreeViewPanel mount 即建（无选中=隐藏+不渲染，仍占 1 context）、unmount dispose；否决懒创建——v5「播放中消失自动取消选中」会致懒创建频繁 lose/recreate（context churn）；常驻恰用满预算 2。
  - **D4 共享资源所有权归主引擎**：三视图仅 renderer.dispose()+forceContextLoss()，不 dispose 共享 geometry/material；卸载顺序**先三视图后主引擎**，避免主视图下一帧重传/出错。
  - **预算核算**：普通 quick/point=1、grid/main=0；GT=2（主+三视图）。普通→GT React 先 cleanup（dispose+forceContextLoss）再 mount GT，峰值=2；若不 forceContextLoss 瞬态=3、反复切换累积至 Chrome 16 上限触发 oldest-eviction。

## 7. 六路相机 2D 矩形（v6 拍板：线框 + gtBoxEdges 全旋转 + 统一 16 段细分 + 类别色）

- **形态（拍板）**：3D 线框（12 棱边投影），非轴对齐外接矩形——保留姿态、与 3D 长方体一致，xtreme1 Image2DRenderView 范式；需求措辞「矩形」按盒轮廓理解。
- **棱边生成（拍板）**：新建 `gtBoxEdges`（中心锚定 xyz_m + 全旋转 R=Rz(yaw)·Ry(pitch)·Rx(roll)，12 棱边拓扑同 draftBoxEdges），与 GtBoxLayer 同一旋转约定（§5）。**不复用 draftBoxEdges**：它是「底面 z0 + 仅 yaw」草稿生成器，实测仅 yaw vs 全旋转屏幕内角点投影差 p50≈0.3 display px、长焦 p90≈2.1px、最坏 18px，且与 3D 主视图系统性不一致（§7.1）。
- **细分（拍板）**：统一 16 段/棱边，在车辆/相机空间细分后再投影（3D 直棱边→曲线）。**实测六路全 PINHOLE rational**（三路 EQUIDISTANT 是 short 焦、不在六路清单；rear_short 是 MEI、不在清单且投影代码不支持），四路 wide rational 系数极大（leftfront k1=23.1/k2=15.5），直线近似屏幕内最坏 22.5 display px；N=8 p90 不可见但极端最坏 ~4px；N=16 最坏 ≤1.6px。成本：全部框模式 ~878 可见棱边/帧（六路合计），N=16≈15k 点投影 ≪1ms @2Hz（§7.1）。
- **投影裁剪**：复用 projectPolylineToCamera（近平面 0.3 前方裁剪 + Liang-Barsky 逐段 2D 裁剪），屏外畸变发散已处理；细分点参与近平面插值，截断更精确。
- **叠画范式**：复用 CameraCell（annotationLines prop → 逐棱边投影 → 与 ImageBitmap 同一 canvas，drawAnnotationPolylines 含 contain 变换 + native 分辨率折算 + 图片区裁剪），不新增 DOM/overlay canvas；CameraStrip 为复用范式。
- **配色（拍板）**：类别色（与 3D 色表一致）+ 选中高亮（加粗/提亮）；需小扩展 CameraCell/drawAnnotationPolylines 支持逐线颜色（现单色 #ff00ff）。默认仅选中模式单框、全部框模式 25 框按类别着色。
- **显示范围**：默认仅被点击物体（需求原文）；工具栏「全部 GT 2D 框」开关。
- 相机清单沿用 STRIP_CAMERA_IDS 六路（front_long / front_wide / leftfront_wide / rightfront_wide / leftrear_wide / rightrear_wide）；标定走现有 CameraInfo 链路（后端 /clips/index 组装，rotation 弧度制，零改动）。

### 7.1 实测依据（ground_truth clip 60 帧全量，屏幕内棱边/角点，显示格按 320px 宽折算）

**直线近似误差（display px，N=细分段数）**：

| 相机 | N=1 p90/max | N=8 p90/max | N=16 max |
|---|---|---|---|
| front_long | 0.10/0.76 | 0.003/0.03 | 0.01 |
| front_wide | 0.19/6.8 | 0.005/0.25 | 0.11 |
| leftfront_wide | 0.88/22.5 | 0.02/3.7 | 1.04 |
| rightfront_wide | 2.68/15.5 | 0.06/4.4 | 1.61 |
| leftrear_wide | 0.97/10.5 | 0.03/0.87 | 0.25 |
| rightrear_wide | 0.30/12.6 | 0.005/0.97 | 0.26 |

**仅 yaw vs 全旋转角点投影差（native px）**：front_long p50 5.8 / p90 25.0 / max 68.7；四路 wide p50 1.5~2.2 / p90 3.6~8.2 / max 31~107。长焦放大角偏差，全旋转零成本 → 拍板 gtBoxEdges。

**可见棱边预算**：全部框模式每帧每路 110~180 条（六路合计 ~878），N=16≈15k 点投影/帧；仅选中模式 12 边×6 路=72 边≈1.2k 投影。均 ≪1ms @2Hz。

**屏外发散**：rational 模型在 FOV 边缘发散（den→0），未裁剪投影可达数万 px——现有 Liang-Barsky 裁剪处理，细分不改变此机制；上表统计已过滤「两端点均在屏幕内」。

## 8. 性能预算总表

| 维度 | 策略 | 预算 |
|---|---|---|
| 渲染循环 | GT 主 3D 用 PointCloudEngine 一次性 requestRender（cancel 旧+排一个）；三视图/2D 事件驱动。**禁用 AnnotationCanvas 连续 60fps 循环**（L585-596 每帧无条件 render，静止也跑） | 静止 0 rAF（无交互 1s 后归零，容忍 damping 尾迹）；播放中仅 1 个 usePlayback 时钟 rAF |
| 点云 | 单 Points/路 + 共享材质，**实测 ~10 万点/帧（101305）无需 LOD**；GT 播放逐关键帧重载 + PCD LRU ±2（v8，§4.7） | GPU OBB 判定无 CPU 遍历；PCD 2.43MB/帧、LRU≈5 帧≈12MB |
| 三视图 | 1 额外 renderer + scissor 三视口，共享几何/材质（v5）；**常驻 GT mount、无选中隐藏不渲染、unmount dispose+forceContextLoss（v16/M3）** | 2 context、属性上传 2 份 |
| WebGL context | 普通≤1 / GT=2；**全 dispose 补 forceContextLoss 真归还（v16/M3，现状仅 dispose 不释放）**；卸载先三视图后主引擎 | 峰值 2、反复切换不累积 |
| GT 框 | 共享几何 + id 增量 diff | 25 框更新 ≪1ms |
| GT 数据 | ±2 关键帧预取（窗口5）+ LRU 容量 20（M6） | 内存 ≈500KB，全量 1.5MB |
| 标签 | Sprite 纹理缓存 + 距离剔除 | ≤30 纹理 |
| 相机图像 | 复用 useFramePlayer 分区 LRU + BIMG 批量 + ImageBitmap.close；**源图 640×360（tar 已预缩）≈0.9MB/帧** | 沿用现有水位纪律；主 600×0.9MB≈540MB + 次 400×0.9MB≈360MB（主导内存，沿用普通模式） |
| 2D 框 | gtBoxEdges 全旋转 + 16 段细分 + CameraCell 同 canvas 叠画（v6） | 全部框 ~15k 投影/帧 ≪1ms；仅选中 ~1.2k |
| 播放帧率 | GT 基础 2Hz（倍速上限 6Hz）。**点云解码/显示降至 1/5（逐关键帧）；相机下载解码不变**（useFramePlayer 零改动仍下载解码全 300 帧，createImageBitmap 在下载时），仅显示降频（v8 修正） | 2fps 显示（6Hz 上限回升）；每关键帧步渲染预算 <50ms（留 500ms 节拍余量） |
| 播放门控 | GT/PCD 失败不阻塞 | 无死锁 |
| 内存释放 | 切 clip/**标准化版本**：Group dispose、纹理/PCD LRU/相机 LRU 清空 + ImageBitmap.close（v14/M1 消歧：此处「版本」=标准化版本，PCD/相机 URL 变故全清正确；**GT 标注版本**切换走 §4.8 选择性失效——JSON LRU 清空、PCD/相机 LRU 保留） | 无泄漏 |
| 内存验收口径 | **手动记账为主**（ImageBitmap 数×分辨率×4 + geometry bytes）+ performance.memory.usedJSHeapSize 辅助（v8）；ImageBitmap 属外部/GPU 内存 heap 漏算 | **GT 增量上限 ~20MB（v12/H1 修正，原 <10MB 与分项矛盾）**：估算≈16MB（GT JSON 0.5MB + PCD 解析数据 5 帧 + 标签≤2MB + 三视图 GPU 副本~1.6MB），占相机基线 ~900MB 的 <2%；**PCD 项以 M5 实测 parsed geometry bytes 校准（非文件尺寸代理）**；总峰值≈普通模式相机缓存基线 |

## 9. 里程碑（设计级排期，开发需用户明确批准）

- **M0** 状态架构迁移（v15/M2，zustand）：引入 zustand v5 + 每实例 store/Provider；逐 slice 干净迁移（frameClock+data → camera/pointCloud/annotation/gt），usePlayback/useFramePlayer/useAnnotation 改行为引擎（读写 store、本地 ref 保留 rAF/LRU）；NormalWorkspace/PointView/CameraStage 改 selector 订阅、props 骤减；Outlet ctx 取消。回归：§3.2 + store 订阅粒度 / 切 clip 重置 / 无双重事实源。
- **M1** 路由骨架 + GT 数据层 + **坐标系目视终验**（ground_truth clip 关键帧叠盒；旋转序用非零 pitch/roll 样本验证）
- **M2** 主视图 GT 框 + 标签 + 拾取 + 属性卡
- **M3** 三视图 + **renderer 生命周期（v16/M3）**：GtThreeView 常驻 renderer + scissor；GT 主引擎新建/dispose；全 dispose 补 forceContextLoss；共享几何所有权归主引擎、卸载先三视图后主。回归：context 数普通≤1/GT=2、普通↔GT 往返不累积（DevTools WebGL context 计数）、共享几何无 use-after-free
- **M4** 六路 2D 框 + 鱼眼细分
- **M5** 关键帧播放联调（稀疏可播机制 §4.7 / 进入吸附 / 双帧号 / 倍速 [0.5,1,1.5,3]×2Hz / 均匀 60 格帧条 / 点云逐关键帧重载 + PCD LRU）+ 性能验收（v8 量化口径）：
  - 静止 0 rAF：无交互 1s 后 rAF 计数=0（DevTools Performance / rAF 钩子计数；容忍 damping 尾迹）；确认 GT 主视图无连续循环
  - 2Hz 播放帧率：每关键帧步（主视图 + 三视图 + 6 路 2D）渲染 <50ms，播放无丢步；6Hz 上限复测
  - 内存峰值：手动记账（ImageBitmap 数×640×360×4 + PCD parsed geometry bytes）+ heap 辅助；**GT 增量上限 ~20MB（v12/H1，估算≈16MB）**；切 clip/版本往返记账归零（无泄漏）
  - context 预算：普通↔GT / 切 clip 往返 WebGL context 峰值=2、不累积（forceContextLoss 生效，v16/M3）
  - 失败处理：无目录/0 文件/首次 LIST 失败/损坏 JSON 各显正确空态/重试/聚合 toast，播放不阻塞（v17/M4）

## 10. 风险与开放项

- R1 坐标系/旋转序：坐标系单位变换与 yaw 约定已实证闭环（§1.4）；仅 pitch/roll 旋转序待 M1 高 roll 样本目视终验（幅值 ≤3.7°，角点偏差 <0.1m）；偏差 → GtFrameTransform 补偿钩子
- R2 GT 版本选择：多日期目录的默认/切换策略已定（最新+可切换），版本间对象差异不做合并
- R3 关键帧播放顿挫：2fps 幻灯片感，用户已确认接受；平滑预览（10fps+线性插值，实测 ID 重合率 94% 可行）为后续保留项，不在本期
- R4 棱边细分拍板统一 16 段（v6，实测屏幕内最坏 ≤1.6px，§7.1）；未来更强畸变 clip 可升级自适应细分（像素阈值 0.5px），不在本期

## 11. 关键参考文件索引

- 引擎：cloud_viewer/src/engine/{PointCloudEngine,PointsMaterial,Points,PCDLoader}.ts
- 投影：cloud_viewer/src/utils/projection.ts
- 范式：cloud_viewer/src/pages/ViewerPage/components/views/QuickAnnotateView/{AnnotationCanvas.tsx, layers/instances/EmObstaclesLayer.ts, stripCameras.ts, CameraStrip.tsx}；media/CameraCell.tsx；utils/canvasDraw.ts
- 播放：cloud_viewer/src/hooks/{usePlayback（主时钟）,useFramePlayer（图像缓存）,useCurrentFrames}.ts；帧条 ViewerPage/components/{PlaybackBar,timeline/TimelineBar}.tsx
- 数据：cloud_viewer/src/services/{api.ts,annotationBosApi.ts}
- 入口：cloud_viewer/src/App.tsx（parseEntrySource/鉴权兜底）
- xtreme1：frontend/pc-tool/packages/pc-render/{objects/Box.ts, renderView/SideRenderView.ts, renderView/Image2DRenderView.ts, action/LabelAction.ts}
- 实测数据：/Users/deepway/Downloads/error_cache/ground_truth（clip+GT）；/Users/deepway/Downloads/gt（GT 同份）

## 12. v18 增补：avm GT 插件化接入（2026-12-16 定稿，用户批准开工 P0）

### 12.1 背景与数据事实

新 GT 类型 `avm`（示例 /Users/deepway/Downloads/avm_gt，4 clip）：`gt/avm/{ver}/{seq:06d}_{ts_ns}.json`，
labelme 6.3.1 `shapes[]`=linestrip（label=left/right），960×960 BEV 像素、10Hz、含空 shapes 帧。
本地示例为 **gt/ 部分抽取**（仅 E2507 含 avm/ 子目录）；**BOS 真实 clip 逐 clip 随附
`avm/bev_lut.npz` + 逐帧 jpg**（实测 E2521_1041_20261107：300 JSON + 300 jpg + npz 4.40MB，
本地仅 15 JSON 无 avm/）。其 `fingerprint`（npy `<U` UTF-32LE JSON）给出
12000mm/960px=0.0125m/px。**G4 BEV 部分已证实（2026-12-16，离线实测+目视）**：纯黑自车矩形
208×500px、中心 u=479.5、底边贴 v=959，与 width_mm=2600 / rear_wheel_to_head_mm=6240 换算
208×499px 误差≤1px → 原点=后轴 @(480,960) 成立；fingerprint 三鱼眼外参 left ty=+1.436 /
right ty=−1.435 / front tx=+6.51 证 +x 前 / +y 左；rear_axis_height=0 证 z=0；帧间路面模板
匹配 dv≈+27px/帧、du=0（场景下移=自车前进）证 +x 朝上；他 clip left/right 线带分居自车两侧
±1.75m（3.5m 车道）且起点贴底边。变换 `x=(960−v)·s, y=(480−u)·s` **零代码改动**。
**G4 相机线带部分已证实（2026-12-16，BOS 真实 clip E2521_1041_20261107）**：六路+焦点大图
线带贴合车道边线、left/right 无镜像、起点近自车侧、反选提亮加粗正确（证据 /tmp/g4_cam/）。
**G5 通过**：300/300 全命中、maxΔts=0ms（该 clip GT 钟与主钟逐条精确相等，nearest 退化为 exact）。
npz 的 types/offsetw/offseth 为 BEV→around 鱼眼拼接表，左栏六路 pinhole 用不上，不消费。

### 12.2 用户拍板（累计）

1. 只绘左栏相机图（六路+焦点大图）；右栏保留纯点云无框（needsPointCloud=true）。
2. 无 npz → toast + 不绘 GT（无默认标定回退）。
3. 空 shapes/无 GT 文件 → toast「当前帧无 GT 标注」按帧序数去重；npz 缺失 toast 版本级一次。
4. 一步到位插件注册表。
5. 近期仅 left/right linestrip。
6. **三视图槽保留空槽**（布局不变，不隐藏、不改 BEV 顶视）。
7. **avm 线带复用「2d」开关（showGt2d），默认值不变=false；其他不变**（toolbar 其余开关/
   GtViewOverlay 按钮/布局均零改动；avm 态其余开关无可见效果但保留）。
8. 批准并开工 P0；先固化本增补。

### 12.3 耦合点诊断（仅 4 处硬耦合，其余类型中性可复用）

1. GtFrameLoader.fetchWithRetry 出口硬调 sanitizeGtObjects（avm 无 objects → 全帧判损坏）。
2. GtFrameAligner.alignGtDomain ts 精确+seq 交叉（avm 相机钟≠主钟 → 0 对齐帧）。
3. gtSlice.gtObjects: GtObject[]（shapes 无 box/tracking_info，硬造会污染 3D/列表/属性）。
4. UI 硬编码（GtCameraGrid gtBoxEdges/objects_2d、GtObjectList、toolbar 开关语义）。

loader LRU/epoch/预取/失败隔离、播放门控（ViewerPage isFrameReady/isFramePlayable）、
gtFrameLoad 聚合、gtMainBridge 均类型中性，原样复用。

### 12.4 目标架构：GtTypePlugin 注册表（判别联合 payload）

```ts
type GtFramePayload =
  | { kind: 'objects3d'; objects: GtObject[] }
  | { kind: 'avm2d'; shapes: AvmShape[]; calib: BevCalib | null }   // P1 加入
interface GtTypePlugin {
  kind; align: AlignPolicy; parse(raw, idPrefix): GtFramePayload;
  isEmpty(p); needsPointCloud: boolean; selectableIds(p): string[];
  ListPanel: ComponentType; assets?: { ensure(ns): Promise<BevCalib | null> };
  cameraOverlays?(p, selectedId): { lines; colors; widths; ids; centers };
}
// resolvePlugin(type) = 专用注册表[type] ?? objects3dDefault（legacy 类型兜底，行为零差）
```

- 判别联合（否并行字段双事实源）：tsc -b 强制枚举全部消费点，漏改必编译失败。
- gtSlice：`gtObjects`→`gtPayload`、`setObjects`→`setPayload`；导出收窄 selector
  `selectObjects3d(s)`（kind 不符返回模块级稳定 EMPTY_OBJECTS，防重渲染死循环）。
- AlignPolicy 定义于 GtFrameAligner：`{mode:'exact'}`（缺省=现逻辑逐字）|
  `{mode:'nearest',toleranceMs:50,crossSeq:false}`（P1 实现 nearest 分支）。
- avm 渲染零新链：BEV px→米制折线喂 CameraCell `annotationLines` 既有通道
  （projectPolylineToCamera 投影+近平面裁剪+按 id 反选+cameraSpaceDepth 深度排序全复用）；
  叠画受 showGt2d 门控（默认 false）。pixelOverlay 通道仍归 objects_2d，不混用。
- npz：fflate unzip + npy `<U` UTF-32LE 解码（不引 numpy）；fflate 现为传递依赖，
  P1 显式提升直接依赖（版本对齐锁文件）；版本级缓存含 null 结果；fetch 复用 loader 数据源分支。

### 12.5 P0 修改清单（机械重构，行为零差）

新增 gt/gtPluginRegistry.ts（联合/接口/objects3dDefault/resolvePlugin/EMPTY_PAYLOAD）；
gtSlice 改名+selector；GtFrameAligner 增可选 policy（缺省逐字保留）；GtFrameLoader
LRU/inflight/fetchFrame/fetchWithRetry 改 payload、parse 走 plugin、discoverVersions 传 policy；
useGtFrame EMPTY_PAYLOAD+输出类型；GtMainView(L87/L131/Effect3/4)、GtThreeViewPanel(L78/L87/L264)、
GtViewOverlay(L33)、GtPropertyCard(L23)、GtObjectList(L36)、GtCameraGrid(L246) 换 selectObjects3d；
index.tsx 自动反选改 plugin.selectableIds；GtFrameLoader.test.ts 断言机械包 payload 收窄
（`toEqual([])`→空 objects 语义）。GtToolbar/布局/ViewerPage 门控 P0 零改动。

### 12.6 P1 修改清单（avm 插件）

新增 gt/plugins/avmPlugin.ts、gt/avmBevCalib.ts、components/AvmShapeList.tsx；
GtCameraGrid 增 avm2d 分支（showGt2d 门控，memo 换源 cameraOverlays）；
ViewerPage L1162 labelsPanel=plugin.ListPanel；useGtFrame 供给接 isEmpty toast 序数去重
（版本切换重置）+ assets.ensure；package.json fflate 直接依赖；avm 单测（E2507 npz fixture）。
**GtToolbar/GtViewOverlay/index.tsx 布局零改动**（拍板 6/7）。externalGt 白名单不含 avm（仅本地）。

### 12.7 影响矩阵摘要

objects3d 态全功能零差（仅订阅源机械替换）；avm 态：3D/三视图收窄=[] 纯点云、播放门控谓词语义不变
（kfIndices 来自 nearest 域）、反选复用（focusObject 无 box 安全 no-op）、自动反选 selectableIds、
列表 AvmShapeList、线带 showGt2d 门控。快速标注/普通视图 bridge=null 放行零改动。

### 12.8 风险与验证门

G1 build=tsc -b&&vite build；G2 vitest 全绿（基线以运行输出为准）；G3 eslint 基线零新增；
G4 P1 标定目视门（自车矩形+线带互证，存疑即不绘+toast；**2026-12-16 BEV+相机两部分均证实通过**）；
G5 真实 clip nearest 对齐复核（命中数/文件数、maxΔts；**2026-12-16 通过 300/300、maxΔts=0ms**）；G6 零改动模块 diff 空：useFramePlayer/usePlayback/MultiPointCloudViewer/
projection.ts/PointsMaterial/PCDLoader/Points.ts/PointCloudEngine.ts/CameraCell/QuickAnnotateView/
useCurrentFrames/useOriginalCameraTars/GtBoxLayer/GtPcdLoader/GtRegionLayer/gtColors/gtFlattenRaw/
externalGt/services(api/annotationBosApi/bosDirect)/GtToolbar/GtViewOverlay。

### 12.9 里程碑

P0 注册表骨架+objects3d 插件化（G1/G2/G3/G6+手工零差回归）→ P1 avm 插件（G4/G5+单测）→
P2 四 clip fixture 验收（Fetch 注入复用 M5 证据法）+ 播放/切换/反选全链路回归。