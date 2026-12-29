# AGENT.md — clip-viewer 知识库入口（AI Agent 必读）

> 本文件是其他 AI Agent 理解本项目的**唯一入口**。先读本文件，再按需跳转专题文档。
> 所有结论均基于真实代码勘探，引用路径可跳转验证。

## 1. 项目一句话定位

**clip-viewer（工程名 cloud_viewer）是自动驾驶数据闭环中的「clip 查看器 + 快速标注工作台」前端 SPA**：加载标准化 clip（多路相机图片 / 激光点云 / topic 感知数据 / 相机视频）做多路同步播放与 3D 可视化，提供 GT 真值查看、漏检/误检/修改快速标注（BOS 直传 + 归档 + 平台回传）、打标计划执行与标签反馈确认（对接 adc-data-mining）。以 wujie 微前端嵌入 adc-portal-admin 主应用，也支持独立域名运行（父域 Cookie 鉴权）。

- 前端主体：`studio/cloud_viewer`（React 19 SPA，226 个 src 文件）
- 附带遗留 Node 后端：`studio/cloud_viewer_backend`（Express BOS 下载代理，37 个 src 文件；**当前前端主链路已不调用**，见 04 文档）
- 技术栈：React 19.2 / react-router-dom 7.18（HashRouter）/ Zustand 5.1（每实例 store）/ Three.js 0.185 / Tailwind CSS 4 + Radix UI / Vite 8.2 + React Compiler / TypeScript 6.0 / Vitest 5.1 / hyparquet + fzstd（浏览器端 parquet/zstd 解析）
- 后端依赖：**adc-data-management**（viz 包 `/admin-api/data/viz/**` 索引/签名/文件 + 原生 clip/dataset 端点）、**adc-data-mining**（`/admin-api/mining/**` 标签摘要/修改/标签树）、**adc-data-collection**（`/admin-api/collection/tagging/plan/**` 打标计划）、adc-portal（refresh-token）、开放平台（/open，HMAC 签名，模块预留）

## 2. 路径约定（全知识库通用）

项目根：`/Users/deepway/self-test/data-loop/cloud_viewer_item/clip-viewer`
（注意：仓库根下只有 `studio/` 与 `.APP_META/`，**前端工程实际位于 `studio/cloud_viewer`**，不在根目录）

| 缩写 | 展开 |
|---|---|
| `F` | `studio/cloud_viewer`（前端工程根） |
| `S` | `studio/cloud_viewer/src` |
| `B` | `studio/cloud_viewer_backend/src`（遗留 Node 后端） |

例：`S/services/api.ts` = 项目根 + 缩写展开拼接。行号以勘探快照为准，可能随代码演进漂移，定位以函数名/组件名为准。

## 3. 文档导航（按需读取）

| 文档 | 内容 | 什么时候读 |
|---|---|---|
| [01-overview.md](01-overview.md) | 定位、技术栈版本、目录结构、启动/构建、双运行态 | 初次接触项目 |
| [02-architecture.md](02-architecture.md) | 渲染引擎/播放器/布局系统/请求层/状态管理 + lichtblick 关系 + wujie 微前端 | 改代码前理解架构约束 |
| [03-data-model.md](03-data-model.md) | 核心 TS 类型（索引/帧/标注/GT/topic/标签）、8 slice 状态结构、BIMG 协议 | 涉及数据结构/状态字段 |
| [04-api.md](04-api.md) | 前端路由清单 + 16 个 service 模块（+topicData 子层）端点全清单 + 后端消费矩阵（viz 签名/索引确证） | 对接接口/改 service |
| [05-business-flows.md](05-business-flows.md) | 6 大核心流函数级调用链 + mermaid 时序图 | 理解/修改业务逻辑 |
| [06-data-flows.md](06-data-flows.md) | 数据加载五通道、缓存层级、bosGate 并发闸门、fetch 拦截器、错误处理 | 排查加载/播放/鉴权问题 |
| [07-config-deploy.md](07-config-deploy.md) | vite 配置、4 套 env、Dockerfile/nginx、CI 构建脚本、docker-compose | 改配置/排障/部署 |
| [08-glossary.md](08-glossary.md) | 领域术语表（clip/profile/成员句柄/BIMG/strictWait/GT/漏检…带代码锚点） | 遇到不懂的黑话 |

## 4. 模块地图（速查）

```
clip-viewer/
├── .APP_META/build.sh            # 公司 CI 构建脚本（nvm22 + pnpm + build:prod_s）
├── studio/
│   ├── docker-compose.yml        # frontend(80) + backend(3210) 本地编排
│   ├── docs/                     # 20+ 篇设计文档（播放优化/GT 标注/打标工作台/鉴权 Cookie…）
│   ├── debug-*.md                # 4 篇排障记录（BOS GT 加载/视频叠加/视频卡 loading…）
│   ├── cloud_viewer/             # ★ 前端主体（F）
│   │   ├── vite.config.ts        # dev 5182 + /admin-api 代理测试网关
│   │   ├── .env / .env.test / .env.prod / .env.prod_s
│   │   ├── Dockerfile / nginx.conf
│   │   └── S/
│   │       ├── main.tsx          # 入口：全局 fetch 鉴权补丁 + 401 刷新重放
│   │       ├── App.tsx           # 鉴权门禁 + parseEntrySource + HashRouter
│   │       ├── micro/            # wujie 宿主适配 + 门户父域 Cookie/会话刷新
│   │       ├── store/            # viewerStore 工厂 + 8 slices + Provider/绑定
│   │       ├── services/         # 16 个 API/数据通道模块 + topicData/ 子层
│   │       ├── hooks/            # 19 个行为 hook（播放器/队列/标注/GT/分页…）
│   │       ├── engine/           # Three.js 点云引擎（PointCloudEngine/PCDLoader/Points/PointsMaterial）
│   │       ├── pages/ViewerPage/ # 主页面壳层 + layout/ + components/（sidebar/toolbar/timeline/views/workbench/tags/preview…）
│   │       ├── pages/GtAnnotationPage/  # GT 真值标注视图 + gt/（Loader/Aligner/插件/层）
│   │       ├── types/            # index.ts（索引/数据源）+ annotation.ts（标注）
│   │       ├── components/       # 点云查看器 + ui/（Radix 封装 + Toast）
│   │       ├── layouts/MainLayout.tsx
│   │       └── utils/ styles/ lib/
│   └── cloud_viewer_backend/     # 遗留 Node BOS 代理（B）
│       └── B/                    # app/server/routes/controllers/clip/bos/services/config
└── package-lock.json             # 根占位（无 package.json）
```

## 5. 十条关键架构事实（改代码前必知）

1. **每实例 Zustand store，否决模块单例**：`S/store/viewerStore.ts` createViewerStore 工厂合并 8 slice；`ViewerStoreProvider` useState 惰性创建；行为引擎句柄（framePlayer/annotation/playback/gtPlayback）放 **engines 非响应式槽位**，registerEngines 用 Object.assign 原地更新不调 set（`S/store/viewerStore.ts` L67-85）。
2. **全局 fetch 补丁是唯一鉴权入口**：`S/main.tsx` L36-83 拦截所有 `/admin-api` 请求注入 Authorization/tenant-id；嵌入态取 wujie props，独立态取父域 Cookie；独立态 401（HTTP 或业务码双判）→ refreshSession 并发单例刷新 → 重放一次。各 service 分散用原生 fetch，**没有 axios**。
3. **数据源判别联合收敛分支**：`DataSource = ClipDataSource | LabelDataSource`（`S/types/index.ts`）；`deriveSource` 纯函数在 data slice action 内同步重算（避免 selector 每渲染新对象）；读取分支收敛于 `S/services/api.ts` fetchMemberBytesBySource 一处，上层渲染/播放策略完全复用。
4. **BOS 直连是主数据通道**（`VITE_BOS_DIRECT_MEMBERS/TOPICS=true` 全环境开启）：图片/点云走 sign-members 预签名 + Range GET（`S/services/bosDirect.ts`），topic 走 sign-topics + 整 parquet 下载浏览器解析（`S/services/topicData/BosTopicReader.ts`），视频走 sign-file + `<video src>` 流式；Java 不经手字节流。label 数据源天然直连且**严禁回退 Java 代理**（OOM 风险，`S/services/labelDirect.ts`）。
5. **bosGate 并发闸门防饿死**：浏览器同 host ~6 连接；`S/services/bosGate.ts` 模块级信号量 MAX_TOTAL=6 / MAX_PREFETCH=3，优先级 gt > current > prefetch，当前帧保留专用槽。仅约束直连 BOS 字节请求，签名接口不入闸。
6. **播放是「主时钟 + 多路缓存门控」**：usePlayback rAF 累加器 100ms/帧（GT 500ms）；useFramePlayer 多相机分区 LRU（主 300/次 100）+ 合并追帧 + 水位线 4 帧续传；strictWait 未就绪停播、resumeReady 连续 10 帧就绪恢复；topic 门控按 `/clips/index` 返回的对齐句柄查本地缓存（零网络），句柄缺失放行防死锁（`S/pages/ViewerPage/index.tsx` isFrameReady/isTopicHandlesReady）。
7. **视频优先（R8）**：主画面检测到视频（含加载中 expected）即暂停图片预取链、放宽播放门控、小图冻结；仅确认缺失/失败才降级 canvas 恢复图片机器（`S/pages/ViewerPage/index.tsx` videoModeActive + `S/hooks/useCameraVideo.ts`）。视频是从属渲染器：useVideoSync 以 pts 表权威 resync + 250ms 漂移检查。
8. **CameraStage 壳层常驻**：grid/main 视图与 GT 路由切换用 display:none 而非卸载，video 节点恒等，杜绝黑屏/闪烁/重复请求（`S/pages/ViewerPage/index.tsx` L1338-1357）；HashRouter pathless layout route 使 ViewerPage 跨路由零 remount（`S/App.tsx`）。
9. **标注持久化双轨**：bos:/ clip → STS 凭证 + BCE v1 签名直传主文件 `gt/fz_quick_label/fz_annotations.json`（读-改-写全量覆盖）→ 全量重建时间戳归档 v1/ → 平台回传登记 GT 产物；本地/label → localStorage（`S/hooks/useAnnotation.ts` + `S/services/annotationBosApi.ts` + `S/services/annotationGtArchive.ts`）。DELETE/LIST 受 CORS 与 STS 权限限制，由后端 `/clips/archive/sync` 全权限代办。
10. **与 lichtblick 是「设计移植参考」而非依赖**：package.json 无 lichtblick；障碍物色表/分类 taxonomy 移植自 lichtblick objectTaxonomy.ts/colors.ts，坐标系（REP-103，scene=vehicle frame）、Legend 暗色玻璃拟态、RendererOverlay 范式均对齐（证据见 02 文档 §7）。**无后端布局保存/恢复**：面板宽度为内存态；后端 ViewerLayout.java 是 clip 目录约定常量类，非 UI 布局。

## 6. 核心领域概念速览（详见 08-glossary.md）

- **clip**：一段自动驾驶采集数据片段；`clipRoot`（bos:/bucket/key 或本地路径）+ `version`（clip_standardization 下版本目录）+ `profile`（对齐方案，默认 label_10hz）三元组定位数据。
- **成员句柄**：`tar相对路径#frameId`，索引 frames[].images/pointClouds/topics 的值；topic 句柄保证与同帧图片/点云天然对齐。
- **BIMG**：批量成员二进制协议 `[magic][frame_count][length表][字节]`，失败帧 length=0。
- **主相机**：front_wide/front_long（LRU 300、起播门槛 50）；其余为次相机（LRU 100、合并追帧）。
- **GT**：真值标注（gt/{type}/{version}/{帧时间戳}.json）；关键帧域 kfIndices，播放 2Hz 稀疏可播。
- **miss/fp/hd**：漏检/误检/修改三类快速标注；gid 全局真值编号；fz_quick_label 任务类型。
- **打标任务/草稿**：chip 点击起帧/止帧成任务 → 草稿（仅前端内存）→「保存草稿」批量入库（mining tag-modify/submit）→ 确认写回结果表。
- **入口数据源**：?src=label/standard/dataset（外部平台跳转）；默认手动路径/PingCode 流程。

## 7. 与其他项目的关系（详见 ../CROSS-PROJECT-MAP.md）

- **adc-data-management**：viz 包（VizClipController/VizFileTreeController/VizLabelController/VizStsController/VizAdminController + VizClipService/ViewerLayout/SignedFileVO）提供索引、预签名、文件树、STS、标签树代理；原生 clip/dataset 端点提供 PingCode 查询、数据集分页、标注回传/GT 撤销。
- **adc-data-mining**：标签摘要（tagSummary/byFullGroupKey）、标签修改两段式（submit/page/confirm/confirm/batch）、已发布标签树（tag-tree/published）。
- **adc-data-collection**：打标计划分页/详情（tagging/plan/page、detail/{id}）。
- **adc-portal-admin**：wujie 宿主（props 下发 token/tenantId）；登录写父域 Cookie 供独立态读取；**adc-portal**：/admin-api/system/auth/refresh-token 会话刷新。
- **lichtblick**（同仓库根目录项目）：Foxglove 系播放器，本项目快速标注视图的视觉/坐标系/分类 taxonomy 参考源（代码注释明确移植关系）。
- **adc-open-frontend / 开放平台**：openApi.ts HMAC-SHA256 签名模块（当前 src 内无调用方，预留）。
- **data-label 服务**：/admin-api/data-label/batch-clip/page 外部 GT 兜底（白名单 projectCode）。
