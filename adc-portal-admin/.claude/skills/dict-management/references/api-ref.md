# 字典管理 API 接口参考

快速查找 API 地址、请求参数和响应结构。

> 💡 日常操作推荐使用辅助脚本（`dict-type.sh` / `dict-data.sh`），无需手写 curl。
> 接口定义与前端源码映射见底部"前端源码映射"表。

## 字典类型（Dict Type）

后端 Controller 路径: `/admin-api/system/dict-type/`

### 接口总表

| 操作 | 方法 | URL | 权限 |
|---|---|---|---|
| 分页查询 | GET | `/system/dict-type/page` | — |
| 精简列表 | GET | `/system/dict-type/simple-list` | — |
| 查询详情 | GET | `/system/dict-type/get?id={id}` | — |
| 新增 | POST | `/system/dict-type/create` | `system:dict:create` |
| 修改 | PUT | `/system/dict-type/update` | `system:dict:update` |
| 删除 | DELETE | `/system/dict-type/delete?id={id}` | `system:dict:delete` |
| 批量删除 | DELETE | `/system/dict-type/delete-list` | `system:dict:delete` |
| 导出 | GET | `/system/dict-type/export-excel` | `system:dict:export` |

### DictTypeVO 结构

```typescript
export interface DictTypeVO {
  id: number
  name: string          // 字典名称，如"用户性别"
  type: string          // 字典类型，如"system_user_sex"（创建后不可改）
  status: number        // 0=开启, 1=禁用
  remark: string        // 备注
  createTime: Date      // 创建时间
}
```

### 分页查询参数

```
GET /system/dict-type/page
  ?pageNo=1            // 页码（从1开始）
  &pageSize=10         // 每页条数
  &name=               // 字典名称（模糊搜索，可选）
  &type=               // 字典类型（模糊搜索，可选）
  &status=             // 状态（可选，0/1）
  &createTime[]=       // 开始日期（可选）
  &createTime[]=       // 结束日期（可选）
```

---

## 字典数据（Dict Data）

后端 Controller 路径: `/admin-api/system/dict-data/`

### 接口总表

| 操作 | 方法 | URL | 权限 |
|---|---|---|---|
| 分页查询 | GET | `/system/dict-data/page` | — |
| 按类型查询 | GET | `/system/dict-data/type?type={dictType}` | — |
| 查询详情 | GET | `/system/dict-data/get?id={id}` | — |
| 新增 | POST | `/system/dict-data/create` | `system:dict:create` |
| 修改 | PUT | `/system/dict-data/update` | `system:dict:update` |
| 删除 | DELETE | `/system/dict-data/delete?id={id}` | `system:dict:delete` |
| 批量删除 | DELETE | `/system/dict-data/delete-list` | `system:dict:delete` |
| 导出 | GET | `/system/dict-data/export-excel` | `system:dict:export` |

### DictDataVO 结构

```typescript
export interface DictDataVO {
  id: number
  sort: number           // 排序号，越小越靠前
  label: string          // 字典标签（显示文本，如"男"）
  value: string          // 字典键值（存储值，如"1"）
  dictType: string       // 所属字典类型
  status: number         // 0=开启, 1=禁用
  colorType: string      // 标签颜色：default/primary/success/info/warning/danger
  cssClass: string       // 自定义 CSS 类名
  remark: string         // 备注
  createTime: Date       // 创建时间
}
```

### 分页查询参数

```
GET /system/dict-data/page
  ?pageNo=1              // 页码（从1开始）
  &pageSize=10           // 每页条数
  &dictType=             // 字典类型（精确匹配，可选）
  &label=                // 字典标签（模糊搜索，可选）
  &status=               // 状态（可选，0/1）
```

### 按类型查询

```
GET /system/dict-data/type?type=system_user_sex
```

返回格式为数组（不分页），由前端 dictStore 缓存使用。

---

## 通用响应格式

### 成功

```json
{
  "code": 0,
  "msg": "success",
  "data": null | {} | []
}
```

### 失败

```json
{
  "code": 400,
  "msg": "错误信息",
  "data": null
}
```

### 常见错误码

| code | msg | 原因 |
|---|---|---|
| 400 | 字典类型已存在 | 创建时 type 重复 |
| 400 | 字典类型不存在 | 操作的 ID 无效 |
| 400 | 字典数据不存在 | 操作的 ID 无效 |
| 401 | 未登录 | Token 无效或过期 |
| 403 | 无权限 | 缺少对应权限标识 |

---

## 前端源码映射

| 文件 | 内容 |
|---|---|
| `src/api/system/dict/dict.type.ts` | 字典类型 API 函数 + DictTypeVO |
| `src/api/system/dict/dict.data.ts` | 字典数据 API 函数 + DictDataVO |
| `src/views/system/dict/index.vue` | 字典类型列表页面 |
| `src/views/system/dict/DictTypeForm.vue` | 字典类型表单对话框 |
| `src/views/system/dict/data/index.vue` | 字典数据列表页面 |
| `src/views/system/dict/data/DictDataForm.vue` | 字典数据表单对话框 |
| `src/router/modules/remaining.ts` | 字典数据页路由（隐藏路由） |
| `src/store/modules/dict.ts` | dictStore（缓存字典数据） |
| `src/components/DictTag/index.ts` | DictTag 字典标签组件 |
| `src/utils/dict.ts` | 字典工具函数 |