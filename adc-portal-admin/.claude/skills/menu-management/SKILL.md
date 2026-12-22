---
name: menu-management
description: Manage ADC portal cloud menus, button permissions, and external application entry URLs through the existing menu CLI. Use for menu CRUD or connecting an external application through the shared MicroAppHost.
---

# menu-management

## Purpose

通过 CLI 直接调用后端 API 完成菜单（目录/菜单/按钮）的增删改查，无需打开前端菜单管理页面。Token 通过 Playwright 有头浏览器手动登录超级管理员后自动提取。

当前仓库的微应用是“外部项目接入”模式，不再在本仓库内创建 `micro-apps/` 子目录。为外部微应用配置菜单时，菜单模型必须遵循宿主统一承载协议。

当前宿主已切换为“`MicroAppHost` 统一入口 + 宿主侧决定挂载策略”的模式：

- 远程菜单使用 `component=micro/MicroAppHost?appKey=...`，新菜单通过附加 `entryUrl` 查询参数登记当前环境入口
- 具体页面最终走 `Wujie` 还是原生 `iframe`，由 `src/micro-apps.ts` 里的 `type` 决定
- 例如 `data-visualization` 虽然运行时走 `iframe`，菜单 `component` 仍然必须写成 `micro/MicroAppHost?appKey=data-visualization`

## Triggers

- 用户提到"创建菜单"、"新增菜单"、"添加菜单路由"
- 用户提到"修改菜单"、"更新菜单"
- 用户提到"删除菜单"、"删掉菜单"
- 用户说"在菜单管理里加一个 XXX"
- 用户说"把这个页面的菜单配上"
- 新增页面后需要同步创建对应菜单和按钮权限
- 用户提到"接入子项目"、"接入子应用"、"接入外部微应用"
- 用户需要为外部微应用页面创建远程菜单

## Prerequisites

- Node.js 18+
- Playwright 已安装（`npx playwright install chromium`）
- 能访问测试环境后端 API
- 有超级管理员账号

## Quick Start

```bash
# 列出所有菜单
npx tsx .claude/skills/menu-management/menu-cli.ts --action list

# 查看菜单详情
npx tsx .claude/skills/menu-management/menu-cli.ts --action get --id 123

# 新增目录
npx tsx .claude/skills/menu-management/menu-cli.ts --action create \
  --type dir --name "数据资产" --path "/data" --icon "ep:folder" --sort 1

# 在目录下新增菜单
npx tsx .claude/skills/menu-management/menu-cli.ts --action create \
  --type menu --name "切片数据" --path "slice" --parentId 100 \
  --component "data/slice/index" --componentName "DataSlice" \
  --permission "data:slice:query" --sort 1

# 为外部微应用页面新增菜单
npx tsx .claude/skills/menu-management/menu-cli.ts --action create \
  --type menu --name "标注工具" --path "annotation" --parentId 200 \
  --component "micro/MicroAppHost?appKey=data-management" \
  --entry-url "https://app.example.com/" \
  --componentName "DataManagementAnnotation" \
  --permission "data-management:annotation:query" --sort 1

# 为 iframe 挂载的外部微应用页面新增菜单
npx tsx .claude/skills/menu-management/menu-cli.ts --action create \
  --type menu --name "数据可视化" --path "visualization" --parentId 300 \
  --component "micro/MicroAppHost?appKey=data-visualization" \
  --entry-url "https://viewer.example.com/" \
  --componentName "DataVisualizationIndex" \
  --permission "data-visualization:index:query" --sort 1

# 在菜单下新增按钮
npx tsx .claude/skills/menu-management/menu-cli.ts --action create \
  --type button --name "新增" --permission "data:slice:create" --parentId 101 --sort 1

# 修改菜单
npx tsx .claude/skills/menu-management/menu-cli.ts --action update \
  --id 101 --name "切片数据管理" --sort 2

# 删除菜单
npx tsx .claude/skills/menu-management/menu-cli.ts --action delete --id 101
```

## Options

| 选项 | 说明 | 默认值 |
|---|---|---|
| `--action` | 操作类型：`list` / `get` / `create` / `update` / `delete` | 必填 |
| `--id` | 菜单 ID（get/update/delete 必填） | - |
| `--type` | 菜单类型：`dir`(目录) / `menu`(菜单) / `button`(按钮) | - |
| `--name` | 菜单名称 | - |
| `--path` | 路由地址（目录/菜单必填） | - |
| `--icon` | 图标（如 `ep:folder`） | - |
| `--component` | 组件路径（菜单必填，如 `data/slice/index`） | - |
| `--entry-url` | 微应用入口，自动编码到已有 `component` 字符串；create/update 支持，空串移除覆盖 | 沿用本地环境配置 |
| `--componentName` | 组件名称（菜单必填，如 `DataSlice`） | - |
| `--permission` | 权限标识（如 `data:slice:query`） | - |
| `--sort` | 显示排序 | 0 |
| `--parentId` | 父菜单 ID（0=根节点） | 0 |
| `--status` | 状态：0=开启, 1=禁用 | 0 |
| `--visible` | 是否显示：`true` / `false` | true |
| `--keepAlive` | 是否缓存：`true` / `false` | true |
| `--alwaysShow` | 总是显示：`true` / `false` | true |
| `--base-url` | API 基础地址 | `https://adc-gw-test.deepway-inc.com/admin-api` |
| `--login-url` | 登录页地址 | `https://adc-portal-test.deepway-inc.com/login` |
| `--token` | 直接传入 Token（跳过浏览器登录） | - |

## API Contracts

本 skill 封装的接口：

`entryUrl` 不是后端菜单字段；CLI 仅修改现有 `component` 字符串，不向接口发送额外的 DTO 字段。

| 操作 | 方法 | 路径 |
|---|---|---|
| 查询列表 | GET | `/system/menu/list` |
| 查询详情 | GET | `/system/menu/get?id={id}` |
| 新增 | POST | `/system/menu/create` |
| 修改 | PUT | `/system/menu/update` |
| 删除 | DELETE | `/system/menu/delete?id={id}` |

请求头：`Authorization: Bearer {accessToken}`

## External Micro App Menu Model

外部微应用菜单必须按下面的宿主协议创建：

- 顶级目录：
  - `type=dir`
  - `path=/data-management`
- 微应用页面：
  - `type=menu`
  - `path=annotation`
  - `component=micro/MicroAppHost?appKey=data-management`
  - `componentName=DataManagementAnnotation`
  - `permission=data-management:annotation:query`
- 按钮权限：
  - `type=button`
  - `parentId=<页面菜单ID>`
  - `permission=data-management:annotation:create`

关键规则：

- 目录 `path` 必须以 `/` 开头
- 页面 `path` 必须是相对路径，不能以 `/` 开头
- 外部微应用页面的 `component` 必须指向 `micro/MicroAppHost?appKey=<appKey>`，可附加编码后的 `entryUrl`
- 新建微应用页面菜单必须登记经部署信息确认的当前环境入口，优先使用 `--entry-url` 自动编码；上述示例域名必须替换。旧菜单允许缺省，继续读取本地注册表及其环境变量
- `entryUrl` 仅控制前端入口；首次接入或修改环境配置时，必须核对开发、测试、生产菜单入口与子应用 API 环境，不能靠删掉域名的 `-test` 推测生产地址
- 当前路由优先使用菜单参数；详情页仅复用匹配菜单前缀的入口。同一应用有多个页面菜单时应分别登记一致的入口，缺省的兄弟菜单仍走旧兜底
- 菜单 `component` 只表达“交给宿主的 `MicroAppHost` 承载”，不表达最终挂载策略
- `Wujie` / `iframe` 是宿主运行时策略，来源于 `src/micro-apps.ts`，不要试图在菜单 `component` 上区分
- 不要把 `component` 写成外部项目里的真实组件路径，宿主无法解析
- `componentName` 必须全局唯一
- 页面权限和按钮权限都应使用子应用自己的权限前缀
- 外部微应用页面即使菜单上设置了 `keepAlive=true`，宿主也会强制 `noCache=true`；不要把 `--keepAlive` 当成微应用标签页保活开关

首次接入时核对现有宿主注册项和承载路由；当前代码仍从本地注册表读取挂载类型及基础路径，单独填写 `entryUrl` 尚不能替代这些配置。修改已接入应用的域名只需更新菜单入口。

更新已有菜单入口可使用 `--action update --id <ID> --entry-url <入口>`，CLI 会保留已有组件及其他参数；使用 `--entry-url ""` 移除覆盖，恢复本地配置。创建/更新后回读 `component` 确认参数，再刷新菜单缓存（例如重新登录）。本流程不引入动态应用注册，现有本地应用注册、挂载类型和承载路由继续保留。

## 子应用嵌入检查

首次接入或修改嵌入行为时，同时检查以下约定；仅调整菜单名称、排序或域名时按受影响项检查：

- 统一使用 `MicroAppHost` 承载；子应用在独立访问时保留自身布局，嵌入时识别 Wujie 标记或 `props.embedded` 并隐藏重复导航，卸载时清理附加样式状态。
- Token 优先读取 `$wujie.props.token`，独立访问才回退浏览器存储；请求使用 `Authorization: Bearer <token>`，不把 Token、密钥写入源码、菜单或文档。
- 宿主去掉挂载前缀后传递内部路径；子应用路由、资源基础路径与自身部署目录一致，避免把宿主前缀重复写入内部路由。详情和编辑页无需逐一新增导航菜单，但要确认深链刷新可达。
- 子应用 API、下载和预览共用 API 根地址。开发、测试、生产必须有对应配置和构建命令，核对最终解析值；Vite 的生产模式也会读取 `.env.local`。入口参数不会覆盖 API 配置，构建时注入的 API 地址变更后需重新构建子应用。
- 入口 HTML、JS/CSS 和其他资源可被宿主跨域加载，静态服务器支持 SPA fallback；HTTPS 宿主使用 HTTPS 入口。
- 交付时区分源码/构建检查和实际浏览器观察；独立访问、嵌入访问、详情刷新、菜单高亮及鉴权的未验证项如实记录。

具体路径映射、承载路由和部署说明复用项目文档：[接入流程](../../../docs/features/micro-frontend/onboarding.md)、[实现细节](../../../docs/features/micro-frontend/impl.md)。

## Token 获取流程

Token 获取按以下优先级依次尝试：

1. **`--token` 参数**：直接传入 Token，跳过后续所有步骤
2. **Playwright 有头浏览器**：自动打开 Chromium 导航到登录页，用户在浏览器中手动登录（iHome/钉钉/账号密码），脚本轮询检测 `localStorage.ACCESS_TOKEN`，获取后自动关闭浏览器
3. **手动输入（兜底）**：Playwright 失败时，提示用户粘贴 Token 或完整的 curl 命令，自动解析 curl 中的 Bearer token

支持 `--token` 参数跳过浏览器登录和手动输入，直接复用已有 Token。

## Loaded Rules

- `quality-gates-rules`

## Verification

- [ ] `--action list` 能正确输出菜单树
- [ ] `--action create` 三种类型（dir/menu/button）均能成功创建
- [ ] 外部微应用页面菜单使用 `micro/MicroAppHost?appKey=...` 模式
- [ ] `--entry-url` 编码在 `component` 中，回读可还原含 `?`、`&`、`#` 的入口，API 请求体没有新增 `entryUrl` 字段
- [ ] 有入口参数的菜单使用云端地址；缺省旧菜单继续使用环境配置；详情页按匹配菜单前缀复用入口
- [ ] iframe 挂载的外部微应用页面仍使用 `micro/MicroAppHost?appKey=...`，不直接写外部真实组件路径
- [ ] `--action update` 能正确修改菜单字段
- [ ] `--action delete` 能成功删除菜单
- [ ] `--token` 参数跳过浏览器登录
- [ ] 错误响应能正确展示给用户
