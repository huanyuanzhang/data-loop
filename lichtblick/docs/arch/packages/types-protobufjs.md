# @types/protobufjs

## 基本信息

- 目录：`packages/@types/protobufjs`
- 包名：`@types/protobufjs`
- 源码/脚本文件数：1
- 文件索引：[查看文件索引](../packages-files/types-protobufjs/index.md)

## 这个包干什么

这是 `protobufjs` 的本地类型补丁包，用来补充反射描述符等 `mcap-support` 需要的类型能力。

## 为什么单独成包

协议层经常使用第三方库的深层 API，官方类型不完整时需要本地补丁保证静态类型可用。

## 对外入口与导出

提供类型声明，不提供运行时代码。

## 数据如何组织

核心围绕 protobuf 反射与 descriptor API 类型组织。

## 主要模块与职责分层

当前以类型声明为主。

## 关键文件

- `packages/@types/protobufjs/package.json`

## 如何使用

由 TypeScript 自动加载，主要服务于 `mcap-support` 的 protobuf 解析代码。

## 依赖与被依赖关系

主要被协议解析层间接消费。

## 修改建议与风险

需要和 patched `protobufjs` 实际行为保持一致。
