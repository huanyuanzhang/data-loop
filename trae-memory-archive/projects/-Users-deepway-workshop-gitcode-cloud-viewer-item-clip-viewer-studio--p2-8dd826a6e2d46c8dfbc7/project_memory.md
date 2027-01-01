# 项目记忆：Clip Viewer Studio（studio 目录）

> 工作目录：`/data2/yyl_data/clip-studio/clip-viewer/studio`
> 包含两个子项目：`cloud_viewer`（前端）+ `cloud_viewer_backend`（Node.js Express 代理层，端口 3210）
> **核心后端**：Java Spring Boot 工程 adc-data-management，项目地址位于 `/Users/deepway/workshop/gitcode/adc-data-management`，是当前项目的真实后端实现
> **详细知识库文档**：`studio/docs/frontend-knowledge.md` + `studio/docs/backend-knowledge.md`（2026-08-30 生成，含完整架构/API/问题清单，修改代码前先读）

## 项目定位
点云 + 多路相机图像的感知数据回放查看器。数据源：本地目录 或 百度云 BOS 上的 hybrid 标准化 clip（帧数据按传感器打包 payload.tar + index.parquet 记录偏移，读取时 Range GET 拉段切分，不下载整包）；新增支持 label 数据源（通过路由参数 src=label 及 raw URL 获取帧对齐数据）。

## 术语约定（相机分类，后续所有讨论统一沿用）

> 与用户对话时，「主相机 / 次相机 / 主1 / 主2」均为以下固定含义，勿再逐次询问。

- **主相机**：前长焦（`front_long`）+ 前广角（`front_wide`），共 2 路。
- **主1相机** = 前长焦（`front_long`）。
- **主2相机** = 前广角（`front_wide`）。
- 次相机：除上述主相机外的其余全部相机（含 `front_short`、`left_short`、`right_short`、`leftfront_wide`、`leftrear_wide`、`rightfront_wide`、`rightrear_wide` 等）。
- 代码对应：`useFramePlayer.ts` 的 `PRIMARY_CAMERA_IDS = Set(['front_wide', 'front_long'])` 即「主相机」白名单；其余相机走「其他/次相机」策略。

## 次相机作为主视图的播放方案（已与用户确认）

- **起播**：一次性加载 **30 帧**（从当前帧 `currentFrameIndex` 起），前端 loading 等待，加载完才开始播。
- **恢复门槛**：卡顿后恢复播放仅需连续 10 帧就绪，剩余帧不足 10 帧时全部就绪即可恢复，避免末尾卡死。
- **图片**：去 150p 压缩、返回原图。
- **追帧**：批量 POST 每批 7 帧，复用主相机的 `fetchBatchFor` 请求路径，大幅减少 HTTP round-trip 次数，解决串行单帧 GET 导致的卡顿。
- **领先上限（水位）**：**50 帧**。已下载未播放帧数 ≥ 50 就停发下一帧，等播放每 100ms 消费 1 帧腾位后继续。
- **失败帧处理**：下载失败 → 标记失败、不重试、继续追下一帧；播放遇失败帧 → 直接跳过。
- **内存**：已播帧立即 `close()` 释放，只保留「播放指针 + 50 帧窗口」；次相机原图 1920×1536 解码约 11.8MB/帧，50 帧峰值约 590MB，低于 100 帧缓存上限。
- **seek**：先暂停 → 清空该次相机缓存 → 立即显示目标帧单帧 → 用户再点播放时从目标帧重新起播 30 帧 + 追帧（降级使用单帧 GET 路径）。
- **暂停**：停止追帧，缓存 50 帧窗口保留以便续播。
- **切相机 / 切 clip / 切 lidar**：取消在途请求 + 清空对应缓存，防帧串流。

## 核心架构速记
- **前端**：React 19 + Vite 8 + React Compiler + three.js 0.185（引擎移植自 Xtreme1 pc-render）+ Tailwind v4。无路由（计划引入 react-router 作为企业级实践）、无全局状态库（ViewerPage/index.tsx 顶层 15+ useState 集中管理）。图像加载使用 Canvas 绘制 ImageBitmap 渲染多路相机帧；播放 10fps setInterval；点云-图像投影融合（projection.ts，OpenCV rational + Kannala-Brandt 鱼眼畸变）；播放中冻结 3D 面板、停用融合。
- **代理层**：Node.js Express + ESM，BOS 访问走手写 BCE v1 签名 Range GET，负责转发请求到核心 Java 后端并做轻量处理。支持通过 AK/SK 访问 label 数据源（adc-data-label-test 桶），无需额外配置。
- **核心后端**：Java Spring Boot 工程 adc-data-management，所有核心业务逻辑、线程池配置、批量请求处理均在此工程内实现。
- **前后端契约**：types/index.ts 手工镜像；单帧 URL `#` 是 TAR 成员分隔符必须逐段 encodeURIComponent；二进制协议 BIMG=0x42494d47 / SPRT=0x53505254 前后端严格镜像。新增 label 数据源通过 `POST /api/v2/label/index` 和 `GET /api/v2/label/member` 端点获取数据。

## 关键约定
- 前端遵循 `.agents/skills/` 三规范库（vercel-composition-patterns / vercel-react-best-practices / web-design-guidelines），代码注释中显式引用规则编号，新代码需遵守。
- 竞态防护统一模式：版本号 ref + cancelled 标志；相机切换清缓存在 render 阶段同步执行。
- 代理层错误体系：AppError → ValidationError(400)/NotFoundError(404)/BosNotConfiguredError(503)。
- 前端样式坑：@theme inline 必须包 hsl()；reset 必须放 @layer base；html font-size 保持 16px。
- 数据源处理：通过「数据源描述对象」（source）统一管理标准化和 label 数据源，`fetchMemberBytes` 等函数根据 source.kind 路由不同实现逻辑。
- label 数据源的 raw 参数必须进行二次 encodeURIComponent 处理，以确保前端解码后还原原始预签名 URL，避免签名 token 被破坏导致后端 BOS 鉴权失败。
- **PingCode → clip 查询最终方案（2026-10-27 用户拍板，已实施）**：前端直调 `POST /admin-api/data/clip/list-by-source-refs`（adc-data-management 自身 @PermitAll + @TenantIgnore 原生端点，ClipDataController，查本工程库，入参 `{pingCodeNoList:[...]}` 上限 1000，响应 data 直接是 `List<ClipBySourceRefRespVO>` 数组，不经网关、不依赖 adc-data-mining、无需 token，本地/测试/生产均可用）。**前端必须过滤 `processStatus === 'STANDARDIZED'`**（后端不过滤，过滤逻辑在 useClipQueue.ts）。前端函数 `fetchClipsBySourceRefs`（api.ts，base 是 `/admin-api/data/clip` 不是 viz 前缀），类型 `ClipBySourceRefInfo`（types/index.ts）。**已删除**：VizMiningController.java 整个文件、MiningPlatformFeignClient.queryClips 方法及其 3 个 import、前端 MiningClipInfo/MiningClipsQueryData 类型——旧的 mining/clips/query 链路彻底废弃，勿再引用。
- **网关代理链路（历史教训）**：前端不直连 `adc-gw-test.deepway-inc.com`（浏览器无登录态必 401「账号未登录」），网关白名单按路径注册（同前缀 sign-members 放行、mining/clips/query 不放行），新增路径不会自动放行。tag-tree 链路仍走后端 @PermitAll 网关代理（VizAdminProxyService），网关地址/token 配置：`application.yaml` 的 `adc.viz.admin-api-base`/`admin-api-token`（环境变量 VIZ_ADMIN_API_BASE/VIZ_ADMIN_API_TOKEN，当前默认测试 token 24c43fc2…，token 会过期，遇 401 先怀疑 token 失效）。
- 前端错误展示：全局错误走顶部居中 Toast（`components/ui/Toast.tsx` 的 showToast/ToastHost，4 秒自动消失可关闭），不用侧栏底部 error-bar。ToastHost 挂载在 ViewerPage 根部。
- **Dataset 入口（第三种数据源，2026-11-02 已实施，本期仅做"外部平台跳转"方式）**：跳转参数 `?src=dataset&dataset_no=xxx&dataset_version=xxx`（dataset_version 是规范拼写，需求文档里 dateset_version 是笔误）→ 数据源下拉切为 Dataset（三选项：PingCode/BOS/Dataset）、输入框只读预填 dataset_no、自动拉第 1 页并激活第一条 clip。链路：`fetchDatasetClips`（api.ts，GET `/admin-api/data/dataset/clips` + `tenant-id: 1` 头，limit=15，网关层要求必传、后端 @TenantIgnore 忽略）→ `useDatasetClipPager`（游标栈实现上一页/下一页 + 已访问页缓存 + 竞态防护）→ `useClipQueue.applyExternal`（外部入队 + 草稿确认泛化）→ ClipSwitchBar 下拉菜单内 ←页码→ 翻页按钮。**关键决策：接口实际返回含 `bosUrl`（dm_clip.clip_path），直接作 clipRoot 入队，无需映射接口。每页可见数可能 <15：后端按原始条目分页、前端过滤 `bosUrl` 为空/路径重复条目，2026-11-02 用户确认这是正确的过滤，不是 bug，无需修改。手动输入方式（第一种）为后续迭代：类型/草稿/解析已留口子，获取按钮与批量入口暂禁用，届时接新接口放开即可。**
- **label 签名接口白名单规则**：`/admin-api/data/viz/label/sign-members` 作为 @PermitAll 无鉴权接口，必须通过硬编码白名单校验签名范围：仅允许桶名以 `adc-data-label-` 前缀开头、且对象 key 以 `send_label_online/` 前缀开头的路径生成预签名 URL，白名单外路径返回 null 并打告警日志，防止匿名调用方越权签名任意桶任意对象，保障服务账号凭证安全。
- **微前端接入约定（2026-11-03 已实施）**：主应用 adc-portal-admin 基于 wujie 2.0.2 接入当前子应用，子应用无需导出生命周期、无需 UMD 改造，仅通过 `isInWujie()` 识别嵌入环境，嵌入态下自动隐藏顶部项目头（Clip Studio / Perception Data 导航栏），独立运行时头部正常显示，沉浸模式（最大化）功能完全不受影响；嵌入态下自动拦截 `/admin-api` 请求注入宿主下发的 Authorization Bearer token，独立运行时不执行任何注入逻辑。

## 已知重点问题
0. **【归档待修·2026-11-09 头车渲染问题 2】头车的车头偶然多出一个长方体（等用户下载新数据后继续，用户明确表示下载很慢）**：
   - 现象：播放过程中头车车头位置偶然出现额外的长方体。
   - 已完成的数据侧排查（clip_E2521_1927 clip，299 帧全量，pyarrow 逐帧统计）：每帧 lead 条目数全部=1（无多条目帧）；每帧 `platoon_veh_order=0` 的 em 障碍物恰好 1 个；lead 的 perception id（24724）与 em_obstacle 中该 id 全部 299 帧匹配一致、0 失配；与 lead 位置重叠的 em 障碍物每帧也只有 1 个。**结论：本 clip 数据不存在产生重复盒子的前提。**
   - 候选原因（按可能性排序，未证实）：① 头车层被隐藏/未激活的时机——抑制集合 `ctx.suppressedObstacleIds` 由头车层写入，若头车层该帧不活跃（图层面板关掉过/图层重建时序），em 层会把 14m 整车盒画出来，正好覆盖车头+挂车区域；② seek 跳转且头车帧缺失——非连续播放时头车层清空并放弃抑制，em 层补画整车盒；③ 其他 clip 的 perception id 失配（本 clip 无）。
   - 下一步：等用户新数据下载完成后，需要用户提供出现异常的具体帧号（可查该帧数据），或走 TRAE-debugger 运行时调试收集日志定位。
   - 相关文件：`PredictionLeadVehicleLayer.ts`（updateFrame 抑制写入）、`EmObstaclesLayer.ts`（抑制过滤）、`TopicLayerManager.ts`（SUPPRESSING_LAYER_IDS 顺序保证）、`AnnotationCanvas.tsx`（activeLayers effect）。
   - 另：问题 3（是否需要下载新数据/变慢）已答复——**不需要下载任何新数据、无需额外操作、加载基本不变慢**：新 topic 按帧懒加载走同一 TopicFrameCache，管理器对所有 topic Promise.all 并发拉取，后端无硬编码白名单（已确认零改动）；无该数据的旧 clip 自动降级（头车层不画、抑制不生效、em 层照常）。
1. **【归档待修·2026-11-09 深度分析完毕】快速标注画布「只见速度/朝向箭头、不见物体模型」根因（用户要求暂不修复，后续处理）**：
   - 现象：绘制区可见速度箭头与 heading 箭头，但无物体盒子，第 1/2 帧即可复现，问题目标集中在自车左侧。
   - 根因（数据侧）：这类目标是**毫米波雷达点目标**（如第 0 帧 id=25192，pos=(2.73,10.21)，左前方 10.6m，speed≈10.3m/s），感知输出的 `length/width/height` 三边恒为 **0.1（float32 占位符）**、`polygon_point` 角点跨度也只有 0.11m、`fusion_state=2`、仅单传感器 `front_radar`——数据本身无形状信息，并非前端字段解析错误。全 clip 统计：28 个不同 id、423 帧次，左侧 276 / 右侧 147 帧次。
   - 根因（绘制侧放大效应，`EmObstaclesLayer.ts`）：① 幽灵过滤只拦 `id===4294967295 || height<=0`，0.1 高度直接通过；② `BoxGeometry(0.1,0.1,0.1)` 在 100m 场景中亚像素不可见；③ heading 箭头 `max(1.4, length*0.4)` 有最小尺寸兜底、速度箭头只判 `speed>0.1`，两者与盒子尺寸脱钩，导致「大箭头悬空、无盒子」。
   - 次要发现：`message_source=2` 的 V2V 编队车（如 id=24724）`position` 与角点中心相差约 5~6m，疑似 position 非几何中心，盒子位置整体偏后，待一并核实。
   - 待决策：对此类无形状点目标的呈现方式（过滤不渲染 / 专用点目标标记 / 其他），用户尚未拍板。
   - 验证数据：`/Users/deepway/Downloads/error_cache/clip_data/clip_E2521_1927_20261107_20261107105210000_20261107105240000`，parquet 位于 `clip_standardization/20261109121753556/parsed/topics/perception/em/obstacles/data.parquet`（299 帧 2119 障碍物，用 pyarrow 解析）。
1. 代理层无认证 + root/bosPath 无白名单 + startsWith 前缀可绕过（兄弟目录）——安全问题优先级最高
2. 核心后端 P0 阶段 BOS clip 标定参数全部置零 → BOS 数据投影/融合不可用
3. 前端 PCDLoader binary 分支 intensity 偏移 bug；binary_compressed 不解析 intensity（label 数据源会触发此 bug，需修复）
4. 前端透明度滑块无实际效果；着色模式无 UI 入口；融合 lidar 硬编码 front_long
5. 代理层诊断 console.log 生产常开；CORS_ORIGIN 默认 5175 与前端 5182 不一致
6. adc-data-label-test 桶未配置 CORS 规则，浏览器前端跨域直连 label 桶图片会触发 CORS 错误，浏览器地址栏直接输入 URL 不受 CORS 约束可正常查看，需给 label 测试和生产桶配置允许对应源的 CORS 规则才能解决。

## 工程约定
- 传感器名映射表统一抽取至 `clip/sensorRegistry.ts`
- ClipController 采用构造函数注入 `ClipSourceFactory` 模式
- LocalClipSource 实例通过单例模式跨请求复用
- `ClipSource` 接口实现需支持版本和 profile 切换，成员寻址需使用 `index.parquet` 的 `frame_id` 精确匹配
- label 数据源处理：平行新增后端端点，不修改现有 `ClipSource` 接口；Phase 1 忽略 `*_real` 未对齐雷达，只显示 3 路对齐雷达 + 9 路相机
- **快速标注主标注文件存储路径约定**：主标注文件 `fz_annotations.json` 最终存储位置为 `{clip}/gt/fz_quick_label/fz_annotations.json`，与归档目录 `gt/fz_quick_label/v1/` 同级，STS 凭证整目录权限自动覆盖该路径，后端零改动。
- 主画面 MainView 大图与右侧 8 路相机列之间新增可拖拽分隔条，完全复刻快速标注拖拽方案：`railWidth` state + `--rail-width` CSS 变量 + 8px 感应条，拖拽限制在 [15%, 55%]，双击恢复自适应，分隔条样式与快速标注完全一致，默认未拖拽时宽度计算与原有逻辑完全一致，不影响现有功能。
- MainDisplay 大图尺寸监听从仅监听 `window.resize` 改为使用 `ResizeObserver` 监听容器本身，沿用 150ms 防抖，所有容器尺寸变化场景（拖拽左右栏分隔条、收起/展开面板、沉浸模式切换、拖拽主画面分隔条）均可触发大图重绘，解决调整页面宽度时大图不刷新留黑边的问题。
- 九宫格相机视图布局约定：使用 `grid-template-rows: repeat(3, minmax(0, 1fr))` 显式均分容器高度，禁止在 grid 自动行高子项上直接设置 aspect-ratio 反推行高，避免行高测量循环依赖导致卡片重叠；图像区不再强制 aspect-ratio:4/3，改为 flex:1 填满卡片标题条下方剩余空间，彻底解决相机画面底部被裁剪的问题。
- 九宫格相机视图固定顺序约定：从上到下、从左到右的相机排列顺序严格为 FL-WIDE → FL-LONG → FL-SHORT → LF-WIDE → RF-WIDE → L-SHORT → LR-WIDE → RR-WIDE → R-SHORT，通过显式定义的顺序清单对相机列表排序实现，清单外的相机兜底排在末尾。
- 沉浸模式工具栏约定：进入沉浸模式后整条工具栏行（帧翻页器 + 视图切换标签 + 沉浸还原按钮 + Lidar投影按钮）完全隐藏，不占用布局高度，画面区域向上扩展一整行高度；新增独立悬浮 FocusToolbar 组件，收起态仅在顶部水平居中显示玻璃胶囊拉手，鼠标移入后完整工具栏淡入下滑展开，所有原有功能按钮保持可用，鼠标移出后平滑收起，不影响普通模式渲染路径。
- 快速标注漏检标注起/止 heading 独立约定：`AnnotationDraft` 新增 `hdEnd` 字段存储止帧独立朝向，原有 `hd` 字段语义为起帧朝向，拖拽写入、信息栏输入、画布渲染、归档导出全链路按关键帧分发，播放预览时起/止 heading 之间采用最短角线性插值，避免 350°→10° 绕远路；归档时起帧 json 写 `hd`，止帧 json 写 `hdEnd ?? hd`，保证两个归档文件朝向完全独立，旧草稿无 `hdEnd` 时自动回退兼容。
- label 数据源新直连方案边界约定：Java 后端保留 raw 文件下载、hardware_config.json 下载、两 JSON 转换为统一索引的全部现有逻辑，不做任何改动；索引链路单请求峰值内存 <10MB，不会引发 OOM；帧图片/点云字节流不再经过 Java 后端下载解码压缩，改为前端直取，后端仅新增一个薄签名接口（纯字符串计算，零数据下载），将 bos:/ 路径转换为带时效的预签名 URL；直连失败后禁止回退 Java 代理路径，仅展示顶部错误提示，避免 2 万用户场景下 Java 内存溢出；前端直连 BOS 获取原图后保留降采样逻辑，4K 原图按 480p/150p 降采样解码，防止客户端位图内存溢出页面崩溃。
- 刷新按钮样式约定：`.tag-refresh-btn` 不再设置固定 `height: 22px`，按钮高度跟随内部图标自然高度，避免按钮被撑高导致面板整体高度异常，保证「打标面板」和「已打标签」面板高度恢复到预期值。

## 保留项（暂不实施的功能想法）
- **展示 `*_real` 原始雷达点云**（用户明确要求先不做，记为保留项）：label 数据源 clip_raw_data.json 首帧含 11 路 lidar，其中仅 3 路对齐雷达（`front_long_lidar`/`left_lidar`/`right_lidar`）当前被展示，其余 8 路 `*_real`（`front_long_lidar_real`/`front_short_lidar_real`/`left_lidar_real`/`leftfront_lidar_real`/`leftrear_lidar_real`/`right_lidar_real`/`rightfront_lidar_real`/`rightrear_lidar_real`）被 `buildLabelIndex.ts` 的 `isAlignedLidar()` 过滤掉。后续若需展示，需扩展 `buildLabelIndex` 引入 `_real` 传感器的外参对齐（将它们 transform 到车辆坐标系后再渲染），并确认 hardware_config.json 的 lidarParam 是否含这些 `_real` 的外参。过滤逻辑见 `cloud_viewer_backend/src/clip/buildLabelIndex.ts`。

## 部署配置
- 服务器环境：Linux 系统，使用 Docker 和 Docker Compose 进行部署
- 本地数据目录：`/data2/yyl_data/test`，通过 Docker 卷挂载到容器内相同路径
- BOS 配置：使用北京区域 endpoint（bj.bcebos.com），AK/SK 存储在项目根目录的 `.env` 文件中，可访问标准化和 label 数据源
- Docker 镜像加速：配置了多个国内镜像源以解决访问 Docker Hub 超时问题

## Hard Constraints
- 核心后端线程池扩容：vizSegmentExecutor 从 4 线程扩容到 16 线程，vizImageExecutor 从 4 线程扩容到 8 线程 —— 避免服务器崩溃，IO 密集型线程池可安全扩容，CPU 密集型线程池不超过常见服务器核数
- MAX_MEMBER_REFS 从 50 提升到 200，超限抛出明确错误而非静默截断 —— 支持多路相机批量请求，避免请求被意外截断
- BOS 直连模式默认开启：环境变量 `VITE_BOS_DIRECT_MEMBERS` 和 `VITE_BOS_DIRECT_TOPICS` 在 dev/test/prod 三个环境文件中全部设为 true，后续 BOS 数据源的播放、请求 BOS 数据默认走前端直连 BOS 路径，不再走 Java 代理下载字节流；本地数据源 clip 不受开关影响，仍走 Java 后端读取本地文件系统
- 本地开发环境无法通过前端代理直连测试环境接口：本机不在内网，无法访问测试环境的 10.80.x.x 内网 IP 实例，直连测试网关会返回 401 账号未登录，该网络隔离限制无法通过前端代理配置绕过。
- 本地开发环境 Java 服务默认加载 local profile，数据库配置从 Nacos 配置中心拉取 adc-data-management-local.yaml，指向阿里云 RDS PostgreSQL 上的 adc_test 测试库，与测试环境共用同一套测试数据。

## Engineering Conventions
- 多路相机播放统一通过 Canvas 绘制 ImageBitmap 实现，不使用 img 标签动态切换 src —— 保证多路同步播放性能和渲染一致性
- QuickAnnotateView 画布必须配置 OrbitControls 支持用户交互，参考点云模块和 lichtblick 的交互约定：3D 模式左键旋转、右键平移，2D 模式左键平移、右键平移，启用 WASD 键盘平移和阻尼效果 —— 解决坐标轴被裁切、无法移动画布的问题
- EmObstaclesLayer 渲染规范：仅保留绿色 box 填充+棱边、白色 heading 朝向箭头两类元素；移除 polygon 多边形渲染（4 角点矩形与 box 底面投影重合，无额外信息）；移除 measurements 测量点渲染（避免视觉歧义）；移除 velocity 速度箭头渲染 —— 最终视觉简洁无冗余元素，完全对齐用户当前需求
- Heading 箭头渲染规范：使用手动构造的 CylinderGeometry 圆柱体 shaft + ConeGeometry 圆锥 head，完全复刻 lichtblick makeArrow 视觉参数，不使用 THREE.ArrowHelper —— 避免 ArrowHelper 细线 shaft 与 lichtblick 圆柱体 shaft 视觉不一致的问题
- BOS 直连模式 topic 播放门控约定：直连分支不再逐帧查询帧级 LRU 缓存，改为查询整文件索引是否已就绪（下载解析完成或确认整路无数据），从机制上避免 LRU 淘汰导致播放死锁
- 播放中切换视图模式时，必须用新的活跃次相机清单重启合并追帧循环，且起播分支按相机分流：已缓存相机保留缓存从连续段尾部续追，仅新增相机清缓存并阻塞加载 30 帧 —— 避免视图切换后追帧相机清单与播放门控清单失配导致播放永久停止
- QuickAnnotateView 网格渲染规范：完全复刻 lichtblick 实现，以自车原点为中心对称 ±50m 范围，每格 5m，白色线条，附带距离标签标注 ±5m、±15m、±30m、±50m，不渲染同心圆环避免线条过多视觉杂乱；网格开关按钮放置在 3D/2D 视图切换按钮左侧，默认开启，图标使用 lucide-react 的 Grid3x3 —— 完全对齐 lichtblick 网格交互和视觉效果
- QuickAnnotateView Topic 渲染架构采用 namespace 分项显隐设计，完全对齐 lichtblick TopicMarkers 风格：每个 Layer 可声明多个独立 namespace，每个分项对应一个独立 THREE.Group，切换分项可见性仅修改 group.visible 不重建几何；新增分项只需在 Registry 的 namespaces 数组加项 + Layer 内加渲染分支，架构完全不动，面向后续拓展
- EmLanesLayer 渲染规范：拆分为 4 个独立可显隐分项，绘制方式逐项照抄 lichtblick RenderableLineStrip native 分支（原生 1px THREE.Line，非宽线）：深度测试关闭（depthTest=false + depthWrite=false）+ renderOrder=10000+markerId 永远置顶、z=0 不抬升；车道标线白 α0.5（type===1 虚线 1.2/0.8）、中心线红 α0.2 实线、左边界红 α1.0、右边界蓝 α1.0；边界不抽稀且 z 置 0，车道线间距>5m 抽稀
- pnc/planning 已决定不绘制（2026-10-26 用户拍板）：其 parquet 单文件 49.5MB 下载 14 秒严重拖慢起播，pnc_planning 图层已从 Registry/instances/colors/lineRendering 全部移除；真实数据事实：em/lanes 中心线字段名是 `pts_center`（非 center_line），left/right_road_boudary 是扁平点数组（元素直接 {x, y, road_boundary_type}，非嵌套 pts_vehicle_coord），均经 msg_defs.py（send_label_api_4_pingcode/common/msg_defs.py）交叉验证
- QuickAnnotateView 6 路相机条布局规范：右列宽度与主画面 8 路相机完全对齐（弹性比例 minmax(0, 1.55fr) minmax(300px, 0.65fr)，含 ≤1450px 断点规则），排布采用 2 列 × 4 行等高网格，前两路主相机（FL-LONG/FL-WIDE）横跨整行，LF-WIDE/RF-WIDE 并排第三行，LR-WIDE/RR-WIDE 并排第四行，不修改 CameraStrip.tsx 组件结构仅通过 CSS 实现。
- 快速标注归档全量重建约定：提交生成/修正/删除三类操作，均在主文件 fz_annotation.json 写回成功之后，以主文件完整合并结果作为唯一事实来源，通过 BOS LIST 前缀分页列出 gt/fz_quick_label/v1/ 下所有现有文件，与期望集做 diff 后写新文件、删孤儿文件，实现全量对齐自愈；不再使用旧的增量 patch 方式，彻底消除旧状态追踪错误导致的孤儿文件残留问题。
- 编辑已有漏检/误检标注时，点击「起」/「止」切换关键帧焦点，若当前处于暂停态且目标帧号已存在，则自动 seek 到对应帧号，播放中不打断用户寻帧流程，新建标注流程行为完全不变 —— 解决编辑已有标注时点击「止」后播放头仍停留在起帧，直接拖拽触发「止的帧号必须大于起帧」校验报错的交互缺陷。
- QuickAnnotateView 动态相机条布局规范：默认仅展示 FL-LONG 和 FL-WIDE 两路相机上下铺满右侧区域，剩余 4 路相机通过标题栏「+」按钮弹出多选清单添加，新增相机可点击删除按钮移除；布局顺序与全量 6 路展示完全一致，前两路始终整行横跨，后新增相机按规范顺序排列，画布与相机区之间支持拖拽调节宽度，拖拽分隔线默认隐藏仅鼠标悬停时显示，画布与相机区之间视觉空隙保持 8px 不变。
- 数据源输入框按类型分槽持久化草稿约定：将单份 input+batch 状态改为按 BOS/pingcode 两类数据源各自独立存储草稿，切换类型时仅切换显隐槽位不清空任何一侧输入，只有用户真正发起查询（点获取 / 批量弹窗「确定并查询」）后才清空另一类型的草稿，避免未完成查询的输入内容意外丢失。
- 输入框键盘事件防劫持约定：在 OrbitControls 注册之前添加捕获阶段的 keydown 守卫，当事件目标是 INPUT/TEXTAREA/SELECT 或 contentEditable 元素且按键为 W/A/S/D 四个 code 时 stopPropagation()，阻止 OrbitControls 全局监听拦截输入框内的全选/复制/粘贴等默认行为，同时顺带修复输入框打字时误触发相机移动的隐藏问题。

## QuickAnnotateView Topic 渲染架构（高优先级新需求，2026-10-19）

### 需求背景
- QuickAnnotateView 中间的 AnnotationCanvas 当前只画了网格 + 自车方块 + 3 条 demo 感知框，无真实 topic 数据
- 真实 topic 数据位于 clip 目录 `parsed/topics/{分类}/{topic名}/data.parquet`，每行一帧
- parquet 关键列：`frame_id`（lidar 时间戳纳秒字符串）+ `payload_json`（业务数据）+ `message_type`（ROS 消息类型）
- 帧对齐机制：所有 topic、点云、相机共享同一时间轴：frame_id = lidar 时间戳纳秒，各数据源帧率不同，对齐策略为当前播放帧的 frame_id 去 topic parquet 的 frame_id 列精确匹配，找不到取最近邻

### 渲染架构：方案 B（简化版，不走 MarkerArray 中间层）
- 每路 topic 一个 Layer 类，直接 payload → Object3D
- TopicLayer 接口：{ layerId, topics, init(scene, ctx), updateFrame(frameData, ctx), dispose(scene) }
- TopicLayerRegistry：layerId → LayerClass 注册表
- TopicLayerManager：管理活跃 layer 的生命周期（根据可见性创建/销毁）
- 默认启用清单写死 4 路，但通过注册表支持后续扩展

### 已完成实现进度
- 第 3 步：layers 架构骨架全部完成（types.ts / TopicLayerRegistry.ts / TopicLayerManager.ts / index.ts），含 Strategy 接口、依赖注入容器、并发预取、竞态防护
- 第 4 步：3 个 Layer 类全部实现（EgoModelLayer.ts / EmObstaclesLayer.ts / EmLanesLayer.ts），含坐标系变换 helper、增量更新障碍物、车道线重建、资源释放，已注入 Registry 完成对接
- 第 5 步（2026-10-26）：**namespace 分项显隐架构**（对齐 lichtblick TopicMarkers）：types.ts 新增 NamespaceMeta + TopicLayer 可选方法 namespaces()/setNamespaceVisible()；每个分项一个独立 THREE.Group，开关仅切 group.visible 不重建几何；状态存 TopicVisibilityContext.hiddenNamespaces（'{layerId}:{nsId}' 键，XOR 判定可见）；UI 在 TopicListPanel topic 行下展开分项眼睛开关。扩展方式=往 Registry namespaces 数组+Layer 渲染分支各加一项，架构不动
- 第 5 步：**EmLanesLayer 重做为 4 namespace**，绘制方式逐项照抄 lichtblick RenderableLineStrip native 分支（makeLineStrip 无 ribbon 标记 → 原生 1px THREE.Line，非宽线）：depthTest=false + renderOrder=10000+markerId（永远置顶不被网格遮挡）、depthWrite=false、z=0 不抬升（靠 depthTest=false 可见）；颜色照抄：lane_mark 白 α0.5（type===1 虚线 1.2/0.8）、lane_center 红 α0.2 **实线**（源码注释明确）、left_boundary 红 α1.0、right_boundary 蓝 α1.0；点处理照抄 toLanePoints（间距>5m 抽稀），边界不抽稀且 z 置 0；**PncPlanningLayer 已移除**（用户拍板，49.5MB parquet 拖慢加载），经 collectDefaultTopicChannels() 自动流入 /clips/index 白名单与播放门控
- 修复 EmLanesLayer 左右边界/中心线不显示根因（诊断日志证实）：中心线字段名实为 `pts_center`（原代码读 center_line 全空），左右边界是扁平点数组 {x, y, road_boundary_type}（原代码按嵌套 pts_vehicle_coord 读全为 undefined），类型定义同步修正（EmRoadBoundaryPoint 扁平点类型），与 msg_defs.py 消息定义交叉验证一致
- EmObstaclesLayer 新增 velocity 速度箭头分项（2026-10-26，照抄 lichtblick pushVelocityArrowFromFront）：几何=车头前缘 (length/2, 0, 局部 0.2h)、方向=atan2(vy,vx) 减障碍物朝向、长度=clamp(speed*0.45, 0.8, 6)、颜色=995 色速度渐变映射函数 speedToTrajectoryColor，每个障碍物现在渲染 6 类独立颜色子元素：绿色 box 填充+棱边、黄色 id 标签、白色 heading 朝向箭头、速度渐变 velocity 箭头、橙色 polygon 多边形、绿色 measurements 测量点，颜色丰富度大幅提升
- 修复 EgoModelLayer 根因 bug：不再读取 localization/output 的世界坐标写入 scene 位置，自车固定在 scene 原点，与 obstacles/lanes 的相对自车坐标约定对齐，参考 lichtblick EgoVehicles 的 frame_locked=true 设计意图
- 移除 AnnotationCanvas 中鼠标点击后的黄色十字拾取标记，避免干扰视觉
- 移除所有静态 demo 数据：删除 AnnotationCanvas 中写死的静态 egoGroup 红色自车方块、删除 percBoxes 绿色假感知框渲染逻辑、清空 perceptionApi.ts 中的 DEMO_TRACKS 硬编码数据，fetchPerceptionTracks 改为返回空数组，保留函数签名避免 useAnnotation 调用崩溃，所有视觉渲染现在完全由真实 topic 数据通过 Layer 架构接管
- 修复 AnnotationCanvas init effect 反复 re-mount bug：新增 annotationRef 存储最新 annotation 引用，handleClick 通过 ref 读取最新 annotation.onCanvasClick，init effect 依赖数组从 [annotation] 改为 []，符合 vercel-react-best-practices 中 advanced-event-handler-refs 等相关规范
- 修复切换 profile 时 6 路相机画布闪 2 次的 bug：在 ViewerPage 的 source useEffect 入口立即 setDatasetIndex(null)，避免旧 datasetIndex 与新 source 共存时 useCurrentFrames 启动错位 600ms 防抖加载错误帧，消除多余两次闪烁
- 自车模型完全对齐 lichtblick EgoVehicles 设计：引入完整 tractor+trailer 分离常量集，towing>0 时渲染牵引车+挂车两个独立 CUBE，trailer 长度从整车总长反推，trailer 跟随 lidar_trailer_detection.angle 绕 pivot 旋转，新增签名去重机制避免无变化时重复重建，tractor 颜色为红色 0xff0000 alpha=0.5，trailer 颜色为白色 0xffffff alpha=0.4；修复 towing 判定条件过严根因 bug：将 towing === 1 改为 towing > 0，兼容数据中 towing=2 等非零挂车标记值，彻底解决自车反复退化为红色单盒的问题
- 障碍物渲染完全对齐 lichtblick 颜色系统：新增独立 colors.ts 模块，实现 995 色速度渐变映射函数 speedToTrajectoryColor，每个障碍物现在渲染 6 类独立颜色子元素：绿色 box 填充+棱边、黄色 id 标签、白色 heading 朝向箭头、速度渐变 velocity 箭头、橙色 polygon 多边形、绿色 measurements 测量点，颜色丰富度大幅提升
- 后续迭代：根据用户反馈移除了 polygon 多边形、measurements 测量点、velocity 速度箭头三类冗余元素，heading 箭头改用手动构造圆柱体+圆锥完全对齐 lichtblick 视觉效果，最终每个障碍物仅保留 3 类简洁元素；后续再次根据用户反馈移除黄色 id 标签，最终每个障碍物仅保留绿色 box 填充+棱边、白色 heading 朝向箭头两类简洁元素，避免与漏检标注文字标签重合冲突

### 默认可见的 4 路 topic（用户指定）
1. **ego_model** — 派生图层，订阅 `/localization/output`（位姿/朝向）+ `/hmi/vehicle_config`（车长）+ `/perception/em/inner/lidar_trailer_detection`（挂车转向角），渲染自车方块（tractor+trailer 分离）
2. **/perception/em/obstacles** — em/obstacles，渲染障碍物方块 + 朝向箭头
3. **/perception/em/lanes** — em/lanes，渲染车道标线（lane_mark.pts_vehicle_coord 点序列）+ 中心线 + 道路边界
4. **heading** — 不单独做 Layer，作为 EgoModelLayer 内部一部分（从 euler_ypr.x 读 yaw）

### UI 需求：资源面板新增 Topic Tab
- 在资源面板（左侧栏）新增 "Topic" Tab，与其他 Tab 并列
- 列出 clip 所有 topic（从 parsed/topics/ 目录扫描）
- 默认可见的 4 路 topic：有眼睛图标，可切换可见/隐藏，默认可见
- 其他所有 topic：仅列出来，无眼睛图标（暂不可切换可见性）
- 显示时机：仅当用户切换到 "快速标注" 视图时才显示 Topic Tab，其他视图不显示
- 可见性状态驱动 AnnotationCanvas 渲染对应 Layer
- 已完成后端第 1 步初步实现，但代码审查发现 3 个 P0 严重问题：readMeta 全量读盘 OOM 风险、readFrame 无缓存全量遍历性能灾难、topicPath 路径穿越安全漏洞，必须修复后才能进入第 2 步

### 参考项目
- Lichtblick：/Users/deepway/workshop/gitcode/lichtblick
- 参考 convert-topic-3d-mapping.md（topic 与 3D 展示映射清单）
- 参考 packages/suite-base/src/panels/ThreeDeeRender/（Renderer + SceneExtension + Renderable 三层架构）
- 参考 packages/suite-base/src/messageConverters/（按 schemaName 注册的 converter 列表）
- 参考 renderables/EgoVehicles.ts（ego_model 派生图层实现范例）

### 文件结构规划
```
QuickAnnotateView/
├── AnnotationCanvas.tsx          # 画布外壳（保留，内部重构为 Layer 架构）
├── layers/
│   ├── types.ts                  # TopicLayer 接口 + LayerContext
│   ├── TopicLayerRegistry.ts     # layerId → LayerClass
│   └── TopicLayerManager.ts      # 管理活跃 layer 生命周期
│   └── instances/
│       ├── EgoModelLayer.ts      # ego_model + heading 派生图层
│       ├── EmObstaclesLayer.ts   # /perception/em/obstacles
│       └── EmLanesLayer.ts       # /perception/em/lanes
├── topicData/
│   ├── TopicDataLoader.ts        # 按 frame_id 读 parquet 行（后端接口）
│   ├── TopicFrameIndex.ts        # frame_id 最近邻索引缓存
│   └── types.ts                  # 4 路 topic 原始 payload TS 类型
├── AnnotationToolbar.tsx
└── ...
```

### 关键决策（已与用户确认）
- 方案 B：不走 MarkerArray 中间层，直接 payload → Object3D
- heading 不单独做 Layer，作为 EgoModelLayer 一部分
- 暂不做挂车（示例数据无 lidar_trailer_detection topic），只画牵引车方块
- 默认 4 路 topic 写死，其他 topic 仅列出不可切换
- 先移除所有没用的 demo 数据，再接入真实接口数据，分两步执行，每步完成后确认

## Lessons Learned
- 【2026-11-09 已完成】快速标注三大问题修复：① 颜色——`obstacleColors.ts` 新增 SUB_TYPE_COLOR_OVERRIDES（16 个 sub_type 独立颜色，车辆绿色系/自行车青系/锥桶橙系/行人黄），优先查表未命中回退大类；② 挂车——新增 PredictionLeadVehicleLayer（订阅 perception/em/predictionleadervehicle，照抄 lichtblick buildLeadDisplayGeometry 铰接几何：整车中心→后轴→固定尺寸车头 7.975×2.55×3.95 + 挂车货身，tralier_valid/tralier_angle 保留上游拼写），参与误检 3D 拾取（AnnotationCanvas 遍历 em_obstacles + prediction_lead_vehicle 两层按射线距离选最近）；③ 双渲染抑制——LayerContext.suppressedObstacleIds 共享集合，TopicLayerManager 每帧注入并保证头车层先于障碍物层更新（SUPPRESSING_LAYER_IDS），EmObstaclesLayer 过滤被覆盖的整车目标；后端无硬编码 topic 白名单零改动；另加 polygon_point 轮廓线（橙色 LineLoop）。**问题 1 车头悬空已修复**：lichtblick 车头底面公式 `groundZ + 车头固定高/2` 在车高<3.95 时悬空（本数据车高 3.35 悬空 0.3m），有意偏离 lichtblick 改为底面与挂车一致贴地（PredictionLeadVehicleLayer.ts L118-L129），勿"对齐"回去。**z 语义关键**：makeCube 约定传入 z 为盒体底面（内部 +h/2 得盒中心），THREE BoxGeometry 原点在中心，故盒中心 = shape.z + height/2。
- 复刻 lichtblick 渲染必须逐行读源码照抄渲染管线，不能凭调研摘要推测渲染技术：em/lanes 车道线走 makeLineStrip（无 ribbon 标记）→ RenderableLineStrip 的 native THREE.Line 分支（原生 1px 线 + depthTest=false + renderOrder=10000），而非宽线；曾错误地用 Line2 像素宽线复刻导致视觉与 lichtblick 不一致，被用户严厉指出。makeWideLineStrip 才会走 SmoothPolyline 彩带分支，判断依据是 mesh_resource === 'dviz://line/ribbon'
- 播放门控（ViewerPage isTopicHandlesReady）与预取（useFramePlayer）对「某帧某通道无对齐句柄」已放行兜底，新增 topic 到白名单时缺数据的帧不会卡死播放，无需额外改门控
- 向 Registry 的 DEFAULT_LAYERS_META 注册新 Layer + collectDefaultTopicChannels() 收集白名单，是让新 topic 自动接入索引白名单与播放门控的唯一入口，切勿在 useFramePlayer/ViewerPage 硬编码通道列表
- cloud_viewer_backend 是已废弃项目，永远不要做任何修改。真实核心后端是 Java Spring Boot 工程 adc-data-management，所有后端优化必须在 Java 工程内实施
- AnnotationCanvas 的 init effect 依赖 `[annotation]` 会导致 React 开发模式下 double invoke 触发 cleanup 销毁 scene，红车短暂出现后消失，根因是 useAnnotation() 每次返回新对象字面量导致依赖引用变化
- 切换 profile 时 6 路相机画布闪 2 次的根因是 source 变化后未立即清空 datasetIndex，旧 datasetIndex 与新 source 共存时 useCurrentFrames 会启动错位 600ms 防抖加载错误帧，导致额外两次闪烁
- THREE.ArrowHelper 的 shaft 是 1px 细线，与 lichtblick makeArrow 的圆柱体 shaft 视觉不一致，必须手动构造 CylinderGeometry + ConeGeometry 才能完全复刻 lichtblick 箭头视觉效果
- 视频播放失效根因由 commit 5c31e09 引入：该 commit 将单相机播放改为多相机合并播放，未做分片处理导致活跃次相机≥7 路时 7×30=210 refs 超过后端 MAX_MEMBER_REFS=200 上限，触发 400 错误；同时将 isFrameReady 从单相机就绪改为所有活跃相机全部就绪，导致 strict-wait 恢复门槛过高，任何一路慢就全部卡死
- members 接口（POST /clips/members）仅处理相机图像数据，通过 MemberRef(tar, frame) 读取 TAR 包内的二进制帧，不包含 topic 数据；topic 数据走完全独立的 parquet 接口（GET /clips/topic-frame），两个数据源物理隔离，topic 数据无法通过 members 接口获取
- 此前 topic 预取采用逐帧逐路单条 HTTP 请求，30 帧 × 4 路 topic 共 120 次请求，与图片批量请求延迟不对等，导致 strict-wait 播放卡顿；根治方案是新增批量 topic 接口 POST /clips/topic-frames，将 topic 请求次数从 O(帧数×路数) 降到 O(1)，与图片批量请求延迟对齐
- 批量 topic 预取实现时必须包裹 try/catch 异常兜底，否则任意一次 topic 请求失败会直接抛出异常中断整个追帧循环，导致播放几帧后静默退出卡死，必须保证 topic 预取失败不影响主图片追帧流程
- 次相机播放的 resumeThreshold 不能绑定当前选中相机的帧计数，否则在主相机+次相机混合播放场景下恢复门槛会被顶到追帧领先上限 50 帧，导致卡顿后永远无法自动恢复，必须固定为次相机专属的 10 帧恢复门槛
- 播放图片和预取图片底层完全复用同一个批量接口 POST /clips/members，仅 seek 降级场景走单帧 GET /clips/member 接口；播放本身不直接发起数据请求，仅从预取提前填充好的内存缓存中读取 ImageBitmap 渲染
- BOS 直连模式 topic 播放门控约定：直连分支不再逐帧查询帧级 LRU 缓存，改为查询整文件索引是否已就绪（下载解析完成或确认整路无数据），从机制上避免 LRU 淘汰导致播放死锁
- 视图切换后播放永久停止的根因是追帧循环的相机清单与播放门控清单失配：点播放时次相机合并追帧循环以当时的 activeSecondaryIds 启动，切换视图后 coreCameraIds 随视图变更为另一批相机，新清单里的相机从未被追帧导致缓存为空，isFrameReady 持续 false，strictWait 停住等待且恢复门槛永远无法攒够
- EmLanesLayer 左右边界不显示根因：left_road_boudary 和 right_road_boudary 是扁平点数组，元素直接为 {x, y, road_boundary_type}，不存在嵌套的 pts_vehicle_coord 字段，原代码按嵌套结构读取导致所有点解析失败，渲染出 0 条边界线；中心线不显示根因：em/lanes 消息里中心线点序列的真实字段名是 pts_center，原代码读取 center_line 字段得到空数组，中心线渲染条数为 0
- 起播加载慢性能根因：pnc/planning 单 parquet 文件大小 49.5MB，下载耗时 14 秒，em/lanes 单 parquet 文件大小 10.8MB，下载耗时 22 秒，两者串行等待导致总起播耗时超过 23 秒，移除 pnc/planning 图层后不再下载该大文件，起播性能可大幅恢复
- 网关代理链路 mining/clips/query 改为注册中心直连 adc-data-mining 服务后，本地开发环境无法使用该功能（本地 Nacos namespace 无 adc-data-mining 实例），该功能仅在测试/生产环境可用，前端参数拼装逻辑保持不变，后端仅做透传转发，零前端改动
- 本地开发环境无法通过前端代理直连测试环境接口：本机不在内网，无法访问测试环境的 10.80.x.x 内网 IP 实例，直连测试网关会返回 401 账号未登录，该网络隔离限制无法通过前端代理配置绕过。
- 漏检/误检标注编辑交互 bug 根因：打开已有标注文件时播放头被 seek 到起帧，点击「止」切换关键帧焦点时 miss/fp 类型原有逻辑不执行 seek 操作，播放头仍停留在起帧，直接拖拽「止」时触发「止的帧号必须大于起帧」校验报错；同文件内修改（hd）类型切换关键帧时原有逻辑已正确执行 seek 操作，两者行为不对称。
- 快速标注归档删除标注时 DELETE 请求触发 net::ERR_FAILED 根因：BOS 桶 CORS 配置未放行 DELETE 方法，浏览器预检请求被拦截，请求根本未到达服务器，不是 STS 403 权限不足问题。
- 数据源输入框切换类型数据丢失根因：DataSourceSection.tsx 的 handleTypeChange 回调在切换数据源类型时无条件清空 input 和 batch 状态，未对未完成查询的草稿做持久化存储，导致用户未发起查询就切换类型后原有输入内容全部丢失。
- 批量弹窗 ⌘+A 无法全选根因：AnnotationCanvas.tsx 中 OrbitControls 调用 listenToKeyEvents(window) 全局注册键盘监听，three.js 内部 OrbitControls 按 event.code 匹配按键，⌘+A 的 code 正好是 KeyA，命中后执行 event.preventDefault() 拦截浏览器全选默认行为，且未检查 event.target 是否为输入框，顺带导致输入框打字时 WASD 字母会误触发相机移动。
- MainDisplay 大图调整页面宽度不刷新根因：原代码仅监听 window.resize 事件，拖拽左右栏分隔条、收起/展开面板、沉浸模式切换等操作均不触发 window.resize，仅改变容器尺寸，导致 canvas 不重绘留黑边。
- 九宫格相机画面底部被裁剪根因：.cam-frame 强制 aspect-ratio:4/3 算出高度 441px，而 grid 自动行高测量得到的 button 高度仅 329px，frame 底部溢出被 .cam-cell 的 overflow:hidden 裁剪，观感上画面只显示一半。
- 九宫格相机卡片重叠根因：在 grid 自动行高子项 .cam-cell 上直接设置 aspect-ratio:4/3，导致 grid 行高测量依赖内容高度、内容高度又依赖卡片宽度反推的 aspect-ratio，形成循环依赖，浏览器自动行高计算结果极小，卡片实际渲染高度远大于行高，互相重叠。
- VITE_API_BASE 是 Vite 构建时写死进 JS 的常量，前端运行时没有任何环境判断逻辑，生产环境请求到测试网关 adc-gw-test.deepway-inc.com 的根因是生产部署的前端产物使用了测试配置（--mode test）构建，产物内硬编码了测试网关地址。
- 快速标注漏检标注起/止 heading 互相影响根因：AnnotationDraft 数据模型只有一个共享 hd 字段，起拖拽、止拖拽、信息栏输入、画布渲染全链路都读写同一个 hd，导致修改止的 heading 后切回起，起的 heading 也被覆盖。
- 新接口 `/admin-api/data/viz/label/sign-members` 返回 401「账号未登录」根因：该新端点代码已编写完成但未重启/重新部署 Java 后端服务，路由未注册到运行中的进程，未注册路径默认走 Spring Security authenticated() 校验直接返回 401，与已注册且加了 @PermitAll 的正常接口行为不同；该接口是 label 数据源专属接口，仅服务 src=label 链路，其他数据源不会调用它。
- label 签名接口白名单设计根因：该接口是 @PermitAll 无鉴权接口，若不设置白名单，匿名调用方可传入任意 bos:/ 路径让后端用服务账号 AK/SK 生成预签名 URL，越权下载任意桶内任意敏感文件，白名单是安全兜底机制；当前 300 帧样例数据所有路径 100% 命中 `adc-data-label-` 桶前缀和 `send_label_online/` key 前缀，白名单校验完全匹配真实数据布局；白名单校验仅作用于签名接口，label 数据源索引、raw 文件下载、hardware_config.json 下载等其他链路不受影响，白名单外路径签名会返回 null，前端展示失败帧+顶部错误提示，后端打印明确告警日志，行为可控。
- 刷新按钮高度异常根因：`.tag-refresh-btn` 原设置了固定 `height: 22px`，图标本身尺寸 14px 小于文字行高 16.8px，固定高度强制撑高按钮，导致「打标面板」和「已打标签」面板整体高度超出预期，移除固定高度后按钮跟随图标自然高度，面板高度恢复正常。
- wujie 沙箱环境判断时序根因：`window.__POWERED_BY_WUJIE__` 标记在子应用任何脚本执行之前就由 wujie 沙箱注入，不存在判断太早导致嵌入态识别失败的时序问题；控制台默认选中主应用 top 上下文时该标记永远为 undefined，必须切换到 wujie 内部 iframe 上下文才能看到 true。
- 【2026-11-11 标签修改功能设计方案定稿（v5.0）】设计文档：studio/docs/tag-modify-backend-design.md，承载工程 adc-data-mining。核心决策：① 两段式提交——新建表 `infra_tag_modify_record`（唯一新建表），表列存修改后新值、`source_snapshot` JSONB 存原行（后端提交时按业务键查结果表抓拍，前端不传快照），确认后才写 `infra_tag_result`；② 状态机三态 SUBMITTED/CONFIRMED/CANCELLED（数字枚举 1/2/3），无 REJECTED/CONFIRMING——确认冲突（数据被引擎改动）拦截提示、保持 SUBMITTED；并发确认用 `SELECT FOR UPDATE` 行锁；③ **定位机制=业务键，不用行 id、不带 entity_type**：`clip_no + tag_code + tag_value + target_id + 落在 start/end 段区间内的行`；④ 写回规则两类：有 target_id → 逐帧写回（每行继承原 target_id 与帧时间戳，只换值）；无 target_id → 删多行、合并插 1 行新值；⑤ 查询全部来自 `infra_tag_result`（废弃数仓 T+1 分组链路），聚合查询接口按业务键聚合返回、不带行 id；⑥ 幂等=双部分唯一索引（`WHERE record_status=1`）：identity_hash（业务键 SHA-256，防同目标重复在途）+ 新值键（防重复新行，已补 target_id）；⑦ 权限点 mining:tag-modify:create/confirm/query/cancel:any（撤销限本人，管理员兜底）；⑧ 写回结果表固定带 source/result_source=MANUAL_MODIFY（隔离重匹配整批删除的责任边界）、source_id=记录 id、tagger_key=操作人；⑨ 区间前端必填（页面已有 clip 起止帧），时间戳统一纳秒（结果表现状毫秒/纳秒混存需归一化）。关键实测（测试库只读）：target_id 格式 `{帧时间戳}_{目标序号}` 完整串每帧不同、不同 target_id 即不同数据（等值定位）；单帧最多挂 16 个目标；NUMBER 类型标签全部双写 tag_value+tag_value_num；`deleteByEntity` 重匹配按 entity+source 3 字段整批删、写入判重 `deleteByIdentityBatch` 按 9 字段身份+当季裁剪（存在跨季漏删，确认删除应全分区按业务键删）；帧级提交前校验该 clip 有帧数据（dm_clip_frame.frame_ids）否则拒绝，防隐形标签。测试库：pgm-bp1763qy26k5l3j5.pg.rds.aliyuncs.com:5432 adc_test（只读，用户严令禁止任何写操作）。- 【2026-11-12 独立运行态鉴权（方案 D）实施完成】主应用跳转独立打开时无权限的根因：main.tsx 的 fetch patch 仅在 isInWujie() 时注入宿主 token，独立态无任何凭证来源。最终采用方案 D（否决了中继路由方案 C）：主应用登录时已把 ACCESS_TOKEN/REFRESH_TOKEN/TENANT_ID 写入 domain=.deepway-inc.com 父域 Cookie（adc-portal-admin src/utils/auth.ts setToken，注释"供可视化等同域子应用读取"），x 项目测试/生产域名（adc-clip-viewer[-test].deepway-inc.com）同父域可直接读取。实施：新增 src/micro/portalCookie.ts（Cookie 读取/refreshSession 并发单例刷新/会话失效广播）；main.tsx fetch patch 改为双模式——嵌入态仍走宿主 props（原逻辑不变），独立态读 Cookie 注入，响应侧仅独立态捕获 HTTP 401 + 业务 code 401 双形态，刷新后自动重放一次（刷新请求用模块级捕获的原始 fetch 绕过 patch 防递归，且 rawFetch 捕获先于补丁生效）；App.tsx 增加未登录兜底占位页（STANDALONE_AUTH_REQUIRED 由 VITE_PORTAL_URL 是否配置决定，本地未配置不启用门禁维持现状）。嵌入态刻意不读 Cookie 以避免与宿主刷新竞态。刷新接口=主应用同款 POST {VITE_API_BASE}/system/auth/refresh-token?refreshToken=xxx + tenant-id 头，成功后回写父域 Cookie 保持两端一致；"无效的刷新令牌/刷新令牌已过期"时清除 token Cookie。设计文档：studio/docs/auth-cookie-plan.md。主应用零改动；其他微应用接入=复制 portalCookie.ts + 同款 fetch 注入（无需存储键前缀）。
- 【2026-11-12 未登录占位页交互优化】门户 /login?redirect= 仅支持站内路径（permission.ts next({path})），不支持外部绝对地址回跳，登录成功后会停留在门户。修复采用方案 B（主应用零改动）：占位页「前往登录页」新标签页打开门户（target=_blank），本页 setInterval 3s + window focus 双通道轮询 hasPortalCredential()，凭证出现后 location.reload() 整页重载恢复；另加「我已登录，重新检测」手动按钮。文案定稿：标题「访问未授权」，正文「当前会话缺少有效的门户认证凭证，或凭证已过期。请登录门户完成身份认证，系统将自动恢复访问。」。门户支持外部回跳（方案 C，需白名单防开放重定向）定位为二期，暂不做。
- 【2026-11-12 打标面板改造（两级钻取）实施完成】「打标面板」从「车牌直接查标签」改为两级钻取：一级=进行中打标计划分页列表（固定三参 `GET /admin-api/collection/tagging/plan/page?planStatus=2&pageNo&pageSize=20`，useTaggingPlanPager：已访问页缓存零请求+刷新清缓存回第1页），二级=计划详情标签卡片（`GET /admin-api/collection/tagging/plan/detail/{id}`，items 按 (categoryCode, tagCode) 分组复用 GroupCard）。任务状态机 useTaggingTasks：点 chip=起帧（橙色），再点=止帧自动交换 [min,max]，已完成再点=永远开新段（只增不删）；返回/切计划/切切 clip 共用拦截确认弹窗（列进行中任务清单），确认=丢弃全部任务；入库预留 `submitCompletedTag({clipNo, tagCode, tagValue, valueType, startTime, endTime})` 起止纳秒字符串不带计划号、转换仅在提交瞬间。废弃：旧 `POST /collection/tagging/panel` 与 parseClipTaggingParams 车牌解析。切 clip 拦截通过 TaggingGuardApi 注册接入 useClipQueue 的 hasEditingDrafts 链路。
- 【2026-11-12 打标记录（草稿模式）实施完成】打标任务止帧完成 → 生成「草稿」（仅前端内存，不调接口）；「打标记录」子页签（已打标签之后）混合展示草稿+已保存记录，布局对齐已打标签（计数+筛选下拉框+表格），头部「保存草稿」按钮批量入库；草稿不可编辑只能删除；存在草稿时切走拦截确认（与进行中任务同一弹窗，丢弃项清单 DiscardItem[]）。保存=整批失败回滚：按用户决策 `/submit` 接口直接改为批量接口（入参 records 数组，一条是特例，后端单事务），未新增独立批量接口；文档 `docs/tag-modify-backend-design.md` 已升 v5.1：§7.1 批量化 + value_type 扩为 ENUM/NUMBER/**BOOL**（BOOL 的 tagValue 传 "true"/"false"，后端需新增支持）+ 纳秒字符串传输（超 JS Number 安全上限防精度丢失）。后端（adc-data-mining）未实现：前端 `services/tagModifyApi.ts` 以 `MOCK=true` 模块开关运行（内存存储模拟提交/查询+幂等冲突），后端就绪后置 false；操作人由后端从 token 解析，前端不传。任务条组件 TaggingTaskBar.tsx 已删除（chip 橙色高亮+●保留）；submitCompletedTag 占位函数已删。切 clip 守卫升级为 hasDiscard/discardItems/clearDrafts。
- 【2026-11-13 标签修改后端开发 · 用户决策记录】标签修改记录后端（adc-data-mining，submit+page 两接口）开发决策：① 本期只做 POST /tag-modify/submit（批量、单事务整批回滚）+ GET /tag-modify/page，纯记录落库（状态=待确认），确认写回结果表（confirm）、撤销（cancel）均后移；② 权限点（@PreAuthorize / mining:tag-modify:*）本期后端先不加，后续再补上（用户 2026-11-13 明确拍板）；③ submit 校验：必填项+时间区间（纳秒归一、起≤止）+标签定义存在且启用（回填 tagName）+在途幂等（identity_hash 部分唯一索引）；结果表查重留到 confirm 阶段；④ 纳秒时间戳前后端一律 String 传输；⑤ 前端 tagModifyApi.ts MOCK 待后端就绪后置 false；⑥ 建表脚本无 flyway，需在测试库手工执行。协作红线：用户明确批准前不得写代码（曾未经批准提前创建 SQL 文件被用户严厉纠正，文件已删）。
- 【2026-11-13 标签修改提交「合并+查重」规则（用户拍板，替代此前"查重留 confirm"决策）】submit 流程定稿：① 批内合并——同 clip+同 tagCode+同 tagValue+同 targetId 且区间**真重叠**（紧挨不合并）的 CREATE 记录合并为一条（取 min 起 / max 止，链式合并），响应返回合并后列表（条数可能少于提交数）；② 合并后查结果表查重（**查重从 confirm 阶段提前到 submit 阶段**）：同 clip+同 targetId+同 tagCode+同 tagValue+区间**完全相同**（毫秒/纳秒归一后比较）→ 整批报「数据已经存在」；③ 对照在途待确认记录：重叠 0 条→新建；恰好 1 条→**合并更新该记录区间**（identity_hash 重算）；≥2 条→报「已有待确认修改请先处理」；④ targetId 铁律：无 target 只比无 target 行（NULL/空串归一），有 target 精确等值，不同 target 永不合并永不冲突；⑤ 任何一步失败整批回滚。用户已批准开发（2026-11-13「可以开始」）。
- 【2026-11-12 帧号双域约定（反复踩坑，务必遵守）】项目存在两套帧号域：① **播放器/数据域 = 0-based 索引**（currentFrameIndex、datasetIndex.frames[i]）；② **标注/展示域 = 1-based 帧号**（用户看到的「第 1 帧」，annotation.currentFrame、TagRecord.f0、帧选择器）。边界转换集中在 useAnnotation.ts 开头：`const currentFrame = rawFrame + 1`（params.currentFrame 是 0-based，API 暴露的是 1-based）、`onSeek(frame1) => rawSeek(frame1-1)`、`getFrameTimestamp(frame1) => frames[frame1-1].timestamp`。**任何新代码从 annotation.* 取帧号时都是 1-based，展示直接用、存 datasetIndex.frames 必须 -1；反之从播放域传出必须 +1。打标面板改造曾误将 annotation.currentFrame 当 0-based 导致任务条显示双重 +1、纳秒取到下一帧。**
- 【2026-11-23 打标「保存草稿」500 根因与修复（已提交后端 011ff05，用户 UI 验证通过）】`POST /tag-modify/submit` 返回 `{"code":500,"msg":"系统异常"}` 且记录表 0 行，根因是 `TagModifyRecordMapper.lockTargetKey` 用 **`void` 接收 `@Select` 结果**：PG `pg_advisory_xact_lock` 返回 void 类型、pgjdbc 读为空串 String，MyBatis 把 void 当 resultType 去实例化 → `ExecutorException: No constructor found in void matching [java.lang.String]`，非 ServiceException 故走全局兜底 500；触发点在六步裁决**第 4 步加咨询锁（insert 之前）**，故整批回滚零落库。修复=`void`→`String`（返回值无业务含义，Repository L126-128 是 void 包装忽略返回值，无需改）；备选 `Integer` + `SELECT 1 FROM (SELECT pg_advisory_xact_lock(...)) s` 可行，**`Long` 不可行**（`PSQLException: 不良的类型值 long`）。已用 MyBatis 3.5.19 + MyBatis-Plus 3.5.16 双重实证复现。**通用规则：MyBatis `@Select` 方法永远不要声明 void，PG 返回 void 的函数一律用 String 接。** 缺陷由 `88e2e8b 增加打标的功能` 引入，**不是**多值修复 b93c853 的回归。
- 【2026-11-23 打标流程验证指南 + 交接快照已交付】① `studio/docs/tag-flow-verification-guide.md`（studio commit 739f279）：8 章 + **171 条用例**（A 面板18/B 反馈20/C 草稿11/D 保存10/E 批内14/F 在途16/G 校验32/H 多值9/I 类型11/J 展示10/K 摘要11/L 并发8），每条含前置·操作·预期(UI/API/DB)·优先级；§5 接口契约+错误码+curl、§6 六组只读核对 SQL、§7 风险 R1~R15（**R15=void 咨询锁 500，P0 阻断已修复**，2026-11-23 补录）、§8 三轮执行顺序（§8.3 已记 submit 冒烟通过=D01、D/E/F/H/I 组阻断解除、B/K 组仍待 R1 确认）。② `studio/docs/tag-flow-status-handoff.md`：**跨对话交接快照**（已完成事项+commit、500 根因、运行环境、待办决策点、关键文件索引、核心语义速记、协作红线、新对话开场话术）。**新对话接续打标任务时先读这两份文档。** 测试进度：仅完成 mvn compile / 前端 tsc+build / V2 结构核对 / DB 语义直测 6/6 / submit 冒烟（用户 UI 验证），**171 条用例绝大部分未执行**；R1~R14 全部未修复等用户决策。
- 【2026-11-23 adc-data-mining 本地构建/启动的沙箱绕行（已验证）】构建**只构建 server 模块、不要带 `-am`**：`mvn -pl adc-data-mining-server package -DskipTests`（带 -am 会因 `adc-data-mining-api/target/maven-archiver/pom.properties: Operation not permitted` 失败，解除沙箱仍报 TRAE Sandbox hit restricted）。启动必须重定向 nacos 日志，否则 logback 写 `/Users/deepway/logs/nacos/*.log` 被拒导致进程启动即退出：`java -Dnacos.logging.path=/tmp/adclogs/nacos -DJM.LOG.PATH=/tmp/adclogs -jar adc-data-mining-server/target/adc-data-mining-server.jar --spring.profiles.active=dev`（cwd=后端仓根）。**这两个 -D 是助手沙箱专用，用户自己终端启动不需要。** 运行态：后端 PID 36778 端口 8080 日志 /tmp/adc_run.log；前端 cloud_viewer vite PID 29952 端口 **5182**；门户 adc-portal-admin vite 端口 5173。dev profile → Nacos(阿里云 MSE) `adc-data-mining-dev.yaml` → adc_test 库；凭据在 Nacos 本地快照 `/Users/deepway/nacos/config/Config-fixed-cd8d3aee-.../snapshot-tenant/cd8d3aee-.../DEFAULT_GROUP/adc-data-mining-dev.yaml`（`${DB_USERNAME:adc_test}` 取默认值）；本机 **psql 未安装、psycopg2 可用**，只读核对走 Python。前端 `tagModifyApi.ts` **MOCK=false 已切真实接口**。
- 【2026-11-23 打标梳理新发现的前后端契约不一致（未修复，P0 待用户决策）】**R1**：前端 `clipTagSummaryApi.ts#L93` 请求 `GET /mining/clips/tagSummary/byFullGroupKey`，后端 `ClipDetailController` **全仓只有 `/tagSummary/byNo` 与 `/tagSummary/frames`**，vite 代理无 rewrite → 若测试网关部署同分支则「已打标签」刷新必失败、整条反馈链路不可用（B/K 组用例阻断），**需先确认网关实际部署版本**。**R2**：后端 `ClipTagSummaryRespVO.TagGroupVO` **无 targetId 字段**（SQL DISTINCT 折叠多 target），前端 `group.targetId` 恒 undefined → 帧级目标标签反馈丢 targetId → 后端按「无目标」查原行而结果行带 target_id → **30141 拒绝**。**R3**：摘要 level 可为 null，`TagSummaryList.tsx#L210-211` 用 `level.toLowerCase()` 可能 TypeError。**R14**：remark 前端 maxLength=1000（TagSummaryList.tsx#L572）/ DB VARCHAR(512) / 后端无长度校验 → 513~1000 字落库报错整批回滚，用户看到「系统异常」而非友好提示。另：`TagModifyRecordServiceImpl` 当前磁盘用 `parseTagValueConfig`/`tagValueConfig` 命名（早期会话读到的 `parseValueConfigOptions` 已过时，**以磁盘为准**）；`cancelTask` 已实现但全仓无 UI 调用方；confirm/cancel 仍未实现，`source_snapshot`/`confirm_time` 零写入，**所有打标操作都不改变 infra_tag_result**。
- 【2026-11-30 GT 真值标注可视化 · 设计 v17 冻结 + 开发计划已审批，M0 就绪】需求：clip 点云上展示 GT 长方体+框上标签（类别+跟踪ID）+点击框看包裹点云三视图+六路相机 2D 线框+性能优先（只读查看器，本期不编辑）。**两份持久化基线文档（新对话先读，无需旧上下文）**：① `studio/docs/gt-annotation-design.md`（v17 冻结，§0 拍板决策勿再询问）② `studio/docs/gt-annotation-dev-plan.md`（已审批开发计划，含「新会话启动入口 Bootstrap」/文件级里程碑 M0-M5/代码锚点/回归保护/质量规范/验收/风险）。代码根 cloud_viewer/src。核心不变量：框点同帧零错位（纯关键帧 2Hz 播放+点云逐关键帧重载，不继承 frozenLidarUrlsRef 冻结）；单一事实源 zustand v5（7 slice：data/frameClock/camera/pointCloud/annotation/gt/ui，usePlayback/useFramePlayer/useAnnotation 退化行为引擎，禁 useState 镜像桥接）；壳层常驻（ViewerPage 为 layout element 零 remount，CameraStage 留壳层保 video 恒等，左栏/帧条不卸载）；≤2 WebGL context+静止 0 rAF+全 dispose 补 forceContextLoss。路由 createHashRouter+pathless layout route+Outlet（A2），wujie sync=true 沿用。里程碑 M0 状态迁移→M1 路由+数据层+坐标终验→M2 主视图框 GtBoxLayer→M3 三视图 scissor+生命周期→M4 六路 2D gtBoxEdges+失败处理 F1-F4→M5 稀疏可播+GtPcdLoader+性能验收。零改动模块：useFramePlayer/MultiPointCloudViewer/projection.ts/PointsMaterial/PCDLoader/services（api/annotationBosApi/bosDirect）。**关键帧域全派生（kfIndices.length，非写死 60；设计 §4.8 明示「未必60」）**；两处自适应守卫（M5 跳过上限≥派生最大关键帧间隔防 MAX_SKIPS_PER_TICK=50 截断、M1 nearestKeyframe 偶数间隔等距取较早索引）；基础节拍 500ms 为固定观看步率（刻意设计，自然率播放列保留项）。实施澄清（代码实证）：BOS GT 目录发现复用 fetchTree 后端代理（STS 无 LIST 权限，annotationBosApi L201-203；fetchTree/buildFileUrl 支持本地+bos:，零新端点零 Java 改动）；GtPcdLoader 缓存解析后 Float32Array 需 Points.ts IData 类型放宽 number[]|Float32Array（向后兼容）；M0 引入 zustand@^5（未装）+vitest（项目无测试框架）。协作红线：用户明确批准前不写代码；协议证据→分析→拍板→固化；每里程碑边界用户确认+M0 合并前确认。校验数据 /Users/deepway/Downloads/error_cache/ground_truth（60 关键帧/300 帧/1526 框，GT 序号==0-based 索引==front_long_lidar frame_id）。参考项目 /Users/deepway/workshop/gitcode/xtreme1。
- 【2026-12-01 GT 真值标注 M0–M5 全部收敛 + bug1 修复 + 合入 zhy/main_branch（跨对话交接快照）】**状态**：M0–M5 全部完成并经用户确认，tags gt-m1-done=560526d / gt-m2-done=56f060f / gt-m3-done=cd0d942 / gt-m4-done=8fe97a5 / gt-m5-done=61d5cb7（bug1 修复之前）。bug1（切帧点云卡死，THREE.WebGLAttributes「Resizing buffer attributes is not supported」抛错）修复=3adc7fc：Points.updateData 检测 position/color/intensity 尺寸变化→geometry.dispose()+createGeometry() 重建（three 不支持同一 BufferAttribute 换数组尺寸；直接替换 attribute 对象会遗留旧 GPU buffer）。**分支事实（重要更正）**：feat/gt-m0~m5 全部基于 **zhy/main_branch@5f7cb03**（「更新送标状态集，优化接口」）链式创建（m0←zhy 头、m1←m0 头 00fe978、m2←gt-m1-done、m3←gt-m2-done、m4←gt-m3-done、m5←gt-m4-done），GT 链共 34 提交；**用户的主干=zhy/main_branch，不是 release**（曾误判 release 为主干并误合 512568c，用户拍板回退，本地 release 已 reset 到 origin/release=ba763a3）；e3e6478 只是仓库根提交（本地 release 曾停在那里，非 GT 基点）。**合并完成**：zhy/main_branch ff 5f7cb03→3adc7fc（+34 提交/62 文件），树与 m5 头逐字节一致；**未 push**（用户明确「暂不 push」，origin/zhy/main_branch 仍 5f7cb03，本地领先 34）。**门禁（已在 m5 树验证）**：build=tsc -b && vite build 成功；vitest 107 测试/8 文件全过；eslint 基线 **131（110 错 21 警）零新增**；运行时冒烟跨帧 1→6→16→1 几何重建正常、geometries 恒 5、LRU≤5、控制台 0 错误。**M5-10 量化验收全过**（证据 studio/docs/gt-m5-evidence/ 01~13 png）：1x 59 步 avg500ms / 3x avg167ms、rAF max0.5ms、longtask 0、静止 pending0、PCD LRU 8.04MB、bmp 稳定、稀疏间隔 60 无截断、版本切换重吸附 150→151 / 116→86 tie-break、失败 [86,296]+toast「1 帧 GT 加载失败」不阻塞。**附加修复**：GtAnnotationView 主体渲染条件 status.kind==='ready' && domain（store.gtStatus 跨路由持久化，陈旧 ready 抢跑重挂致 context 重复创建；dev StrictMode 瞬态 peak 4-5 是伪影，生产=2）。**待办**：① 用户说「有以下几个 bug 和修改点」但只给了 bug1，**bug2+ 尚未提供，等用户继续**；② push 时机由用户决定；③ studio/docs/gt-annotation-design.md、gt-annotation-dev-plan.md、gt-m1/m3/m4/m5-evidence/ 均**未跟踪**（入库仅提议未被请求）。**环境**：dev server localhost:5182（后台常驻勿重启）；headless Chrome CDP 9224 page target 746B7931FC1EB7EF57DC2DBA51B1716E；验收主脚本 /tmp/cdp-m5.mjs（phases=setup|play|mem|fixture，Fetch 拦截注入稀疏版本 20261126/损坏 JSON）、跨帧复核 /tmp/m5-bug1-final.mjs（reload→ready→FIND store→ENGINE_FIND→seek→snap）。**探针纪律**：必须等 gtStatus.kind==='ready' && gtObjects.length>0 再 seek；three 自建 canvas 无 __reactFiber$，须从 .gt-main div 上溯 fiber 全树找 store（pendingProps.value 三函数特征）/engine（pointsGroup+renderer+annotateGroup）；canvas.toDataURL 不可靠（preserveDrawingBuffer=false）；度量过滤 p.completed（引擎自带默认空 Points）。**红线不变**：里程碑边界等用户确认才打 tag；原子提交 feat(gt-mN)/fix(gt-mN)；git 写操作用沙箱外单条命令 cwd=clip-viewer（repo 根）、git add 用 src/... 相对路径；未经明确请求不 push；禁 useState+useEffect 镜像 store；§5.1 零改动模块 diff 必须空（Points.ts/PointCloudEngine.ts 不在清单）。**新对话开场**：先读本记忆 + studio/docs/gt-annotation-design.md（v17 冻结）+ gt-annotation-dev-plan.md（§4 任务源），确认 git 分支=zhy/main_branch@3adc7fc，然后等用户给 bug2+ 或新指令。
- 【2026-12-01 播放条 UI 优化（优化1+2）实施完成，未提交等用户确认】**分支更新**：zhy/main_branch 已与 origin 同步，HEAD=8e6096b「GT真值标注功能-阶段1-完成」（3adc7fc 之上，两份设计文档+m1/m3/m4/m5 证据已入库，快照「未跟踪/未 push」待办闭环）。**优化1**：global.css `.tag-track-wrap{display:none}`（TimelineBar JSX 保留）+ `.timeline` 112→64px，全模式生效。**优化2**：GT 态头部 FrameToolbar 整行隐藏（VP `frameToolbar=isGt?null`+删 handleExitGt；VL `frameToolbar!=null&&` 条件渲染整块含 FocusToolbar）；GtToolbar title 条=左缘 GtBackButton(useNavigate '/')+版本/显隐开关+`.gt-title-sep`+**现有 Pager 原样**(←序数k/N→，showPlay=false 无播放钮)+FocusModeButton；删「对象/关键帧」两计数与 objectCount/ordinal/kfTotal 三 props（序数改 store 派生 kfIndices.indexOf(currentFrameIndex)）。**用户修正红线**：title 右侧不要新造播放控制组（播放/暂停/倍速一律不加），只要现有 Pager 效果；沉浸保留放 Pager 右侧（已拍板）。**接线**：viewerStore.ViewerEngines 加 `gtPlayback:{togglePlay,seekOrdinal}|null`；VP **useEffect 内** registerEngines（render 阶段传捕获 ref 的回调触发 react-hooks/refs 新增 error，已踩坑修正）；GtToolbar 经 useViewerEngines 消费复用 handleTogglePlay/handleGtSeek（次相机编排/播放锁/末帧重播语义不变）；SpeedDropdown 未导出未搬移。**门禁**：build ✅ lint 131 基线零新增 ✅ test 107 ✅。**浏览器验收全过**：两态底部 64px+标签帧条 none；GT 头部消失、title 布局正确、计数 0；步进序数±1 与底部「关键帧 k/N」同步、首帧 prev 禁用；底部播放时 Pager 同步推进、暂停停住；沉浸进入 aria-pressed=true/Esc 退出；返回保留帧索引（帧7→普通 7/300）；普通态 toolbar/Lidar投影/沉浸/ViewTabs 回归正常。**改动文件**：styles/global.css、styles/annotation.css（删.gt-count 加 sep+`.gt-title` 作用域紧凑 .btn.small 20px/.pager/.frame）、store/viewerStore.ts、pages/ViewerPage/index.tsx、pages/ViewerPage/layout/ViewerLayout.tsx、pages/GtAnnotationPage/components/GtToolbar.tsx、pages/GtAnnotationPage/index.tsx。计划文件 studio/.trae/documents/gt-playbar-ui-optimization.md。**待办**：用户确认后原子提交 `feat(gt): 播放条 UI 优化（隐藏标签帧条降高 + GT 头部 Pager/返回/沉浸并入 title 条）`（git 写操作沙箱外单条命令 cwd=clip-viewer）；后续 bug 继续等用户。
- 【2026-12-16 avm GT 新类型分析收敛 + 用户拍板（未写代码）】示例 /Users/deepway/Downloads/avm_gt（4 clip）：gt/avm/{ver}/ 逐帧 labelme 6.3.1 JSON（shapes=linestrip left/right、960×960 像素、10Hz、含空 shapes 帧）；仅 E2507 随附 avm/*.jpg+bev_lut.npz。**npz 实测**：types/offsetw/offseth=BEV→3 路 around 鱼眼拼接表（左栏六路 pinhole 用不上）；fingerprint=JSON 字符串（scope 12000mm/960→0.0125m/px；vehicle 2600/6240mm 与自车黑矩形 210×500px 互证→原点=后轴于(480,960)、+x 上 +y 左、z=0，**原点约定系推断待 P1 目视验证**）。**用户拍板**：① 只绘在 GT 页左栏相机图（六路+焦点大图），点云不绘但**保留纯点云**（needsPointCloud=true）；② **无 npz→toast+不绘 GT**（无默认标定回退）；③ 空 shapes/无 GT 数据→toast（帧序数去重）；④ 架构**一步到位插件注册表** GtTypePlugin{type,align,parse,isEmpty,needsPointCloud,assets,View,ListPanel,selectableIds}+payload 判别联合入 store+3D 组件收窄 selector selectObjects3d()；⑤ 未来一段时间仅 left/right linestrip。**渲染链**：shapes px→米制(fingerprint)→projectPolylineToCamera(projection.ts L521)→drawAnnotationPolylines(canvasDraw L303)→CameraCell；npz 浏览器解析用 three 自带 fflate+npy 头 UTF-32LE 字符串，不引 numpy。**对齐风险**：avm 相机钟 10Hz ts 未必精确匹配主时间轴+seq 为自身序数→per-type align policy（nearest±50ms、seq 校验关），P1 真实 clip 复核。**里程碑**：P0 注册表骨架+objects3d 插件化（行为零差，门禁 build/107 测试/lint131）→P1 avm 插件→P2 四 clip fixture 验收（Fetch 注入复用 M5 证据法）。externalGt 白名单无 avm 待确认。红线：用户批准前不写代码。
- 【2026-12-16 avm GT 设计 v18 定稿 + P0 实施完成（未提交）】**新增拍板**：⑥ 三视图槽**保留空槽**（布局零改动）；⑦ avm 线带**复用「2d」开关 showGt2d，默认 false 不变，其他不变**（GtToolbar/GtViewOverlay 按钮零改动）；⑧ 批准并开工 P0。**规格固化** studio/docs/gt-annotation-design.md §12（v18，L482-579）。**P0 已完成**：新增 gt/gtPluginRegistry.ts（GtFramePayload 判别联合 P0 仅 objects3d、GtTypePlugin{kind,align,parse,isEmpty,needsPointCloud,selectableIds}、objects3dDefault 包装 sanitizeGtObjects、resolvePlugin=专用??默认、EMPTY_OBJECTS/EMPTY_PAYLOAD 稳定引用）；GtFrameAligner 增 AlignPolicy（exact 缺省逐字保留 + nearest BigInt ns 二分±容差分支已实现待 P1 用）；gtSlice gtObjects→gtPayload/setObjects→setPayload + 导出 selectObjects3d；GtFrameLoader LRU/inflight/fetchFrame/fetchWithRetry 改 payload、parse 走 resolvePlugin(type)、discoverVersions 传 plugin.align；useGtFrame EMPTY_PAYLOAD；6 消费组件换 selectObjects3d（GtMainView 含 focusObject getState 收窄）；index.tsx 自动反选改 resolvePlugin(type).selectableIds；GtFrameLoader.test 断言 objectsOf 收窄。**门禁实测基线更正**：vitest **198 测试/13 文件**全绿（旧记忆 107/8 已过时）；eslint 全仓 **129（108 错 21 警）**、P0  touched 13 文件**零告警**；build ✅；零改动模块对 HEAD diff 空 ✅。**注意**：工作树含前里程碑未提交存量改动（如 GtObjectList 空态归因 emptyHint 块），git diff 对 HEAD 会混入存量，P0 增量仅 13 文件清单。**P1 待用户另行开工指令**（avm 插件/avmBevCalib npz fflate 需显式提升直接依赖（three 0.185 无 deps，fflate 现为传递依赖）/AvmShapeList/GtCameraGrid avm2d 分支 showGt2d 门控/ViewerPage labelsPanel=plugin.ListPanel/isEmpty toast 序数去重）。
- 【2026-12-16 avm GT P1 实施完成（未提交，G4 目视门/G5 真实 clip 对齐门留用户验收）】**新增文件**：gt/plugins/avmPlugin.ts（parseAvmShapes 单参 raw：帧级抛错/shape 级跳过/空 shapes 不抛错；id=`${label}#${原始数组序号}`；avmCameraOverlays px→米制 x=(originV−v)·s,y=(originU−u)·s,z=0，left=#22c55e/right=#f97316/兜底#94a3b8，选中 lerp0.6+宽 3；align nearest±50ms crossSeq=false；needsPointCloud=true）、gt/avmBevCalib.ts（parseBevCalib 纯函数：fflate unzipSync→fingerprint.npy→npy 头 latin1 descr '<U'→DataView 手动 UTF-32LE 码点解码（不依赖 ICU）→JSON.parse→task.scope_width/width/height；ensureAvmCalib 版本级缓存含 null+在途去重+缺失 toast 一次，永不 reject）、gt/gtListPanel.ts（lazyPanel=React.lazy+Suspense fallback null，**断 registry↔组件↔gtSlice↔registry 静态循环依赖**，objects3d 默认 ListPanel 也走 lazy）、components/AvmShapeList.tsx（镜像 GtObjectList：搜索+色点行+activate=selectObject+focusObject 桥 avm 落空 no-op+空态归因梯）。**契约扩展**：GtFramePayload 增 avm2d{shapes,calib}；GtTypePlugin 增 ListPanel/assets.ensure(GtAssetContext{type,version,fetchAsset})/cameraOverlays→GtCameraOverlays{lines,colors,widths,ids,centers}；EMPTY_SHAPES 稳定引用+gtSlice.selectAvmShapes。**接线**：GtFrameLoader 增公开 fetchAsset（rawFetch signal 改可选）；useGtFrame attempt 内 avm payload→assets.ensure 合并 calib 再 setPayload+settleGtFramePart，isEmpty toast「当前帧无 GT 标注」info 3s 按序数去重（emptyToastRef，applySwitch/deps 重建 clear；**仅 avm2d kind toast，objects3d 空帧零差**）；GtCameraGrid 主叠画 memo avm2d 分支（showGt2d 门控默认 false，resolvePlugin(gtType).cameraOverlays）；ViewerPage labelsPanel=resolvePlugin(gtType??'').ListPanel（删 GtObjectList 静态 import）。**实证**：npz 路径=gt/avm/{ver}/avm/bev_lut.npz；fingerprint.npy=<U1732 shape()；task.scope_width=12000mm/960px→0.0125m/px、originU=480/originV=960；E2507 6 帧全空 shapes，其余 3 clip（E2521/E2511/E2523）15/6/8 帧无 npz。**依赖**：package.json fflate ~0.8.2 显式直接依赖（锁文件 0.8.3 不变）；npm install 顺带修复锁文件缺失 vitest 5.1.2 dev 依赖树（+308 行，sourcemap-codec 1.5.5→1.6.0）。**门禁**：build ✅；vitest **229/15 文件**（+31：avmPlugin.test 17/avmBevCalib.test 10 含 zipSync+npy UTF-32LE 合成 roundtrip/GtFrameAligner.test +8 nearest 策略）；eslint 新文件零告警，ViewerPage 1 错（L469 refs）3 警（framePlayer deps）为基线存量未触碰行。**坑**：① GtDomain 字段=tsToIndex/indexToOrdinal（无 indexToPath）；② 10Hz 帧域+50ms 容差下任意 ts 必命中某帧，超容差测试须用稀疏 500ms 帧域；③ TS5.9 Uint8Array<ArrayBufferLike> 非 BodyInit，Response 体用 bytes.slice().buffer as ArrayBuffer；④ eslint no-unused-vars 不豁免 _ 前缀参数，parse 收单参（契约双参赋值兼容）。**零改动核对**：useFramePlayer/projection/CameraCell/引擎/services/GtToolbar/externalGt 未触；GtViewOverlay 等 diff 为 P0 存量。**待办**：G4 目视门（BEV 图与相机线带对照验原点推断）+G5 真实 clip nearest 复核+externalGt 白名单 avm 确认→P2 fixture 验收；未经请求不 commit/push、不擅自 P2。
- 【2026-12-16 G4 目视门 BEV 部分证实通过（零代码改动）；相机线带部分阻塞待真实 clip】离线 Python（PIL+numpy，**无 scipy**）实测 E2507 BEV jpg：纯黑(max≤5)自车连通矩形 u∈[376,583] w=208、v∈[460,959] h=500、实心度 0.999、中心 u=479.5 → 与 width_mm2600/rear_wheel_to_head6240 换算 208×499@(480,960) 误差≤1px，**原点=后轴 @(480,960) 成立**；fingerprint 三鱼眼外参 left ty=+1.436/right ty=−1.435/front tx=+6.51 证 +x 前/+y 左；vehicle.rear_axis_height=0 证 z=0；帧间路面 NCC 模板匹配 dv≈+27px/帧、du=0（场景下移=自车前进）证 +x 朝上（**周期虚线图案会别名误匹配 ncc≈0.72，须用非周期路面 patch ncc≈0.94**）；他 clip left/right 线带分居自车两侧 ±1.75m（3.5m 车道）起点贴底边。avmPlugin/avmBevCalib 变换与证实约定一致→**零代码改动**。证据 overlay /tmp/g4_out/*.png、脚本 /tmp/g4_bev.py+g4_bev2.py（tmp 可清可复跑）。**样本目录名带 clip_ 前缀**：clip_E2507_2808_20260921…/clip_E2521_1041_20261107…(15帧)/clip_E2521_1041_20261116…(6帧)/clip_E2521_2288_20261109…(8帧)（旧记忆 E2511/E2523 名误）。**阻塞**：4 clip 仅 gt/（无 clip_standardization/相机图）→G4 相机线带目视对照+G5 nearest 复核无法跑，待用户给真实 avm clip 或并入 P2。设计 §12.1/§12.8 已更新证实状态。
- 【2026-12-16 G4 相机部分+G5 通过（真实 BOS clip），G4 全门闭环零代码改动】**关键更正：本地 avm_gt 样本=gt/ 部分抽取**；BOS 真实 clip 逐 clip 带 avm/bev_lut.npz+逐帧 jpg+全量 JSON（E2521_1041_20261107：300/300/300，npz 4.40MB；本地仅 15 JSON 无 avm/）。**BOS 路径范式** bos:/adc-data-process-prod/clips/l4/{YYYYMMDD}/{E####_####}/clip_{同名}（5182 独立入口 BOS 输入+获取即可，/admin-api vite 代理测试网关无需门户 token；**5173 门户 dev server 未运行**非登录墙）。**G5**：kfIndices=300/文件300/tsToIndex=300/maxΔts=0ms（GT 钟==主钟逐条相等，nearest 退化 exact）；calib=(0.0125,480,960)；空帧298 toast「当前帧无 GT 标注」✓；反选 left#0→5 路提亮✓。**G4 相机目视**：焦点 front_wide 绿/橙贴本车道左右边线、left_short/right_short（**该 clip 侧短焦为鱼眼圆形成像**，投影模型匹配故弧线贴地）无镜像、起点近自车侧。**取证通道**：headless Chrome CDP 9224 常驻（--headless=new --no-sandbox --user-data-dir=/tmp/g4-chrome，内置浏览器面板离屏无法截图故不用）；Vite dev 页面内 `await import('/src/store/viewerStore.ts')` 拿活体 store getState() 探针范式成立；证据 /tmp/g4_cam/（gt_full.png/cam_*.png/cam_selected.png/g5.json）。**待办**：P2 四 clip fixture 验收+全链路回归待用户批准；externalGt 白名单 avm 确认仍留；未经请求不 commit/push。
