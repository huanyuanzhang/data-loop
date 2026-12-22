# 全局配置 — 设计原理

## 解决的问题

不同用户对后台管理系统的界面偏好不同：亮色/暗色主题、组件大小、是否显示标签页等。提供一个统一的配置入口，让用户可自定义界面体验。

## 配置项

| 配置 | 类型 | 说明 | 默认值 |
|---|---|---|---|
| theme | 'light' / 'dark' | 亮色/暗色主题 | 'light' |
| size | 'large' / 'default' / 'small' | 组件尺寸 | 'default' |
| showTagsView | boolean | 是否显示标签页导航 | true |
| showFooter | boolean | 是否显示页脚 | true |
| showWatermark | boolean | 是否显示水印 | false |

## 持久化

通过 `pinia-plugin-persistedstate`，配置项在 `appStore` 中自动持久化到 localStorage。
用户偏好跨会话保持。