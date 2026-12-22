> 技术实现见 [README.md](./README.md)

# 设计

## 解决什么问题

`yarn web:build:prod` 的产物长期无人收敛。实测一次干净构建（2026-09-16）得到：

- 总产物 **181 MB / 419 个文件**
- 其中 `.js.map` **135 MB**（195 个），占总量的 75%
- `.js` 42 MB、`.wasm` 2.7 MB、图片/字体/JSON 约 1.5 MB

这带来三个实际后果：

1. **镜像与发布包膨胀**：`Dockerfile` 把整个 `web/.webpack` `COPY` 进运行镜像，135 MB 的 map 成为死重。
2. **源码泄漏面扩大**：产物带 `//# sourceMappingURL`，静态服务器会直接对外提供这些 map。
3. **首包与缓存质量差**：没有配置 `splitChunks`，同步依赖全堆在 entry，vendor 无法长期缓存。

## 为什么这样设计

### 为什么直接关 source map 而不是 hidden-source-map

`hidden-source-map` 仍然生成全部 map 文件，只是不在 bundle 里写 `sourceMappingURL`。
对本项目来说收益不完整：文件依旧会进镜像、依旧会被静态服务器按路径直接拉到。
既然当前没有接入错误上报平台、也没有消费这些 map 的流程，直接 `false` 是最小且彻底的方案。
后续若接入 Sentry 一类平台，应改为 `hidden-source-map` 并在构建后把 map 上传后从产物中删除。

### 为什么 `chunks: "all"` 不带 cacheGroup `name`

webpack 生产默认是 `chunks: "async"`，只拆异步 chunk，同步依赖（React、MUI 等）全部进 entry。

改成 `chunks: "all"` 后，被多个 chunk 共用的模块会被提取为共享 chunk：

- vendor（React / MUI）独立成可长期缓存的 chunk，业务代码改动不再让整包失效
- 异步 chunk 之间共享的依赖被去重

关键取舍是**不给 cacheGroup 固定 `name`**。如果写成 `name: "vendors"`，所有命中 `node_modules`
的模块会强制并进同一个 chunk；而 monaco、three、prettier 这类重型依赖虽然当前是异步加载的，
一旦被并进这个具名 chunk 就会变成首屏同步加载，反而严重拖慢首页。使用 webpack 内置 cacheGroups
（`defaultVendors` / `default`）让它按“被引用次数 + minSize”自动决定归属，才是安全做法。

### 为什么不搬 monaco / 换打包器

- monaco TS worker（约 7 MB）与语言服务（合计约 22 MB）是功能刚需，不是配置问题；要减只能裁剪语言能力或面板懒加载，属于另一条产品线。
- 迁移 rspack 收益大但风险高、跨工作区，已在 [optimization-roadmap](../optimization-roadmap/README.md) 中后置。

### 为什么用 `sideEffects` 而不是改导入写法

`sideEffects` 是 package.json 级声明，不改任何业务 import 就能让 webpack 丢弃整包中未被引用的模块，
是风险最低的 tree-shaking 提升手段。代价是必须逐包确认没有“只靠 import 生效”的模块。

## 局限与方向

- 首屏 entrypoint 总量基本不变（1.67 MiB）。除了继续按路由/面板懒加载 React、MUI 等基础依赖，还要避免启动期的布局迁移逻辑运行时引用 3D 模块；纯配置默认值应放在无 Three.js 依赖的轻量模块中。
- monaco、three、mathjs、prettier 仍是单文件数 MB 级的异步 chunk，属于运行时按需加载，不影响首屏，但仍是“大文件”。
- 桌面端 renderer/quicklook 的 `optimization` 被各自配置覆写，未继承本轮 `splitChunks`；如需桌面端缓存收益要单独调整。
- `sideEffects` 的收益依赖模块以 ESM 形式产出。当前 workspace 包经各自 tsconfig（`module: es2022`）编译为 harmony 模块，因此有效；若未来某个包回退到 CommonJS 输出，该包的 `sideEffects` 会失去作用。
