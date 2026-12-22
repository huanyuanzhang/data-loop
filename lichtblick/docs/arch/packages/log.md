# log

## 基本信息

- 目录：`packages/log`
- 包名：`@lichtblick/log`
- 源码/脚本文件数：1
- 文件索引：[查看文件索引](../packages-files/log/index.md)

## 这个包干什么

`log` 提供共享日志门面，统一不同包的日志命名、级别和输出行为。

## 为什么单独成包

日志是横切能力，单独成包可以让所有内部包共享相同的日志接口与级别控制。

## 对外入口与导出

主要导出：

- `Logger`
- 默认根 logger
- `toLogLevel`
- `LogLevel`

## 数据如何组织

内部维护按 logger 名称分组的 channel 注册表，通过不同 log level 控制输出。

## 主要模块与职责分层

当前集中在 `src/index.ts` 一个实现文件中。

## 关键文件

- `packages/log/src/index.ts`

## 如何使用

通常通过 `Logger.getLogger(__filename)` 获取具名 logger，再按 `debug/info/warn/error` 输出。

## 依赖与被依赖关系

几乎被整个仓库消费，是所有层公用的基础能力。

## 修改建议与风险

日志包虽然小，但影响面极大；修改日志级别判断或输出路径会波及调试体验、测试日志和生产排障。
