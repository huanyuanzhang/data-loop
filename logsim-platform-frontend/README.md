# LogSim Platform Frontend

LogSim 仿真平台独立前端仓库，基于 React、TypeScript、Vite 和 Ant Design。

## 本地启动

```bash
npm install
npm run dev
```

默认访问地址为 <http://127.0.0.1:5180/>。本地 `/api` 请求通过 Vite 代理到
`http://127.0.0.1:7100`，可在 `.env.local` 中覆盖 `VITE_PROXY_TARGET`。

## 环境与构建

| 命令 | 配置文件 | API 地址 |
| --- | --- | --- |
| `npm run dev` | `.env` + `.env.local` | 本地 Vite 代理 |
| `npm run build:dev` | `.env` + `.env.dev` | 测试统一网关 |
| `npm run build:test` | `.env` + `.env.test` | 测试统一网关 |
| `npm run build:prod` | `.env` + `.env.prod` | 生产统一网关 |

构建产物输出到 `dist/`。Vite 环境变量会在构建时写入产物；如需更换 API 地址，修改对应环境文件中的 `VITE_API_BASE_URL` 后重新构建。

## 独立部署

仓库根目录提供了 `nginx.conf`，部署布局与 `pipline-frontend` 保持一致：

```text
dist/ -> /data/web/
nginx.conf -> Nginx server 配置
```

示例：

```bash
npm ci
npm run build:test
sudo mkdir -p /data/web
sudo cp -r dist/. /data/web/
sudo nginx -t
sudo nginx -s reload
```

开发、测试和生产构建均通过 ADC 统一网关访问 LogSim 后端；本地开发仍使用 Vite 代理连接 `127.0.0.1:7100`。

## 集成文档

其他项目拆分独立前端或接入 Wujie 时，参考
[前端独立拆分与 Wujie 微前端集成指南](docs/standalone-and-wujie-integration.md)。

## 目录结构

```text
src/
  api/          后端接口封装
  components/   通用组件
  layout/       后台布局
  pages/        页面模块
  routes/       路由配置
  styles/       全局样式和主题
  types/        前端类型定义
```

## 绑定远程仓库

```bash
git remote add origin <logsim-frontend-repository-url>
git push -u origin release
```

此仓库由原 `logsim-platform/frontend` 目录拆分而来，保留了相关提交历史。

# 贡献与反馈
