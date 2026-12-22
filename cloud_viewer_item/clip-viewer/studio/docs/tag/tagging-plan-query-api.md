# 采集车打标 · 按计划号查询标签接口文档

## 公共说明

| 项 | 说明 |
| --- | --- |
| 服务 | adc-data-collection |
| URL 前缀 | `{host}/admin-api/collection/tagging` |
| 鉴权 | 需管理后台登录态，请求头 `Authorization: Bearer <token>`（与其它 admin 接口一致） |
| 响应结构 | `{ "code": 0, "msg": "", "data": ... }`，`code=0` 成功，非 0 取 `msg` 提示 |
| 时间格式 | ISO-8601，如 `2026-11-12T11:09:48`；日期 `yyyy-MM-dd` |

## 调用步骤

1. 用计划号调 **接口一**，取 `data.list[0].id`（计划ID）
2. 用计划ID调 **接口二**，`data.items` 即该计划圈选（勾选）的全部标签

---

## 接口一：按计划号查询计划

`GET /admin-api/collection/tagging/plan/page`

### 请求参数（Query）

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| planNo | string | 是 | 计划号，精确匹配（32位） |
| planName | string | 否 | 计划名称，模糊匹配 |
| planStatus | int | 否 | 2=进行中，5=已关闭 |
| pageNo | int | 否 | 页码，从 1 开始 |
| pageSize | int | 否 | 每页条数，建议 10 |

> 查不到时返回空列表 `total=0`，不报错。

### 响应 data

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| total | long | 总条数 |
| list | array | 计划列表 |

`list[]` 行字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | long | 计划ID，**接口二入参** |
| planNo | string | 计划号 |
| planName | string | 计划名称 |
| tagTreeVersion | string | 标签树版本 |
| vehicleScope | string[] | 车辆白名单 |
| dateFrom | string | 可打标开始日期 |
| dateTo | string | 可打标结束日期 |
| planStatus | int | 2=进行中，5=已关闭 |
| expireTime | string | 计划关闭提醒时间，可空 |
| itemCount | int | 标签明细数量 |
| remark | string | 备注，可空 |
| createTime | string | 创建时间 |

### 样例

请求：

```
GET /admin-api/collection/tagging/plan/page?planNo=71b794bb84cf4b4591296442bdac1c07&pageNo=1&pageSize=10
Authorization: Bearer <token>
```

响应：

```json
{
  "code": 0,
  "msg": "",
  "data": {
    "total": 1,
    "list": [
      {
        "id": 18,
        "planNo": "71b794bb84cf4b4591296442bdac1c07",
        "planName": "clipstudio-打标模版",
        "tagTreeVersion": "v1.0.10",
        "vehicleScope": ["E-test-1"],
        "dateFrom": "2026-11-12",
        "dateTo": "2029-12-14",
        "planStatus": 2,
        "expireTime": null,
        "itemCount": 6,
        "remark": null,
        "createTime": "2026-11-12T11:09:48"
      }
    ]
  }
}
```

---

## 接口二：查询计划详情（含勾选标签）

`GET /admin-api/collection/tagging/plan/detail/{id}`

### 请求参数（Path）

| 参数 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| id | long | 是 | 计划ID（接口一 `data.list[].id`） |

### 响应 data

主表字段同接口一 `list[]` 行，另加 `items`：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| items | array | 勾选的标签明细，按 `sortOrder`、`id` 升序，仅返回未删除明细 |

`items[]` 字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | long | 明细ID，等同打标面板按钮ID |
| tagCode | string | 标签定义编码 |
| tagName | string | 标签名称 |
| categoryCode | string | 所属目录编码 |
| categoryPath | array | 目录链，从根到叶子 `[{categoryCode, categoryName}]` |
| valueType | string | 值类型：ENUM / BOOL |
| tagValue | string | 标签值（ENUM 为枚举名，BOOL 为 true/false） |
| sortOrder | int | 面板内按钮排序号 |

> 粒度说明：一条 item = 一个标签值 = 面板上一个可点击按钮。同一 `tagCode` 可有多个 `tagValue`。

### 样例

请求：

```
GET /admin-api/collection/tagging/plan/detail/18
Authorization: Bearer <token>
```

响应：

```json
{
  "code": 0,
  "msg": "",
  "data": {
    "id": 18,
    "planNo": "71b794bb84cf4b4591296442bdac1c07",
    "planName": "clipstudio-打标模版",
    "tagTreeVersion": "v1.0.10",
    "vehicleScope": ["E-test-1"],
    "dateFrom": "2026-11-12",
    "dateTo": "2029-12-14",
    "planStatus": 2,
    "expireTime": null,
    "itemCount": 6,
    "remark": null,
    "createTime": "2026-11-12T11:09:48",
    "items": [
      {
        "id": 410,
        "tagCode": "tag_378",
        "tagName": "测试-新增",
        "categoryCode": "cate_road_basic_attr",
        "categoryPath": [
          { "categoryCode": "cate_road", "categoryName": "基础道路网" },
          { "categoryCode": "cate_road_basic_attr", "categoryName": "道路基础属性" }
        ],
        "valueType": "ENUM",
        "tagValue": "hhj",
        "sortOrder": 1
      },
      {
        "id": 411,
        "tagCode": "tag_road_facility",
        "tagName": "交通设施-测试编辑",
        "categoryCode": "cate_road_basic_attr",
        "categoryPath": [
          { "categoryCode": "cate_road", "categoryName": "基础道路网" },
          { "categoryCode": "cate_road_basic_attr", "categoryName": "道路基础属性" }
        ],
        "valueType": "ENUM",
        "tagValue": "信号灯",
        "sortOrder": 2
      },
      {
        "id": 412,
        "tagCode": "tag_road_facility",
        "tagName": "交通设施-测试编辑",
        "categoryCode": "cate_road_basic_attr",
        "categoryPath": [
          { "categoryCode": "cate_road", "categoryName": "基础道路网" },
          { "categoryCode": "cate_road_basic_attr", "categoryName": "道路基础属性" }
        ],
        "valueType": "ENUM",
        "tagValue": "标识牌",
        "sortOrder": 3
      },
      {
        "id": 413,
        "tagCode": "tag_road_facility",
        "tagName": "交通设施-测试编辑",
        "categoryCode": "cate_road_basic_attr",
        "categoryPath": [
          { "categoryCode": "cate_road", "categoryName": "基础道路网" },
          { "categoryCode": "cate_road_basic_attr", "categoryName": "道路基础属性" }
        ],
        "valueType": "ENUM",
        "tagValue": "减速带",
        "sortOrder": 4
      },
      {
        "id": 414,
        "tagCode": "tag_road_facility",
        "tagName": "交通设施-测试编辑",
        "categoryCode": "cate_road_basic_attr",
        "categoryPath": [
          { "categoryCode": "cate_road", "categoryName": "基础道路网" },
          { "categoryCode": "cate_road_basic_attr", "categoryName": "道路基础属性" }
        ],
        "valueType": "ENUM",
        "tagValue": "收费站",
        "sortOrder": 5
      },
      {
        "id": 415,
        "tagCode": "tag_road_facility",
        "tagName": "交通设施-测试编辑",
        "categoryCode": "cate_road_basic_attr",
        "categoryPath": [
          { "categoryCode": "cate_road", "categoryName": "基础道路网" },
          { "categoryCode": "cate_road_basic_attr", "categoryName": "道路基础属性" }
        ],
        "valueType": "ENUM",
        "tagValue": "铁路交叉",
        "sortOrder": 6
      }
    ]
  }
}
```

---

## 错误码

| code | msg | 场景 |
| --- | --- | --- |
| 31100 | 打标计划不存在 | 接口二 `id` 无效或计划已被删除 |
| 401 | 账号未登录 | 未带 / token 失效 |

> 业务错误同样返回 HTTP 200，以响应体 `code` 判断。
