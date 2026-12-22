# typescript-transformers

## 基本信息

- 目录：`packages/typescript-transformers`
- 包名：`@lichtblick/typescript-transformers`
- 源码/脚本文件数：2
- 文件索引：[查看文件索引](../packages-files/typescript-transformers/index.md)

## 这个包干什么

`typescript-transformers` 提供构建期 TypeScript 转换器，目前主要用于给 `tss-react` 的 `makeStyles()` 注入稳定名字。

## 为什么单独成包

这是编译期能力，不属于运行时逻辑；单独成包可以让构建链只在需要的位置接入。

## 对外入口与导出

当前主要导出：

- `createTssReactNameTransformer`

## 数据如何组织

它不是业务数据包，主要围绕 TypeScript AST、type checker 和源码路径组织转换逻辑。

## 主要模块与职责分层

- `createTssReactNameTransformer.ts`：核心 transformer
- `index.ts`：导出入口

## 关键文件

- `packages/typescript-transformers/src/createTssReactNameTransformer.ts`
- `packages/typescript-transformers/src/index.ts`

## 如何使用

由构建配置在编译期接入，不是运行时 API。

## 依赖与被依赖关系

主要被 `suite-base` 的 webpack/构建链消费。

## 修改建议与风险

这类变更会影响样式类名稳定性和调试体验，应重点验证生成产物与增量构建表现。
