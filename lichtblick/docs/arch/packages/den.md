# den

## 基本信息

- 目录：`packages/den`
- 包名：`@lichtblick/den`
- 源码/脚本文件数：65
- 文件索引：[查看文件索引](../packages-files/den/index.md)

## 这个包干什么

`den` 是内部通用工具包，承载与 UI 无关、可复用的非业务原语。

## 为什么单独成包

它把并发、集合、图像、URDF、worker、视频等能力从 `suite-base` 中抽离，避免业务核心长期堆积杂项工具。

## 对外入口与导出

它不是单一根导出，而是多个子路径模块：

- `@lichtblick/den/async`
- `@lichtblick/den/collection`
- `@lichtblick/den/disposable`
- `@lichtblick/den/format`
- `@lichtblick/den/image`
- `@lichtblick/den/math`
- `@lichtblick/den/monads`
- `@lichtblick/den/records`
- `@lichtblick/den/testing`
- `@lichtblick/den/urdf`
- `@lichtblick/den/video`
- `@lichtblick/den/worker`

## 数据如何组织

按子域拆分，每个子模块暴露自己的工具类型与函数，没有统一全局状态。

## 主要模块与职责分层

- `async/`：并发控制、超时、信号与懒初始化
- `collection/`：集合结构和算法
- `image/`：相机模型和图像相关工具
- `video/`：视频播放与编码支持
- `urdf/`：URDF/Xacro 解析
- `worker/`：worker/Comlink 帮助器

## 关键文件

- `packages/den/async/index.ts`
- `packages/den/collection/index.ts`
- `packages/den/image/PinholeCameraModel.ts`
- `packages/den/urdf/parser.ts`
- `packages/den/worker/ComlinkWrap.ts`

## 如何使用

按子路径按需引入，不建议把整个包当作统一命名空间消费。

## 依赖与被依赖关系

主要被 `suite-base` 使用，部分能力也被 `suite-desktop` 与 `benchmark` 使用。

## 修改建议与风险

尽管它偏工具层，但图像相关模块与 `suite` 的相机模型类型有耦合，修改时不要假设它完全独立于领域模型。
