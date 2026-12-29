# 01 — 项目总览（clip-viewer / cloud_viewer）

> 路径约定见 [AGENT.md](AGENT.md)：`F` = `studio/cloud_viewer`，`S` = `F/src`，`B` = `studio/cloud_viewer_backend/src`。
> 项目实际根路径：`/Users/deepway/self-test/data-loop/cloud_viewer_item/clip-viewer`（前端工程在 `studio/cloud_viewer`，根目录无 package.json）。

## 1. 定位

数据闭环的 **clip 查看器前端**：把标准化 clip（多路相机、激光点云、topic 感知数据、相机视频）在浏览器里做多路同步播放、3D 可视化与投影融合，并承载三类生产作业：

1. **GT 真值查看/标注**（`#/gt` 路由）：3D 框 / AVM BEV / 车道线插件化渲染，关键帧域播放。
2. **快速标注**（漏检 miss / 误检 fp / 修改 hd）：画布拖拽/拾取 → BOS 直传 → 时间戳归档 → 数据管理平台回传登记 GT 产物。
3. **打标工作台**（右栏）：打标计划（adc-data-collection）→ 起帧/止帧任务 → 草稿 → 批量提交/确认（adc-data-mining）；已打标签摘要展示与反馈。

运行形态两种：**wujie 嵌入态**（宿主 adc-portal-admin，props 下发凭证）与**独立运行态**（.deepway-inc.com 子域，父域 Cookie 鉴权 + 未登录兜底页）。

## 2. 框架与版本（`F/package.json`）

| 类别 | 依赖 | 版本 | 用途 |
|---|---|---|---|
| UI 框架 | react / react-dom | ^19.2.8 | StrictMode + React Compiler（babel preset） |
| 路由 | react-router-dom | ^7.18.2 | createHashRouter（pathless layout route） |
| 状态 | zustand | ^5.1.0 | vanilla createStore 每实例工厂 + useShallow |
| 3D | three / @types/three | ^0.185.1 | 点云引擎、GT 框层、快速标注 Layer |
| 样式 | tailwindcss / @tailwindcss/vite | ^4.3.3 | 原子 CSS；tw-animate-css |
| 组件 | @radix-ui/react-*（dropdown/select/separator/slider/slot/tooltip） | 2.x/1.x | `S/components/ui/` shadcn 风格封装（`F/components.json`） |
| 图标 | lucide-react | ^1.28.0 | |
| 数据解析 | hyparquet | ^1.31.5 | 浏览器端 parquet 解析（topic 直连） |
| 压缩 | fzstd / fflate | ^0.1.1 / ~0.8.2 | zstd 解压（点云 payload.zst.tar）/ zip |
| 签名 | js-md5 | ^0.9.2 | 开放平台 body MD5（HMAC 用 Web Crypto） |
| 构建 | vite | ^8.2.0 | @vitejs/plugin-react + @rolldown/plugin-babel（reactCompilerPreset） |
| 语言 | typescript | ~6.0.2 | tsc -b 项目引用（tsconfig.app/node） |
| 测试 | vitest | ^5.1.2 | 17 个 *.test.ts（store/bosGate/GT 几何/插件等） |
|  lint | eslint 10 + typescript-eslint 8 + react-hooks/refresh 插件 | | `F/eslint.config.js` |

**无 axios、无 UI 大组件库、无 lichtblick 依赖**：请求层是原生 fetch + 全局补丁（`S/main.tsx`）；lichtblick 仅为设计移植参考（见 02 文档 §7）。

遗留 Node 后端（`studio/cloud_viewer_backend/package.json`）：Express 4.21 / @baiducloud/sdk 1.0.7 / sharp 0.35（图片压缩）/ hyparquet + hyparquet-compressors / pino / zod 4（env 校验）/ tsx（dev）。

## 3. 目录结构（前端 `S/`，226 文件）

```
S/
├── main.tsx / App.tsx / index.css / vite-env.d.ts
├── micro/            # wujie.ts（宿主 props）+ portalCookie.ts（父域 Cookie/刷新/失效广播）
├── store/            # viewerStore.ts（工厂+engines）/ ViewerStoreProvider.tsx / useViewerStore.ts
│   └── slices/       # data / frameClock / camera / pointCloud / annotation / gt / ui / region（8 个）
├── services/         # api.ts（v2 索引/成员/文件树/标签树代理）bosDirect.ts bosGate.ts labelDirect.ts
│   │                 # cameraVideoApi.ts clipTagSummaryApi.ts tagModifyApi.ts tagPanelApi.ts tagTreeApi.ts
│   │                 # annotationApi.ts（localStorage）annotationBosApi.ts（STS+BCE 签名）annotationGtArchive.ts
│   │                 # openApi.ts（/open HMAC，预留）perceptionApi.ts（返回空，demo 已移除）imageLoader.ts
│   │                 # gtRegionStorage.ts（区域 localStorage）
│   └── topicData/    # topicApi.ts / TopicFrameCache.ts / BosTopicReader.ts / types.ts / index.ts
├── hooks/            # usePlayback useFramePlayer useCameraVideo useVideoSync useCurrentFrames
│   │                 # useFusionProjection useLidarUrls useOriginalCameraTars useAnnotation useGtFrame
│   │                 # useClipQueue useDatasetClipPager useDatasetItemStatus useTaggingTasks useTagDrafts
│   │                 # useTaggingPlanPager useClipSwitchHotkeys useSpacePlayHotkeys useElementWidth
├── engine/           # PointCloudEngine.ts Points.ts PointsMaterial.ts PCDLoader.ts colorTable.ts types.ts
├── pages/
│   ├── ViewerPage/   # index.tsx（壳层+编排 1406 行）layout/（ViewerLayout/Resizer/PanelControls）
│   │   └── components/  # nav sidebar（DataSidebar/FileTree/CalibSection/DatasetSection…）toolbar timeline
│   │                    # playback media views（CameraStage/NormalWorkspace/PointView/QuickAnnotateView+layers）
│   │                    # workbench（WorkbenchPanel/TagPanelContent/TagSummaryList/TagModifyList/Draft/Result…）
│   │                    # tags preview（FilePreviewModal+registry）pointcloud clipbar operation
│   └── GtAnnotationPage/ # index.tsx + components/（GtToolbar/GtMainView/GtCameraGrid/GtThreeViewPanel…）
│       └── gt/       # GtFrameLoader GtFrameAligner gtPluginRegistry plugins/(avm/lane) GtBoxLayer GtRegionLayer
│                     # GtPcdLoader externalGt gtTypes gtBoxEdges gtProjectionHit avmBevCalib gtMainBridge…
├── types/            # index.ts（索引/数据源/队列/标签树）annotation.ts（草稿/标签记录/感知）
├── components/       # PointCloudViewer / MultiPointCloudViewer / ClipStatusCheckbox / ClipSourceMeta / ui/
├── layouts/MainLayout.tsx
├── utils/            # projection.ts（点云→相机投影）colorize.ts canvasDraw.ts formatTimestamp.ts
└── styles/           # global.css theme.css annotation.css（3000+ 行，含 lichtblick 范式注释）
```

## 4. 启动 / 构建 / 测试

| 命令（在 `F/` 下） | 作用 |
|---|---|
| `npm run dev` / `pnpm dev` | vite dev server，**端口 5182**，host:true，cors:true（wujie 宿主跨域拉入口）；`/admin-api` 代理到 `https://adc-gw-test.deepway-inc.com`（`F/vite.config.ts` L38-42） |
| `npm run build` | `tsc -b && vite build`（默认 mode=development，读 `.env`） |
| `npm run build:test` / `build:prod` / `build:prod_s` | 按 mode 读 `.env.test` / `.env.prod` / `.env.prod_s`（网关域名不同，见 07 文档） |
| `npm run test` | `vitest run --passWithNoTests`（配置 `F/vitest.config.ts`） |
| `npm run lint` / `preview` | eslint / vite preview |

本地开发注意（`F/vite.config.ts` 注释 L23-37）：
- 嵌入态宿主 token 在本地 Java 后端校验会 500（本地无 adc-portal 实例），故 dev 代理统一走测试网关；**本地目录数据源（/data2/...）测试网关不可见，仅 bos:/ 可用**。
- 曾留有 `/admin-api/data/viz → localhost:8080` 的本地代理（自定义标定 calibOverride 仅本地后端支持），现已注释。

Node 遗留后端：`npm run dev`（tsx watch src/server.ts，端口 3210）/ `build`（tsc）/ `start`（node dist/server.js）。**当前前端 src 无任何对它的运行时调用**（仅 `S/types/index.ts` 注释残留 /api/v2 历史路径），主链路全部走 Java viz 接口；它服务于早期本地数据盘/BOS 下载代理场景（docker-compose 仍编排）。

## 5. 设计文档与排障记录（`studio/docs/`、`studio/` 根）

| 文档 | 对应实现 |
|---|---|
| `studio/docs/playback-optimization-design.md` | useFramePlayer 分区缓存/追帧/水位线（hook 头注释明确对齐） |
| `studio/docs/gt-annotation-design.md` + `gt-annotation-dev-plan.md` | GT 页 M1~M6 里程碑（代码注释大量引用「设计 §x.x / M1-x」） |
| `studio/docs/gt-bos-load-optimization.md` | GtPcdLoader/BosTopicReader 直连优化 |
| `studio/docs/clipstudio打标工作台方案设计.md` + `tag-modify-backend-design.md`（v5.1） | WorkbenchPanel + tagModifyApi（MOCK=false 已切真实接口） |
| `studio/docs/auth-cookie-plan.md` | micro/portalCookie.ts 父域 Cookie 方案 |
| `studio/docs/frontend-knowledge.md` / `backend-knowledge.md` | 早期知识沉淀（本知识库为其代码级更新） |
| `studio/debug-bos-gt-load-fail.md` 等 4 篇 | BOS 并发饿死/视频降级/卡 loading 排障（bosGate 的由来） |

## 6. 入口与路由速览

- URL search 参数（`S/App.tsx` parseEntrySource）：`?src=label&raw=<预签名URL>` / `?src=standard&raw=bos:/...` / `?src=dataset&dataset_no=&dataset_version=[&dataset_id=&usage_type=&added_only=]`，可选 `frame_sid=<帧纳秒时间戳>` 定位。
- Hash 路由：`#/`（index → NormalWorkspaceRoute，viewMode=quick/grid/main/point）与 `#/gt`（GtAnnotationView）；壳层 ViewerShell（MainLayout+ViewerPage）常驻。
- 鉴权门禁：配置了 VITE_PORTAL_URL 且独立态无父域 Cookie → UnauthenticatedView（新标签页登录 + 3s 轮询/回焦检测新凭证 → 整页重载）。
