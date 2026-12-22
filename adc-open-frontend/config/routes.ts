export default [
  {
    // 打标台：外网独立入口，凭 token 访问
    path: '/station/:token',
    layout: false,
    component: './station/layout',
    routes: [
      {
        name: '打标台登录',
        path: '/station/:token',
        component: './station/login',
      },
      {
        name: '打标台面板',
        path: '/station/:token/panel',
        component: './station/panel',
      },
    ],
  },
  {
    // 开发者门户：外网域名（测试 adc-open-portal-test.deepway.com，生产 adc-open-portal.deepway.com）
    path: '/',
    layout: false,
    component: './portal/layout',
    routes: [
      {
        name: '接入指南',
        path: '/',
        component: './portal/index',
      },
      {
        name: '签名规范',
        path: '/sign',
        component: './portal/sign',
      },
      {
        name: 'API 目录',
        path: '/apis',
        component: './portal/apis',
      },
      {
        name: '错误码',
        path: '/errors',
        component: './portal/errors',
      },
    ],
  },
  {
    // 管理后台：内网域名（测试 adc-open-portal-test.deepway-inc.com，生产 adc-open-portal.deepway-inc.com）
    path: '/open-platform-admin',
    name: '管理后台',
    icon: 'CloudServerOutlined',
    routes: [
      {
        path: '/open-platform-admin',
        redirect: '/open-platform-admin/apps',
      },
      {
        path: '/open-platform-admin/apps',
        name: '应用管理',
        icon: 'MobileOutlined',
        component: './admin/apps',
      },
      {
        path: '/open-platform-admin/apis',
        name: 'API 管理',
        icon: 'ApiOutlined',
        component: './admin/apis',
      },
      {
        path: '/open-platform-admin/groups',
        name: '服务组管理',
        icon: 'FolderOpenOutlined',
        component: './admin/groups',
      },
      {
        path: '/open-platform-admin/authorization',
        name: '授权管理',
        icon: 'LockOutlined',
        component: './admin/authorization',
      },
    ],
  },
  {
    component: './exception/404',
    layout: false,
    path: './*',
  },
];
