# 字典数据（Dict Data）操作

## 概述

字典数据是字典类型下的具体键值对。每个字典项包含标签、值、排序、颜色样式等属性。

**后端 Controller**: `/admin-api/system/dict-data/**`

**对应页面**: `src/views/system/dict/data/index.vue` + `DictDataForm.vue`

**对应 API 文件**: `src/api/system/dict/dict.data.ts`

**辅助脚本**: `scripts/dict-data.sh`（封装了所有 curl 调用）

## 前置条件

```bash
export API_BASE="https://adc-gw-test.deepway-inc.com/admin-api"
export TOKEN="从浏览器或登录接口获取的 Token"
cd .claude/skills/dict-management
```

---

## 1. 分页查询字典数据列表

查看某个字典类型下的所有字典项，支持按标签/状态筛选。

```bash
# 基础查询（第1页，每页10条）
bash scripts/dict-data.sh page

# 按字典类型筛选
bash scripts/dict-data.sh page '{"dictType": "system_user_sex"}'

# 按类型 + 状态筛选
bash scripts/dict-data.sh page '{"dictType": "system_user_sex", "status": 0}'
```

**可选筛选字段**: `dictType`（精确匹配）、`label`（模糊搜索）、`status`（0=开启/1=禁用）

**原始接口参考**：
```
GET /system/dict-data/page?pageNo=1&pageSize=10&dictType=&label=&status=
```

---

## 2. 根据字典类型查询所有数据

获取某个字典类型下的所有字典数据（**不分页**，供前端下拉/标签渲染使用）。

```bash
bash scripts/dict-data.sh type system_user_sex
bash scripts/dict-data.sh type common_status
```

返回数组格式（不分页），由前端 dictStore 缓存使用。

---

## 3. 新增字典数据

**权限**: `system:dict:create`

```bash
bash scripts/dict-data.sh create '{
  "label": "男",
  "value": "1",
  "dictType": "system_user_sex",
  "sort": 1,
  "status": 0,
  "colorType": "primary",
  "cssClass": "",
  "remark": ""
}'
```

**请求字段**:

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `label` | string | 是 | 字典标签（显示文本，如"男"） |
| `value` | string | 是 | 字典键值（存储值，如"1"） |
| `dictType` | string | 是 | 所属字典类型标识 |
| `sort` | int | 是 | 排序号（越小越靠前） |
| `status` | int | 是 | 状态：0=开启, 1=禁用 |
| `colorType` | string | 否 | 标签颜色：`default`/`primary`/`success`/`info`/`warning`/`danger` |
| `cssClass` | string | 否 | 自定义 CSS 类名 |
| `remark` | string | 否 | 备注说明 |

---

## 4. 查询字典数据详情

```bash
bash scripts/dict-data.sh get 1
```

---

## 5. 修改字典数据

**权限**: `system:dict:update`

```bash
bash scripts/dict-data.sh update '{
  "id": 1,
  "label": "男",
  "value": "1",
  "dictType": "system_user_sex",
  "sort": 2,
  "status": 0,
  "colorType": "primary",
  "cssClass": "",
  "remark": "更新后的备注"
}'
```

---

## 6. 删除字典数据

**权限**: `system:dict:delete`

```bash
# 删除单个
bash scripts/dict-data.sh delete 1

# 批量删除
bash scripts/dict-data.sh delete-list '{"ids": "1,2,3"}'
```

---

## 7. 导出字典数据

**权限**: `system:dict:export`

```bash
# 导出全部
bash scripts/dict-data.sh export

# 按字典类型导出
bash scripts/dict-data.sh export system_user_sex
```

文件将导出到当前目录，文件名为 `dict-data-export-<时间戳>.xls`。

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
        "id": 1, "sort": 1, "label": "男", "value": "1",
        "dictType": "system_user_sex", "status": 0,
        "colorType": "primary", "cssClass": "", "remark": "",
        "createTime": "2024-01-01T00:00:00"
      }
    ],
    "total": 3
  }
}
```

**type 查询响应（不分页数组）**:
```json
{
  "code": 0, "msg": "success",
  "data": [
    {
      "id": 1, "sort": 1, "label": "男", "value": "1",
      "dictType": "system_user_sex", "status": 0,
      "colorType": "primary", "cssClass": "", "remark": "",
      "createTime": "2024-01-01T00:00:00"
    }
  ]
}
```

**错误响应示例**:
```json
{ "code": 400, "msg": "字典数据不存在", "data": null }
```

---

> 完整 API 参考见 [api-ref.md](./api-ref.md)