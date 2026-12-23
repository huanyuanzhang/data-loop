# 多模态数据挖掘平台（前端仓库）

参照 `machine-learning-platform-fe` 技术栈（React 19 + TypeScript + Vite + Ant Design 6 + React Router 7 + Axios + Vitest）搭建的独立前端仓库。

2026-12-22 从 `knn_search` 仓 `mining-platform-fe/` 拆分而来：公司 DO 的 Java 构建机没有 Node 且不给装，前端改挂 DO 前端构建机独立构建（nvm + nexus registry，产物 `dist/`，nginx:static-v3 镜像托管），前后端各自一个 DO 应用。

## 配套仓库

- 后端：`data-closed-loop/backend/knn_search`（Spring Boot 3，本地默认 `127.0.0.1:18090`），REST 契约见其 `mining-interfaces` 与 `docs/`。
- 本仓构建与部署细节：`my-docs/01-前后端拆分与DO部署.md`（个人台账，不入库）与 `.APP_META/build.sh`、`nginx.conf`。

## 核心页面

- `/search`：多模态检索工作台（文搜图多路权重/RRF/归一化融合/分词模式/Reranker 精排调节 + 图搜图上传/URL/以图搜图 + 智驾标量过滤 + 耗时拆解 + 帧详情抽屉）
- `/compare`：模型 / 策略 A/B 效果对比页（2~3 组并发对比、Top-K 重合率 & Jaccard 统计、共同命中高亮）
- `/history`：检索历史记录
- `/config/datasources`：向量数据源管理（SelectDB / Milvus 探活与表/集合探测）
- `/config/models`：Embedding 模型与 Reranker 精排模型配置与在线试跑
- `/config/indexes`：检索索引绑定（数据源 + 表/集合 + Embedding 模型 + `embedding_ver` + 对象存储）
- `/config/strategies`：检索与融合策略模板管理
- `/config/storages`：对象存储（BOS / OSS）管理

## 本地开发与测试

```bash
npm install
npm run dev      # 默认端口 5290，代理 /api -> http://127.0.0.1:18090（VITE_DEV_PROXY_TARGET 可改）
npm run build    # TypeScript 类型检查 + Vite 生产构建
npm test         # Vitest 单元测试
```

本地联调把后端起在 18090 即可，Vite 代理免跨域；环境变量见 `.env.example`。

## DO 构建期环境变量

| 键 | 作用 | 备注 |
| --- | --- | --- |
| `VITE_APP_BASE` | 静态资源 base / 部署前缀 | 嵌入门户的基础路径 A（路径式）/ B（网关地址）仍待定档，见 my-docs/07 |
| `VITE_EMBED_API_BASE` | wujie 嵌入态接口绝对基址（须含 `/api` 段） | 未设置时运行期自适应并 console.error |
| `VITE_EMBED_BASENAME` | 嵌入态路由 basename 纠偏 | 缺省按 iframe pathname 自适应 |
