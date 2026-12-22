# 微前端架构 — 接入流程

## 目标

新增一个子应用时，要一次性完成四件事：

1. 宿主可承载
2. 子应用可嵌入
3. 部署链路可发布
4. 后端菜单有入口

缺一项都不算接入完成。

## 1. 选择部署模式

### 独立域名

适用于已经有独立发布链路的系统：

```env
VITE_MICRO_FOO_URL='https://foo-test.deepway-inc.com/'
```

宿主只负责访问它，不负责一起打包。

`pipeline` 当前采用这一模式，测试环境入口为：

```env
VITE_MICRO_PIPELINE_URL='https://adc-pipline-frontend-test.deepway-inc.com/'
```

如果对方只提供了现成的 HTML 入口，也可以直接配置成精确入口文件，例如：

```env
VITE_MICRO_SLICE_ANALYSIS_DASHBOARD_URL='http://10.80.90.39:9998/magic/web/index.html'
```

宿主会把这类地址按入口文件处理，不会错误拼成 `index.html/<subPath>`。

### 同域路径

适用于不单独给域名、直接和宿主一起部署的系统：

```env
VITE_MICRO_PIPELINE_URL='/pipeline/'
```

宿主需要同时负责：

- 拉取子应用代码
- 构建子应用
- 部署子应用静态资源
- 配置 Nginx 路径转发和 fallback

## 2. 宿主注册子应用

在 `src/micro-apps.ts` 新增配置：

```typescript
pipeline: {
  name: 'pipeline',
  label: 'pipeline',
  path: '/pipeline',
  basePath: '/pipeline',
  type: 'micro',
  url: `${import.meta.env.VITE_MICRO_PIPELINE_URL || 'https://adc-pipline-frontend-test.deepway-inc.com/'}`,
  alive: false,
  exec: true,
  icon: 'ep:share',
  order: 5,
  supportsUnifiedMenu: true,
  menuMode: 'integrated',
  sidebarTitle: 'pipeline'
}
```

规则：

- `name` 与后续 `appKey` 保持一致
- `path` / `basePath` 与子应用实际挂载前缀一致
- `url` 可以是绝对域名，也可以是同域路径；它是旧菜单的兜底，新菜单优先使用云端 `entryUrl`
- 默认 `alive: false`

## 3. 增加 catch-all 承载路由

在 `src/router/modules/remaining.ts` 新增隐藏路由：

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

这是宿主深链刷新的前提，不能省。

## 4. 改造子应用

子应用必须支持嵌入态：

1. 识别宿主上下文，例如 `window.__POWERED_BY_WUJIE__` 或 `window.$wujie?.props`
2. 隐藏自身侧边栏、品牌区、重复导航
3. 路由 basename 跟随部署前缀
4. 接口认证优先读取宿主 token
5. 接口网关优先与宿主一致

其中第 3 条要特别注意：

- 如果子应用部署在独立域名根路径，构建配置中的 `base` / router `basename` 应该是 `/`
- 如果子应用部署在 `/pipeline/` 这类路径前缀下，构建配置中的 `base` / router `basename` 应该与之保持一致
- 但子应用内部页面路由不应该再写成 `/pipeline/designer`、`/pipeline/components`
- 正确写法应是 basename 之下的相对页面路径，例如 `/designer`、`/components`

否则宿主虽然能命中 `/pipeline/<page>`，子应用内部却可能把多个菜单都解析回自己的默认页。

如果子应用不满足这些条件，就算能打开，也会出现双菜单、刷新 404、权限失效或接口跨域问题。

## 5. 配置部署链路

### 独立域名子应用

通常只需要：

1. 子应用自己发布
2. 通过云端菜单 `component` 的 `entryUrl` 参数登记访问地址，旧菜单继续使用宿主 `.env*` 兜底
3. 验证 CORS / 鉴权是否兼容

`pipeline` 当前已经从主仓库拆出，独立仓库位于：

```text
/home/bai/datas/work/pipline-frontend
```

#### CORS 验证清单

独立域名部署的子应用必须让宿主能够跨域加载入口页和静态资源：

- [ ] 入口 `index.html` 可正常返回
- [ ] `index.html` 响应头包含 `Access-Control-Allow-Origin: <宿主域名>`
- [ ] JS/CSS/字体/图片等静态资源响应头同样包含上述 CORS 头
- [ ] 宿主浏览器控制台没有 `CORS policy` / `blocked by CORS` 报错
- [ ] wujie `load-error` 事件未触发

`pipline-frontend` 已提供参考 Nginx 配置：`nginx.conf`。核心是为所有静态资源返回 `Access-Control-Allow-Origin: *`。

### 同域路径子应用

如果仍需要同域路径部署，可以采用 Git submodule，例如：

```text
vendor/pipeline-platform
```

然后在宿主 `package.json` 增加联合构建脚本：

```json
{
  "build:all:dev": "npm --prefix vendor/pipeline-platform/frontend ci && npm --prefix vendor/pipeline-platform/frontend run build && npm run build:dev"
}
```

Jenkins 需要：

1. checkout 时开启 submodule
2. build 前执行 `git submodule sync --recursive`
3. build 前执行 `git submodule update --init --recursive`

Nginx 需要：

1. 宿主根目录指向 `/data/web`
2. 子应用目录指向 `/data/web/pipeline`
3. 为 `/pipeline/` 配置 SPA fallback 到 `/pipeline/index.html`

## 6. 创建后端菜单

新增子应用时，必须同步创建菜单。否则页面能访问，但用户没有入口。

当前统一使用：

```text
.claude/skills/menu-management/menu-cli.ts
```

目录示例：

```bash
npx tsx .claude/skills/menu-management/menu-cli.ts --action create --type dir --name "pipeline" --path "/pipeline" --icon "ep:share" --sort 5
```

页面示例：

```bash
npx tsx .claude/skills/menu-management/menu-cli.ts --action create --type menu --name "平台概览" --path "dashboard" --parentId <目录ID> --component "micro/MicroAppHost?appKey=pipeline" --entry-url "https://app.example.com/" --componentName "PipelineDashboard" --permission "pipeline:dashboard:query" --sort 1
```

规则：

- 顶级目录 `path` 以 `/` 开头
- 页面 `path` 不能以 `/` 开头
- `component` 一律使用 `micro/MicroAppHost?appKey=<appKey>`
- `componentName` 必须全局唯一
- 按钮权限单独创建，不要塞到页面菜单里

`--entry-url` 自动编码进已有 `component` 字符串，后端无需新增字段。示例域名须替换为经部署信息确认的实际地址，开发、测试、生产分别登记并核对子应用 API 配置。旧菜单不带参数时保持原行为；详情页复用匹配菜单前缀的入口，兄弟页面菜单应分别配置。更新后重新获取菜单数据（例如重新登录）。

## 7. 验证

至少验证下面这些项：

1. 宿主菜单可见且点击可进入
2. 浏览器直接刷新子应用深链不 404
3. 子应用嵌入态没有双侧边栏
4. 子应用接口自动带上宿主 token
5. 子应用接口请求走正确网关
6. 独立域名部署时，入口页与静态资源可被宿主正常拉取
7. 同域部署时，`/pipeline/asset...` 静态资源可正常返回
8. 如果走同域部署，Jenkins 能完整拉取 submodule 并产出主应用与子应用 dist
9. 点击同一个子应用下的不同菜单时，不会都落到同一个默认页
