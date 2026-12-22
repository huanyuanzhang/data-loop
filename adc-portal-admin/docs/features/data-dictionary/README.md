---
status: completed
owner: xingyu
source_paths:
  - src/store/modules/dict.ts
  - src/components/DictTag/index.ts
  - src/api/system/dict/dict.data.ts
  - src/api/system/dict/dict.type.ts
  - src/hooks/web/useCrudSchemas.ts
  - src/utils/dict.ts
  - .claude/skills/dict-management/SKILL.md
  - .claude/skills/dict-management/dict-type.md
  - .claude/skills/dict-management/dict-data.md
  - .claude/skills/dict-management/api-ref.md
last_updated: 2026-06-18
---

# 数据字典

## Overview

统一的数据字典管理方案。后端维护字典类型和数据项，前端通过 dictStore 缓存字典数据，DictTag 组件渲染字典值对应的标签。支持字典数据在 CRUD 页面中的自动转换。

## 子文档

- [设计原理](design.md) — 字典数据流、缓存策略
- [实现细节](impl.md) — dictStore、DictTag、CRUD 字典集成

## 相关 Features

- [[state-management]] — dictStore 管理字典缓存
- [[system-management]] — 字典管理页面
- [[component-library]] — DictTag 组件

## 开发工具

字典管理的 API 操作已封装为 `dict-management` skill，支持通过 curl 直接增删改查字典类型和字典数据：

| 文件 | 用途 |
|---|---|
| `.claude/skills/dict-management/SKILL.md` | skill 入口，包含概念说明和快速入门 |
| `.claude/skills/dict-management/dict-type.md` | 字典类型 CRUD 操作（列表/新增/详情/修改/删除/导出） |
| `.claude/skills/dict-management/dict-data.md` | 字典数据 CRUD 操作（列表/新增/详情/修改/删除/导出） |
| `.claude/skills/dict-management/api-ref.md` | 完整 API 接口参考（URL、参数、响应结构、错误码）