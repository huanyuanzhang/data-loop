# 数据闭环 - 前端

基于 Vue 3 + TypeScript + Element Plus + Vite 的中后台管理系统。

## 技术栈

| 框架 | 版本 |
|------|------|
| Vue | 3.5 |
| TypeScript | 6 |
| Vite | 8 |
| Element Plus | 2.13 |
| Pinia | 3 |
| vue-router | 5 |
| UnoCSS | - |
| vue-i18n | 11 |

## 环境要求

- Node.js >= 20.19.0
- pnpm >= 8.6.0

## 快速开始

```bash
# 安装依赖
pnpm install

# 启动开发服务
pnpm dev

# 构建
pnpm build:local
```

## 开发工具

推荐 VS Code，配合以下插件：

| 插件 | 功能 |
|------|------|
| Vue - Official | Vue 与 TypeScript 支持 |
| UnoCSS | 原子化 CSS |
| Iconify IntelliSense | 图标预览和搜索 |
| i18n Ally | 国际化提示 |
| ESLint | 代码检查 |
| Prettier | 代码格式化 |

## 主题与页面规范

主应用使用项目内自包含的 GI 视觉规范，由 Vue + Element Plus 实现。
主题入口为 `src/config/theme.ts` 与 `src/styles/theme.scss`；尺寸配置为 `src/styles/var.css`。
使用说明见 [GI 主题与交互](docs/features/layout-system/gi-theme.md)。
