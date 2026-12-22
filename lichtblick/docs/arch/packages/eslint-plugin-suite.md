# eslint-plugin-suite

## 基本信息

- 目录：`packages/eslint-plugin-suite`
- 包名：`@lichtblick/eslint-plugin-suite`
- 源码/脚本文件数：9
- 文件索引：[查看文件索引](../packages-files/eslint-plugin-suite/index.md)

## 这个包干什么

`eslint-plugin-suite` 是仓库内部的 ESLint 规则包，用来固化项目自己的代码规范和自动修复策略。

## 为什么单独成包

把自定义规则独立出来，可以被整个仓库统一引用，也方便规则测试和维护。

## 对外入口与导出

主要导出：

- `link-target`
- `lodash-ramda-imports`
- `ramda-usage`
- `no-map-type-argument`
- `configs.all`

## 数据如何组织

没有运行时业务数据，主要是 ESLint rule module 和测试用 fixture。

## 主要模块与职责分层

- 规则实现文件 `*.js`
- 规则测试 `*.test.ts`
- `index.js`：规则汇总和配置导出

## 关键文件

- `packages/eslint-plugin-suite/index.js`
- `packages/eslint-plugin-suite/link-target.js`
- `packages/eslint-plugin-suite/lodash-ramda-imports.js`
- `packages/eslint-plugin-suite/ramda-usage.js`
- `packages/eslint-plugin-suite/no-map-type-argument.js`

## 如何使用

通过仓库 ESLint 配置启用，开发者通常不会直接在运行时使用它。

## 依赖与被依赖关系

主要被仓库根 `.eslintrc.yaml` 和整体 lint 流程消费。

## 修改建议与风险

规则调整会影响整个仓库的 lint 结果和自动修复行为，应同步审视测试用例和现有代码风格。
