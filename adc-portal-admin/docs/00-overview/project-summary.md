# Project Summary

- Project: `adc-portal-admin` (iov-data-closedloop)
- Tech stack: Vue 3 + Vite 8 + TypeScript + Element Plus
- State management: Pinia (8 modules)
- Routing: Vue Router 5, dynamic route generation based on permissions
- i18n: vue-i18n 11 (zh-CN / en)
- Build: pnpm workspace + Vite
- Micro frontend: WujieVue for sub-app integration (data-collection, data-management)
- Target: OpenADC 自动驾驶数据闭环管理平台前端

## Highlights

- 50+ 可复用组件（Form, Table, Dialog, DiyEditor 等）
- 完整的权限指令体系（hasPermi / hasRole）
- 统一 Axios 请求层（Token 注入、刷新、错误处理）
- 丰富的登录方式：密码、OAuth2、社交、SSO、钉钉统一登录
- 动态路由：根据后端返回的菜单树动态生成路由
- 微前端架构：主应用承载三个子应用

## Bootstrapped by

`ai-backend/scripts/bootstrap.sh` — 基础骨架由 ai-init 仓库生成。