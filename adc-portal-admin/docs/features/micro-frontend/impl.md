# 微前端架构 — 实现细节

## 子应用注册 (`src/micro-apps.ts`)

```typescript
export interface MicroAppConfig {
  name: string
  label: string
  path: string
  basePath?: string
  type: 'main' | 'standalone' | 'micro' | 'iframe'
  url?: string
  alive?: boolean
  exec?: boolean
  props?: Record<string, any>
  icon?: string
  order?: number
  supportsUnifiedMenu?: boolean
  menuMode?: 'integrated' | 'standalone'
  sidebarTitle?: string
}
```

关键字段约束：

- `path`：宿主内的主入口路径，例如 `/pipeline`
- `basePath`：子应用在宿主内的基础路径，通常与 `path` 一致
- `type`：
  - `micro`：走 `Wujie`
  - `iframe`：走真实 `iframe`
- `url`：
  - 可以是完整域名，例如 `https://traffic-viewer-test02.deepway-inc.com/`
  - 也可以是同域路径，例如 `/pipeline/`
  - 也可以是精确入口文件，例如 `http://10.80.90.39:9998/magic/web/index.html`

当前接入情况：

- `data-collection`：`micro`
- `data-management`：`micro`
- `data-visualization`：`iframe`
- `slice-analysis-dashboard`：`iframe`，宿主路径 `/slice-analysis-dashboard`，入口当前配置为 `http://10.80.90.39:9998/magic/web/index.html`
- `pipeline`：`micro`，`url` 读取 `VITE_MICRO_PIPELINE_URL`；非生产环境当前指向 `https://adc-pipline-frontend-test.deepway-inc.com/`
- ADC 开放平台管理后台不再登记在 `src/micro-apps.ts`，改由远程菜单注册 `/open-platform-admin/*`，直接渲染宿主本地页面

## 宿主承载模型

开放平台管理后台不再使用微前端承载模型。远程菜单目录 `/open-platform-admin` 下的四个页面菜单分别加载 `openPlatformAdmin/apps/index`、`openPlatformAdmin/apis/index`、`openPlatformAdmin/groups/index`、`openPlatformAdmin/authorization/index`；历史 `/open/open-platform-admin/*` 地址保留跳转兼容。页面是否出现在侧边栏由远程菜单和角色权限决定。

宿主不再为每个子应用写一个单独页面组件入口。统一承载协议如下：

1. 后端菜单命中某个微应用页面
2. 菜单组件统一写成 `micro/MicroAppHost?appKey=<appKey>`
3. Vue Router 进入 `MicroLayout`
4. `MicroAppHost.vue` 根据 `appKey` 查 `src/micro-apps.ts`，入口优先读取菜单 `component` 参数中的 `entryUrl`
5. 宿主根据 `type` 决定：
   - `micro` -> `WujieView`
   - `iframe` -> `IFrame`

### 云端菜单入口覆盖

后端菜单接口保持原状，`entryUrl` 编码在已有 `component` 字符串中，例如 `micro/MicroAppHost?appKey=pipeline&entryUrl=https%3A%2F%2Fapp.example.com%2F`。入口优先级为当前路由菜单参数、匹配菜单前缀的入口（详情页）、本地注册表 `url`。缺省或空白值继续使用旧配置；Wujie 和 iframe 共用该规则。页面地址栏的查询参数不参与入口选择。

菜单 CLI 的 create/update 支持 `--entry-url <已确认的入口>`，自动编码 URL 中的 `?`、`&`、`#`；更新时保留其他组件参数，传空串移除覆盖。API 请求体仍只有原有菜单字段。更新云端菜单后需重新获取菜单数据，例如重新登录。

配置只作用于该菜单及其路径前缀下的详情页，同一应用的其他页面菜单需要分别登记入口。应用注册、挂载类型和 catch-all 仍按现有流程维护，未引入动态注册表。云端入口不会改变子应用自身的 API 地址，开发、测试、生产的入口及 API 必须分别核对。

对于 `micro` 类型，宿主不能只把子应用固定打开到 `url` 根入口。`MicroAppHost` 需要根据当前宿主路由计算 `innerPath`，再把最终目标地址拼成 `microAppUrl` 传给 `WujieView`。否则像 `pipeline` 这类多页面子应用，在宿主里点击不同菜单时会一直落到同一个默认页。

对于 `iframe` 类型，宿主同样会基于当前路由计算最终目标地址。若配置的入口 URL 以 `index.html` 结尾，宿主会按“文件入口”而不是“目录入口”解析，避免把深链拼成 `index.html/foo` 这类错误地址。

这意味着：

- 菜单层永远只表达“交给宿主承载”
- `Wujie` / `iframe` 是宿主运行时策略，不应该写进后端菜单 `component`

## 深链承载路由 (`src/router/modules/remaining.ts`)

每个子应用都需要一个隐藏的 catch-all 路由，负责承接子应用内部深链，例如：

```typescript
{
  path: '/pipeline/:subPath(.*)*',
  component: MicroLayout,
  name: 'PipelineCatchAllRoot',
  meta: { title: 'pipeline', icon: 'ep:share', hidden: true },
  children: [
    {
      path: '',
      component: () => import('@/views/micro/MicroAppHost.vue'),
      name: 'PipelineCatchAll',
      meta: { hidden: true, noCache: true, query: { appKey: 'pipeline' } }
    }
  ]
}
```

约束：

- 必须使用 `MicroLayout`
- 必须隐藏
- 子路由必须进入 `MicroAppHost`
- `meta.query.appKey` 必须与 `src/micro-apps.ts` 的 key 一致

## 宿主传递给子应用的上下文

`getMicroAppProps()` 当前会透传：

```typescript
{
  embedded: true,
  token: getAccessToken() || '',
  tenantId: getTenantId() || '',
  visitTenantId: getVisitTenantId() || '',
  baseUrl: import.meta.env.VITE_BASE_URL || ''
}
```

`MicroAppHost.vue` 还会补充：

- `appKey`
- `basePath`
- `currentPath`
- `currentFullPath`
- `innerPath`
- `menus`
- `permissions`
- `user`
- `theme: { themeId, isDark, primary }`

最终 props 由 `WujieView.vue` 按 `getMicroAppProps()` → `MicroAppHost` 的
`propsData` → `appConfig.props` 合并。

`Wujie` 子应用可通过 `window.$wujie?.props` 读取这些值。

主题变更不会触发 Wujie 重新 `startApp`，因此宿主在主题切换时还会通过
`bus.$emit('portal-theme-change', { themeId, isDark, primary })` 通知已挂载子应用；
子应用应同时处理初始 `props.theme` 和后续事件。iframe 模式不接收 Wujie props。

微应用容器不复用宿主页面 padding：`AppView` 在命中微应用路由时为
`.v-app-view--micro`，padding 为 0；子应用自己的 content padding 负责内容留白。

宿主同时提供完整的确定高度链：`MicroLayout` 的剩余内容空间 → `ElScrollbar` wrap →
微应用专用 view → `AppView` → `MicroAppHost` → `WujieView` → 块级 `wujie-app`。
微应用专用 view 使用 `height:100%; min-height:0; overflow:hidden`，普通门户页面继续自然高度滚动。
`MicroAppHost` 不再通过 `min-height:calc(100vh - 顶栏 - 页签)` 猜测高度；页签开关、窗口缩放由外壳 flex 分配空间。
Wujie 元素必须 `display:block`，否则自定义元素的 inline 行盒无法正确承接百分比高度。
iframe 入口也填满宿主容器，去除 iframe 行盒空隙；不改子应用内部的滚动和业务逻辑。

`getEmbeddedApp()` 统一识别布局中的嵌入入口：优先使用路由 `meta.query.appKey`，缺省按已注册的
`micro/iframe` 应用基础路径匹配，覆盖没有独立菜单元数据的详情深链；本地 main/standalone 页面不受影响。


其中：

- `currentPath` / `currentFullPath` 表示宿主当前实际命中的菜单路由
- `innerPath` 表示去掉宿主 `basePath` 后，应该交给子应用内部路由系统消费的路径
- `micro` 类型子应用的最终加载 URL 需要基于 `innerPath` 动态拼接，而不是始终使用 `url` 根路径

## 子应用侧约束

子应用如果要稳定嵌入宿主，需要满足下面几条：

1. 路由 basename 必须跟随 `BASE_URL` 或宿主传入的基础路径
2. 嵌入态需要隐藏自己的侧边栏和品牌区，避免双导航
3. 接口认证优先读取宿主透传的 token
4. 接口网关优先与宿主统一，避免同一页面跨两个认证域

额外约束：

- 如果子应用构建时 `base=/`，那么子应用内部 React/Vue Router 的页面路径仍然必须写成相对 basename 的形式，例如 `designer`、`instances`、`components`
- 如果子应用构建时 `base=/pipeline/`，同样不能在页面路由里重复声明 `/pipeline` 前缀
- 不要在子应用内部再重复声明 `/pipeline/designer` 这类“带宿主前缀”的路由，否则嵌入到宿主后会出现菜单能切换、但页面总回到默认入口的问题

`pipeline` 当前已经按这个模型改造：

- 嵌入态隐藏自己的 sider
- API 网关通过独立仓库 `VITE_API_BASE_URL` 注入，仍与宿主保持一致
- 请求头优先读取 `window.$wujie?.props?.token`
- 子应用内部路由改为 basename 相对路径，避免和宿主 `/pipeline` 前缀重复

## 菜单模型

新增子应用时，后端菜单必须同步创建，否则宿主虽然能承载，但用户没有入口。

菜单协议固定如下：

- 顶级目录：
  - `type=dir`
  - `path=/pipeline`
- 页面菜单：
  - `type=menu`
  - `path=dashboard`
  - `component=micro/MicroAppHost?appKey=pipeline`
  - `componentName=PipelineDashboard`
- 按钮权限：
  - `type=button`
  - `parentId=<页面菜单ID>`
  - `permission=pipeline:dashboard:create`

强约束：

- 目录 `path` 必须以 `/` 开头
- 页面 `path` 必须是相对路径
- `componentName` 必须全局唯一
- `component` 不能写成子应用真实组件路径

菜单 CLI 已沉淀在：

```text
.claude/skills/menu-management/menu-cli.ts
```

## 部署模式

### 独立域名部署

适用于已有独立发布链路的子应用，例如：

```env
VITE_MICRO_DATA_VISUALIZATION_URL='https://traffic-viewer-test02.deepway-inc.com/'
```

特点：

- 子应用独立部署
- 宿主只需要配置子应用访问地址
- 更适合已有独立域名和独立 Nginx 的系统

### 同域路径部署

适用于不单独暴露域名、直接跟宿主一起发版的子应用，例如：

```env
VITE_MICRO_PIPELINE_URL='/pipeline/'
```

这类模式的要求包括：

- 子应用构建产物可挂在 `/pipeline/`
- 宿主 Nginx 需要配置 `/pipeline/` 的静态资源和 SPA fallback
- 构建链路需要同时打宿主与子应用

`pipeline` 已不再采用这一模式。当前实现改为：

- 独立仓库：`/home/bai/datas/work/pipline-frontend`
- 宿主非生产环境通过 `VITE_MICRO_PIPELINE_URL=https://adc-pipline-frontend-test.deepway-inc.com/` 访问
- 主仓库不再保留 `VITE_MICRO_PIPELINE_PROXY_TARGET` 或联合构建脚本

`MicroAppHost` 还会兼容后端菜单重复写入子应用基础路径的情况。例如宿主当前路径如果是
`/pipeline/pipeline/designer`，会先按 `basePath=/pipeline` 得到 `/pipeline/designer`，再去掉重复的
`/pipeline` 前缀，最终传给子应用 `/designer`。这只是兼容兜底，菜单仍推荐避免重复前缀。

菜单渲染层对已经以 `/` 开头的子路由按绝对路径处理，不再额外拼接父目录路径，避免
`/pipeline/runtime` 在 `/pipeline` 目录下被渲染成 `/pipeline/pipeline/runtime`。微应用页面挂载后还会
把当前匹配到的微应用菜单标题同步回 TagsView，避免标签页停留在父目录标题。

## 构建链路

当前主仓库只构建宿主本身。`pipeline` 的构建和发布迁移到独立仓库：

```text
/home/bai/datas/work/pipline-frontend
```

宿主侧只保留子应用地址配置和嵌入承载逻辑。

## Nginx

宿主当前 `nginx.conf` 只负责主应用自身：

- 宿主产物：`/data/web/`
- `/` -> 宿主 SPA fallback
- JS 资源的跨域响应头

独立 `pipeline` 站点需要在自己的 Nginx 中负责：

- 根路径 `/` 的 SPA fallback
- 允许宿主域名拉取入口页和静态资源（CORS）

### 独立域名子应用的 CORS 要求

`type='micro'` 子应用通过 wujie 加载。wujie 会先用 `fetch()` 拉取子应用的入口 `index.html`，然后子应用内部的 `<script crossorigin>` / `<link crossorigin>` 再用 CORS 模式加载 JS/CSS。因此子应用服务器必须对以下资源返回 `Access-Control-Allow-Origin`：

- 入口页（`index.html`）
- JS/CSS/字体/图片等静态资源

示例配置（已写入 `pipline-frontend/nginx.conf`）：

```nginx
server {
  listen 80;
  server_name localhost;
  root /data/web;
  index index.html;

  location / {
    if ($request_method = 'OPTIONS') {
      add_header Access-Control-Allow-Origin * always;
      add_header Access-Control-Allow-Methods "GET, POST, OPTIONS, HEAD" always;
      add_header Access-Control-Allow-Headers "DNT,Keep-Alive,User-Agent,Cache-Control,Content-Type,Authorization" always;
      add_header Access-Control-Max-Age 1728000 always;
      add_header Content-Length 0 always;
      return 204;
    }

    try_files $uri $uri/ /index.html;
  }

  location ~* \\.(html|js|mjs|css|ico|png|jpe?g|gif|svg|webp|woff2?|ttf|eot|otf|wasm|json|map)$ {
    add_header Cross-Origin-Resource-Policy "cross-origin" always;
    add_header Access-Control-Allow-Origin * always;
    try_files $uri =404;
  }
}
```

缺少这些响应头时，浏览器会报 CORS 错误，宿主点击 pipeline 菜单后无法加载子应用，控制台可见类似 `Access to fetch at '...' from origin '...' has been blocked by CORS policy` 的报错。

## 缓存策略

- 微应用菜单页面统一强制 `noCache: true`
- `Wujie alive` 默认也保持 `false`
- 目标是避免路由上下文、权限和 token 保留旧值

## 新增子应用 Checklist

1. 在 `src/micro-apps.ts` 注册子应用
2. 新菜单通过 `component` 的 `entryUrl` 登记当前环境入口；旧菜单的 `.env*` 地址继续兜底
3. 在 `remaining.ts` 增加 catch-all 承载路由
4. 子应用侧实现嵌入态隐藏导航、token 透传、基础路径适配
5. 如果是同域部署，补齐构建脚本、submodule/仓库接入和 Nginx 路径映射；如果是独立域名部署，确保子应用仓库单独发布
6. 用菜单 CLI 创建目录、页面菜单、按钮权限
7. 验证刷新深链、菜单高亮、token 透传、接口网关和静态资源加载
