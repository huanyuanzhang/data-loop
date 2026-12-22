# packages 依赖关系

## 依赖层次

根据当前源码扫描结果，`packages/` 的依赖结构大体如下：

```text
suite-base
  ├─ den
  ├─ hooks
  ├─ log
  ├─ mcap-support
  ├─ message-path
  ├─ suite
  ├─ theme
  ├─ comlink-transfer-handlers
  └─ typescript-transformers

suite-web
  ├─ suite-base
  ├─ theme
  └─ log

suite-desktop
  ├─ suite-base
  ├─ den
  ├─ mcap-support
  ├─ theme
  └─ log
```

## 主要结论

### `suite-base` 是依赖汇聚点

`suite-base` 直接依赖了绝大多数基础包与协议包，说明它是整个系统的能力汇聚层。

这也是为什么它的文档和注释需要优先覆盖。

### `suite-web` 和 `suite-desktop` 依赖方向基本正确

两个平台包都主要依赖 `suite-base`，再加少量平台必须能力：

- `suite-web` 偏轻，主要做入口与浏览器适配
- `suite-desktop` 偏重，需要补主进程、渲染进程、IPC、窗口与本地文件处理

### 基础包大多保持独立

`theme`、`log`、`message-path`、`mcap-support`、`comlink-transfer-handlers` 等包内部跨包依赖很少，边界相对清晰。

### `den` 对 `suite` 有耦合

当前扫描显示 `den` 中与图像相关的部分依赖 `suite` 的相机模型类型，这意味着 `den` 并非完全纯工具层，而是带有部分领域耦合。

## 为什么这个结构合理

这种结构使平台入口只需要围绕 `suite-base` 做装配，而不需要直接操心内部面板、播放器、布局等细节。

从工程角度看，好处是：

- 平台层修改不必频繁触碰应用核心
- 协议解析和纯工具包可以独立测试
- 主题系统能被 Web 与 Desktop 共用

## 当前依赖风险

1. `suite-base` 体积过大，成为理解和改动的主要成本中心。
2. `suite-base` 直接依赖很多内部能力，后续若再扩张，边界会继续模糊。
3. `den` 与 `suite` 的耦合说明“纯工具层”中已经混入部分领域概念，需要在文档中明确。
