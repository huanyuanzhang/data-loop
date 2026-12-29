# 01 — 项目总览（knn-search-fe）

> 路径约定见 [AGENT.md](AGENT.md)。行号为勘探快照，定位以函数名/组件名为准。

## 1. 定位

多模态数据挖掘平台前端（package 名 `mining-platform-fe`，`package.json` L2）。面向自动驾驶路采数据提供：

- **多模态检索工作台**（`/search`）：文搜图（图向量/文向量/中文分词三路 + RRF/归一化融合 + Reranker 精排）、文搜 Clip（整段驾驶行为）、图搜图（上传 Base64 / 图片 URL / 已有帧 URI / 以图搜图）。
- **A/B 对比**（`/compare`）：同一 Query 并发 2~3 组索引/策略，重合率 & Jaccard 统计、共同命中高亮。
- **检索历史**（`/history`）：分页列表 + 一键重现（navigate state 传参）。
- **挖掘基建配置**（`/config/*`）：向量数据源、Embedding/Reranker 模型、检索索引绑定、检索与融合策略、对象存储五类 CRUD + 探活试跑。

来历：2026-12-22 从 `knn_search` 仓 `mining-platform-fe/` 拆分（`README.md` L5）——公司 DO 的 Java 构建机无 Node，前端改挂 DO 前端构建机独立构建（nvm + nexus registry），产物 `dist/` 由 nginx:static-v3 镜像托管，前后端各自一个 DO 应用。

## 2. 技术栈与版本（`package.json`）

| 类别 | 依赖 | 版本 |
|---|---|---|
| 框架 | react / react-dom | ^19.2.8 |
| 语言 | typescript | ^6.0.3（strict，`tsconfig.app.json`） |
| 构建 | vite / @vitejs/plugin-react | ^8.2.2 / ^6.1.0 |
| UI | antd / @ant-design/icons | ^6.6.1 / ^6.3.2 |
| 路由 | react-router-dom | ^7.18.2（BrowserRouter，声明式 Routes） |
| HTTP | axios | ^1.20.0 |
| 测试 | vitest / jsdom / @testing-library/react 等 | ^4.1.11 / ^30.0.1 / ^16.3.3 |
| 其他 | dayjs | ^1.11.23（已声明，src 中当前未引用） |

Node 要求 `>=20.19.0`（`package.json` engines）。**无状态管理库、无 CSS 框架**（手写 `S/styles.css` 978 行 + antd token 主题）。

## 3. 目录结构（39 个 src 文件，含 9 个测试）

```
knn-search-fe/
├── index.html                  # SPA 入口：#root + module /src/main.tsx，标题「多模态数据挖掘平台」
├── package.json / package-lock.json
├── vite.config.ts              # defineConfig 来自 vitest/config（构建+测试合一）
├── tsconfig.json               # project references → app + node
├── tsconfig.app.json           # src：ES2022/strict/react-jsx/Bundler/types[vite/client,vitest/globals,jest-dom]
├── tsconfig.node.json          # vite.config.ts 专用
├── nginx.conf                  # 生产静态托管（见 07 文档）
├── README.md                   # 可复用：页面清单/本地开发/DO 构建期环境变量
├── public/
│   ├── logo.png / logo.svg     # 品牌图（BrandLogo 用 BASE_URL 感知路径）
│   └── scenes/*.jpg            # 9 张演示场景图（src 当前未引用，静态遗留资产）
└── src/
    ├── main.tsx                # 启动：applyEmbeddedDocumentClass() → createRoot(<StrictMode><App/>)
    ├── App.tsx                 # ConfigProvider(zhCN, 主题色 #165DFF) + AntApp + BrowserRouter + 9 路由
    ├── runtime.ts              # wujie 嵌入态运行时（6 个导出函数 + WujieProps 类型）
    ├── runtime.test.ts         # 独立/嵌入两形态 11 用例
    ├── types.ts                # 全部后端契约类型（314 行）
    ├── styles.css              # 全局样式 + mp-embedded 高度链修复
    ├── vite-env.d.ts           # /// <reference types="vite/client" />
    ├── api/
    │   ├── http.ts             # axios 实例 + 信封解包 + 401 单飞刷新 + ApiError
    │   ├── http.test.ts        # 鉴权注入/单飞/重试 6 用例
    │   ├── search.ts           # searchApi 5 方法 + buildFrameMediaUrl + 4 个 Payload 类型
    │   ├── search.test.ts      # media URL 拼装 2 用例
    │   ├── config.ts           # configApi 29 方法（6 类配置资源）
    │   ├── frameImage.ts       # blob 鉴权取图：LRU128/并发6/去重/token 尾缀键
    │   └── frameImage.test.ts  # 缓存/限流/401 重试 9 用例
    ├── pages/
    │   ├── SearchPage.tsx      # 918 行核心工作台（TEXT/CLIP/IMAGE 三模式）
    │   ├── SearchPage.test.tsx # 3 用例（文搜图/清除条件/文搜Clip）
    │   ├── ComparePage.tsx     # A/B 对比（2~3 组）
    │   ├── ComparePage.test.tsx# 1 用例
    │   ├── HistoryPage.tsx     # 历史分页 + SearchReplayState 重现
    │   └── config/
    │       ├── DatasourcesPage.tsx  # SelectDB/Milvus 探活 + 表/集合探测
    │       ├── ModelsPage.tsx       # Embedding/Reranker 双 Tab + 试跑
    │       ├── IndexesPage.tsx      # 索引绑定（四资源联查）
    │       ├── StrategiesPage.tsx   # 策略模板（通道/权重/融合/精排）
    │       └── StoragesPage.tsx     # BOS/OSS 管理
    ├── components/
    │   ├── AppLayout.tsx       # 侧栏菜单 + Outlet；嵌入态隐藏侧栏
    │   ├── BrandLogo.tsx       # BASE_URL 感知 logo
    │   ├── ClipResultCard.tsx  # Clip 卡片：分组/封面/悬停播放/胶片条（含 2 个分组纯函数）
    │   ├── ClipResultCard.test.ts
    │   ├── ClipStackViewer.tsx # 帧堆叠抽屉：键盘翻页/缩略图条/以此图搜图
    │   ├── FrameDetailDrawer.tsx # 帧详情抽屉：Descriptions + 各路得分拆解表
    │   ├── FrameResultCard.tsx # 单帧卡片（共同命中高亮/以图搜图）
    │   ├── FrameImage.tsx      # 鉴权 <img>：loadFrameImage → objectURL
    │   ├── KnnScoreRow.tsx     # 分数行 + cosineSimilarity/passesCosine
    │   ├── KnnScoreRow.test.tsx
    │   ├── frameSort.ts        # 6 种排序键 + 默认/可用性/比较器
    │   ├── frameSort.test.ts
    │   ├── OverflowPopover.tsx # 溢出检测（克隆测量+ResizeObserver）→ Popover 全文
    │   └── ScalarFilterPanel.tsx # 标量过滤面板 + DEFAULT_SCALAR_FILTER
    └── test/setup.ts           # jest-dom + matchMedia mock（antd 必需）
```

## 4. 启动 / 构建 / 测试（`package.json` scripts）

```bash
npm install
npm run dev        # vite：host 0.0.0.0，端口 5290，/api 代理 → http://127.0.0.1:18090
                   #（VITE_DEV_PROXY_TARGET 可改，vite.config.ts L17）
npm run build      # tsc -b（类型检查）&& vite build → dist/
npm test           # vitest run（jsdom + globals + setup，vite.config.ts test 段）
npm run test:watch # vitest 监听模式
```

本地联调：把后端 knn-search 起在 18090 即可，Vite 代理免跨域（`README.md` L32）。

## 5. 测试体系

- 9 个测试文件、38 个用例（`it` 统计），Vitest 4 + jsdom + Testing Library。
- 配置内嵌在 `vite.config.ts`（`defineConfig` 从 `vitest/config` 导入）：`environment:'jsdom'`、`globals:true`、`setupFiles:'./src/test/setup.ts'`、`css:true`。
- `S/test/setup.ts`：引入 jest-dom；mock `window.matchMedia`（antd 响应式组件在 jsdom 下必需）。
- 覆盖重点：runtime 双形态（11）、http 鉴权/单飞（6）、frameImage 缓存/限流/401（9）、frameSort 排序语义（4）、页面级交互（SearchPage 3 / ComparePage 1）、分组与 URL 拼装纯函数（ClipResultCard 1 / search 2 / KnnScoreRow 1）。

## 6. 快照差异提示

`README.md` 提及的 `.env.example`、`.APP_META/build.sh`、`my-docs/`（个人台账）在当前仓库快照中**不存在**（不入库/未同步）；环境变量清单以 `README.md` L34-40 与代码实际读取为准（见 07 文档）。