---
status: done
owner: AI
source_paths:
  - web/webpack.config.ts
  - desktop/webpack.config.ts
  - packages/suite-base/webpack.ts
  - packages/suite-base/src/panels/ThreeDeeRender/cameraState.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/publishSettingsDefaults.ts
  - packages/suite-base/src/components/DataSourceDialog/DataSourceDialog.tsx
  - packages/suite-base/src/util/quatToEuler.ts
  - packages/suite-base/package.json
  - packages/theme/package.json
  - packages/den/package.json
  - packages/hooks/package.json
  - packages/log/package.json
  - packages/mcap-support/package.json
  - packages/message-path/package.json
  - packages/comlink-transfer-handlers/package.json
  - packages/ws-protocol/package.json
  - packages/threepro/package.json
  - packages/suite/package.json
  - packages/suite-web/package.json
last_updated: 2026-09-20
---

# Build Bundle Optimization — 生产构建产物瘦身

> 产品思考见 [design.md](./design.md)，技术实现见 [impl.md](./impl.md)

针对 `yarn web:build:prod` 产物过大的问题（181 MB / 419 文件，其中 75% 是 source map），
从 source map、chunk 拆分和 tree-shaking 三个方向做了一轮收敛。

## 架构概览

```
webpack 生产构建链路
├── web/webpack.config.ts                    ← web 入口：prodSourceMap / output
├── desktop/webpack.config.ts                ← desktop 入口：prodSourceMap
├── packages/suite-web/src/webpackConfigs.ts ← web 主配置（devtool / output / html）
├── benchmark/webpack.config.ts              ← benchmark 主配置（直接 spread makeConfig）
├── .storybook/main.ts                       ← storybook 只取 makeConfig 的 resolve/module/plugins，optimization 用自家配置
└── packages/suite-base/webpack.ts           ← 共享 makeConfig（resolve/module/optimization）
        ├── devtool             = prodSourceMap（来自调用方）
        └── optimization
              ├── splitChunks: { chunks: "all" }   ← 本轮新增
              ├── removeAvailableModules: true
              └── minimizer: [EsbuildPlugin]

tree-shaking 数据来源
└── packages/*/package.json 的 sideEffects 字段
```

## 设计决策

| 决策 | 选型 | 理由 |
| ---- | ---- | ---- |
| 生产 source map | 关闭（`prodSourceMap: false`） | map 占产物体积 75%，且会随 `Dockerfile` 的整目录 `COPY` 进入运行镜像并由静态服务器公开 |
| chunk 拆分 | `splitChunks: { chunks: "all" }`，不指定 cacheGroup `name` | 生产默认只拆异步 chunk；改为全量拆分后 vendor 独立成 chunk 便于缓存。若给固定 `name` 会把 monaco/three 等异步巨包并进首屏同步 chunk。仅 web / benchmark 继承该配置，storybook 自行覆写 `optimization` |
| 裁剪粒度 | 声明 `sideEffects` 而不是改 import 结构 | 不改业务代码即可让 webpack 丢弃整包未引用模块，风险可控 |
| `suite-base` 例外 | `sideEffects: ["**/*.css"]` | 包内 `styles/assets/*.css` 需要保留副作用，不能直接写 `false` |
| 桌面端 | 与 web 同步关 map；但 renderer/quicklook 的 `optimization` 是各自覆写的，本轮不改 | 避免影响 Electron 本地加载路径，web 收益已达成 |

## 路由

| 文档 | 内容 |
| ---- | ---- |
| [design.md](./design.md) | 为什么要这样收敛产物体积，各选项取舍 |
| [impl.md](./impl.md) | 具体改动、量化前后对比、维护要点与已知限制 |
