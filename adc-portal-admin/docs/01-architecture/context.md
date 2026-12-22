# Architecture Context

## 系统概述

ADC Portal Admin 是 OpenADC 自动驾驶数据闭环管理平台的前端管理系统。采用 Vue 3 + TypeScript 技术栈，通过 REST API 与 Java 后端（RuoYi-Vue-Pro 框架）通信。

## 外部依赖

| 依赖 | 用途 | 方式 |
|---|---|---|
| Java Backend API | 业务数据 CRUD、认证、权限 | RESTful HTTP (Axios) |
| Element Plus | UI 组件库 | npm 依赖 |
| ECharts | 数据可视化图表 | npm 依赖 |
| WujieVue | 微前端子应用容器 | npm 依赖 |
| Apifox | API 契约管理与自动化测试 | CLI / 独立工具 |

## 核心数据流

```
用户操作 → Vue Router 导航
  → 路由守卫 (permission.ts) 检查权限
  → 页面组件渲染
    → Axios 请求 (src/config/axios/service.ts)
      → 请求拦截器：注入 Token
      → 后端 API 处理
      → 响应拦截器：错误处理 / Token 刷新
    → Pinia Store 更新
  → 视图更新
```

### 认证数据流

```
登录页提交凭证
  → 后端认证 → 返回 Token
  → 存储到 Cookie
  → 路由守卫触发 → 获取用户信息
  → 动态生成路由 → 进入首页
```

### 微前端数据流

```
主应用导航到子应用路由
  → WujieVue 容器加载子应用 HTML/JS
  → 子应用独立运行，共享主应用 Token
  → 子应用通过 props 与主应用通信
```

## 运行边界

- **运行环境**：浏览器（Chrome / Edge / 现代浏览器）
- **构建目标**：ES2020+，配合 `@vitejs/plugin-legacy` 做向下兼容
- **网络**：需连接后端 API 网关，支持 `.env.*` 多环境配置
- **存储**：localStorage（主题/布局偏好）、Cookie（Token）
- **微前端**：子应用独立部署，通过 URL 加载