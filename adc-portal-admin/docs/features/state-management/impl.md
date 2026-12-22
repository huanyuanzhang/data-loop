# 状态管理 — 实现细节

## Store 初始化流程

用户登录后的状态初始化：
```
login → userStore.setToken()
      → 跳转首页 → permission.ts 守卫触发
      → userStore.getUserInfo() 填充用户信息
      → permissionStore.generateRoutes() 生成路由
      → dictStore 按需加载字典
```

## key 实现细节

### appStore
- `sidebar.opened` — 控制侧边栏展开/收起
- `device` — 监听窗口 resize 自动切换 desktop/mobile
- `size` — 全局组件尺寸（Element Plus size 属性）

### userStore
- `token` — 从 cookie 读取（utils/auth.ts）
- `userId / name / avatar / roles / permissions` — 用户信息
- `getUserInfo()` — 调用 `/system/user/profile` 接口

### permissionStore
- `routes` — 动态路由数组
- `generateRoutes()` — 核心方法，调用菜单 API 后生成路由