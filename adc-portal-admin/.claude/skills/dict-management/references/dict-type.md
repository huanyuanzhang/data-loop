# 字典类型（Dict Type）操作

## 概述

字典类型定义字典的分类。一个字典类型包含名称、类型标识、状态等基本属性。

**后端 Controller**: `/admin-api/system/dict-type/**`

**对应页面**: `src/views/system/dict/index.vue` + `DictTypeForm.vue`

**对应 API 文件**: `src/api/system/dict/dict.type.ts`

**辅助脚本**: `scripts/dict-type.sh`（封装了所有 curl 调用）

## 前置条件

```bash
export API_BASE="https://adc-gw-test.deepway-inc.com/admin-api"
export TOKEN="从浏览器或登录接口获取的 Token"
cd .claude/skills/dict-management
```

---

## 1. 分页查询字典类型列表

查看所有字典类型，支持按名称/类型/状态/创建时间筛选。

```bash
# 基础查询（第1页，每页10条）
bash scripts/dict-type.sh page

# 带筛选（按状态）
bash scripts/dict-type.sh page '{"status": 0}'

# 带筛选（按名称和状态）
bash scripts/dict-type.sh page '{"name": "用户性别", "status": 0}'
```

**可选筛选字段**: `name`（名称模糊）、`type`（类型模糊）、`status`（0=开启/1=禁用）

**原始接口参考**：

```
GET /system/dict-type/page?pageNo=1&pageSize=10&name=&type=&status=&createTime[]=&createTime[]=
```

### 精简列表（用于下拉选择，返回全部字典类型）

```bash
bash scripts/dict-type.sh simple-list
```

---

## 2. 新增字典类型

**权限**: `system:dict:create`

```bash
bash scripts/dict-type.sh create '{
  "name": "用户性别",
  "type": "user_sex",
  "status": 0,
  "remark": "用户性别字典"
}'
```

**请求字段**:

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `name` | string | 是 | 字典名称（如"用户性别"） |
| `type` | string | 是 | 字典类型标识（如`user_sex`，**创建后不可修改**） |
| `status` | int | 是 | 状态：0=开启, 1=禁用 |
| `remark` | string | 否 | 备注说明 |

---

## 3. 查询字典类型详情

```bash
bash scripts/dict-type.sh get 1
```

---

## 4. 修改字典类型

**权限**: `system:dict:update`

```bash
bash scripts/dict-type.sh update '{
  "id": 1,
  "name": "用户性别（更新后）",
  "type": "user_sex",
  "status": 0,
  "remark": "更新后的备注"
}'
```

> ⚠️ `type` 字段在创建后不可修改（后台逻辑限制），但请求体中仍需带上原值。

---

## 5. 删除字典类型

**权限**: `system:dict:delete`

```bash
# 删除单个
bash scripts/dict-type.sh delete 1

# 批量删除
bash scripts/dict-type.sh delete-list '{"ids": "1,2,3"}'
```

> ⚠️ 删除字典类型会同时删除其下所有字典数据，操作前请确认。

---

## 6. 导出字典类型

**权限**: `system:dict:export`

```bash
bash scripts/dict-type.sh export
```

文件将导出到当前目录，文件名为 `dict-type-export-<时间戳>.xls`。

---

## 响应结构

**成功响应**:
```json
{ "code": 0, "msg": "success", "data": { ... } }
```

**分页响应**:
```json
{
  "code": 0, "msg": "success",
  "data": {
    "list": [
      {
        "id": 1, "name": "用户性别", "type": "user_sex",
        "status": 0, "remark": "用户性别字典",
        "createTime": "2024-01-01T00:00:00"
      }
    ],
    "total": 1
  }
}
```

**错误响应示例**:
```json
{ "code": 400, "msg": "字典类型已存在", "data": null }
```

---

> 完整 API 参考见 [api-ref.md](./api-ref.md)