# ADC 网关 API 分组索引

基于 OpenAPI Spec 提取的所有 API 资源分组。完整 Swagger 文档见: https://adc-gw-test.deepway-inc.com/doc.html

## 管理后台 (admin-api/system) — 207 个接口

| 资源 | 接口数 | 路径前缀 | 说明 |
|---|---|---|---|
| area | 2 | `/system/area/` | 地区管理（树、IP 查地区） |
| auth | 10 | `/system/auth/` | 认证（登录、登出、注册、刷新 Token、社交登录） |
| captcha | 2 | `/system/captcha/` | 验证码（获取、校验） |
| dept | 8 | `/system/dept/` | 部门管理（CRUD + 精简列表） |
| dict-data | 9 | `/system/dict-data/` | 字典数据（CRUD + 导出）⏩ 已有专用 skill |
| dict-type | 9 | `/system/dict-type/` | 字典类型（CRUD + 导出）⏩ 已有专用 skill |
| login-log | 3 | `/system/login-log/` | 登录日志（分页、详情、导出） |
| mail-account | 8 | `/system/mail-account/` | 邮箱账号（CRUD + 精简列表） |
| mail-log | 2 | `/system/mail-log/` | 邮件日志（分页、详情） |
| mail-template | 9 | `/system/mail-template/` | 邮件模版（CRUD + 发送） |
| menu | 8 | `/system/menu/` | 菜单管理（CRUD + 精简列表）⏩ 已有专用 skill |
| notice | 7 | `/system/notice/` | 通知公告（CRUD + 推送） |
| notify-message | 7 | `/system/notify-message/` | 站内信（分页、已读、未读数） |
| notify-template | 9 | `/system/notify-template/` | 站内信模版（CRUD + 发送） |
| oauth2 | 7 | `/system/oauth2/` | OAuth2 认证（Token、授权） |
| oauth2-client | 6 | `/system/oauth2-client/` | OAuth2 客户端（CRUD） |
| oauth2-token | 3 | `/system/oauth2-token/` | OAuth2 Token 管理 |
| operate-log | 3 | `/system/operate-log/` | 操作日志（分页、详情、导出） |
| permission | 5 | `/system/permission/` | 权限分配（用户角色、角色菜单、数据权限） |
| post | 9 | `/system/post/` | 岗位管理（CRUD + 导出） |
| role | 9 | `/system/role/` | 角色管理（CRUD + 导出） |
| sms | 4 | `/system/sms/callback/` | 短信回调（腾讯云/七牛/华为/阿里云） |
| sms-channel | 8 | `/system/sms-channel/` | 短信渠道（CRUD） |
| sms-log | 3 | `/system/sms-log/` | 短信日志（分页、详情、导出） |
| sms-template | 10 | `/system/sms-template/` | 短信模板（CRUD + 发送 + 导出） |
| social-client | 7 | `/system/social-client/` | 社交客户端（CRUD） |
| social-user | 5 | `/system/social-user/` | 社交用户（绑定、列表） |
| tenant | 10 | `/system/tenant/` | 租户管理（CRUD + 导出） |
| tenant-package | 8 | `/system/tenant-package/` | 租户套餐（CRUD） |
| user | 17 | `/system/user/` | 用户管理（CRUD + 导入导出 + 个人中心） |

## 管理后台 (admin-api/infra) — 99 个接口

| 资源 | 接口数 | 路径前缀 | 说明 |
|---|---|---|---|
| api-access-log | 3 | `/infra/api-access-log/` | API 访问日志 |
| api-error-log | 4 | `/infra/api-error-log/` | API 错误日志 |
| codegen | 11 | `/infra/codegen/` | 代码生成器 |
| config | 8 | `/infra/config/` | 参数配置 |
| data-source-config | 6 | `/infra/data-source-config/` | 数据源配置 |
| demo01-contact | 7 | `/infra/demo01-contact/` | 示例联系人（演示用） |
| demo02-category | 6 | `/infra/demo02-category/` | 示例分类（演示用） |
| demo03-student-erp | 19 | `/infra/demo03-student-erp/` | 示例学生 ERP（演示用） |
| demo03-student-inner | 9 | `/infra/demo03-student-inner/` | 示例学生内联（演示用） |
| demo03-student-normal | 9 | `/infra/demo03-student-normal/` | 示例学生普通（演示用） |
| file | 8 | `/infra/file/` | 文件管理（上传/下载/预签名 URL） |
| file-config | 8 | `/infra/file-config/` | 文件配置（存储配置） |
| redis | 1 | `/infra/redis/` | Redis 监控 |

## RPC 内部接口 (rpc-api) — 57 个接口

| 资源 | 接口数 | 路径前缀 | 说明 |
|---|---|---|---|
| system 各资源 | 51 | `/rpc-api/system/` | 内部 RPC 调用 |
| infra 各资源 | 6 | `/rpc-api/infra/` | 内部 RPC 调用 |

## App 公开接口 (app-api) — 6 个接口

| 资源 | 接口数 | 路径前缀 | 说明 |
|---|---|---|---|
| system/area | 1 | `/app-api/system/area/` | 地区树 |
| system/dict-data | 1 | `/app-api/system/dict-data/` | 字典数据查询 |
| system/tenant | 1 | `/app-api/system/tenant/` | 域名查租户 |
| infra/file | 3 | `/app-api/infra/file/` | 文件上传 |

## 其他

| 资源 | 接口数 | 路径前缀 | 说明 |
|---|---|---|---|
| easyTrans | 2 | `/easyTrans/proxy/` | EasyTrans 数据翻译代理 |

## 通用 CRUD 模式

大多数管理后台资源遵循相同的 CRUD 模式：

| 操作 | 方法 | URL 模式 | 示例 |
|---|---|---|---|
| 分页查询 | GET | `/{resource}/page?pageNo=1&pageSize=10` | `/system/user/page` |
| 精简列表 | GET | `/{resource}/simple-list` | `/system/dept/simple-list` |
| 全量列表 | GET | `/{resource}/list-all-simple` | `/system/role/list-all-simple` |
| 查询详情 | GET | `/{resource}/get?id={id}` | `/system/user/get?id=1` |
| 新增 | POST | `/{resource}/create` | `/system/user/create` |
| 修改 | PUT | `/{resource}/update` | `/system/user/update` |
| 删除 | DELETE | `/{resource}/delete?id={id}` | `/system/user/delete?id=1` |
| 批量删除 | DELETE | `/{resource}/delete-list` | `/system/user/delete-list` |
| 导出 | GET | `/{resource}/export-excel` | `/system/user/export-excel` |

## 通用响应格式

```json
{
  "code": 0,       // 0=成功, 非0=失败
  "msg": "success",
  "data": null | {} | []
}
```

常见错误码:
- `401` — Token 无效或过期
- `403` — 无权限
- `400` — 参数校验失败
- `404` — 资源不存在