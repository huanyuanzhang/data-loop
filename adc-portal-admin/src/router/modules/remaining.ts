import { Layout, MicroLayout } from '@/utils/routerHelper'

const { t } = useI18n()
/**
 * redirect: noredirect        当设置 noredirect 的时候该路由在面包屑导航中不可被点击
 * name:'router-name'          设定路由的名字，一定要填写不然使用<keep-alive>时会出现各种问题
 * meta : {
 hidden: true              当设置 true 的时候该路由不会再侧边栏出现 如404，login等页面(默认 false)

 alwaysShow: true          当你一个路由下面的 children 声明的路由大于1个时，自动会变成嵌套的模式，
 只有一个时，会将那个子路由当做根路由显示在侧边栏，
 若你想不管路由下面的 children 声明的个数都显示你的根路由，
 你可以设置 alwaysShow: true，这样它就会忽略之前定义的规则，
 一直显示根路由(默认 false)

 title: 'title'            设置该路由在侧边栏和面包屑中展示的名字

 icon: 'svg-name'          设置该路由的图标

 noCache: true             如果设置为true，则不会被 <keep-alive> 缓存(默认 false)

 breadcrumb: false         如果设置为false，则不会在breadcrumb面包屑中显示(默认 true)

 affix: true               如果设置为true，则会一直固定在tag项中(默认 false)

 noTagsView: true          如果设置为true，则不会出现在tag中(默认 false)

 activeMenu: '/dashboard'  显示高亮的路由路径

 followAuth: '/dashboard'  跟随哪个路由进行权限过滤

 canTo: true               设置为true即使hidden为true，也依然可以进行路由跳转(默认 false)
 }
 **/
const remainingRouter: AppRouteRecordRaw[] = [
  {
    path: '/redirect',
    component: Layout,
    name: 'RedirectRoot',
    children: [
      {
        path: '/redirect/:path(.*)',
        name: 'Redirect',
        component: () => import('@/views/Redirect/Redirect.vue'),
        meta: {}
      }
    ],
    meta: {
      hidden: true,
      noTagsView: true
    }
  },
  {
    path: '/',
    component: MicroLayout,
    redirect: '/data/slice',
    name: 'Home',
    meta: {
      hidden: true,
      noTagsView: true
    }
  },
  {
    path: '/user',
    component: MicroLayout,
    name: 'UserInfo',
    meta: {
      hidden: true
    },
    children: [
      {
        path: 'profile',
        component: () => import('@/views/Profile/Index.vue'),
        name: 'Profile',
        meta: {
          canTo: true,
          hidden: true,
          noTagsView: false,
          icon: 'ep:user',
          title: t('common.profile')
        }
      },
      {
        path: 'notify-message',
        component: () => import('@/views/system/notify/my/index.vue'),
        name: 'MyNotifyMessage',
        meta: {
          canTo: true,
          hidden: true,
          noTagsView: false,
          icon: 'ep:message',
          title: '我的站内信'
        }
      }
    ]
  },
  {
    path: '/dict',
    component: MicroLayout,
    name: 'dict',
    meta: {
      hidden: true
    },
    children: [
      {
        path: 'type/data/:dictType',
        component: () => import('@/views/system/dict/data/index.vue'),
        name: 'SystemDictData',
        meta: {
          title: '字典数据',
          noCache: true,
          hidden: true,
          canTo: true,
          icon: '',
          activeMenu: '/system/dict'
        }
      }
    ]
  },
  {
    path: '/codegen',
    component: MicroLayout,
    name: 'CodegenEdit',
    meta: {
      hidden: true
    },
    children: [
      {
        path: 'edit',
        component: () => import('@/views/infra/codegen/EditTable.vue'),
        name: 'InfraCodegenEditTable',
        meta: {
          noCache: true,
          hidden: true,
          canTo: true,
          icon: 'ep:edit',
          title: '修改生成配置',
          activeMenu: 'infra/codegen/index'
        }
      }
    ]
  },
  {
    path: '/job',
    component: MicroLayout,
    name: 'JobL',
    meta: {
      hidden: true
    },
    children: [
      {
        path: 'job-log',
        component: () => import('@/views/infra/job/logger/index.vue'),
        name: 'InfraJobLog',
        meta: {
          noCache: true,
          hidden: true,
          canTo: true,
          icon: 'ep:edit',
          title: '调度日志',
          activeMenu: 'infra/job/index'
        }
      }
    ]
  },
  {
    path: '/login',
    component: () => import('@/views/Login/Login.vue'),
    name: 'Login',
    meta: {
      hidden: true,
      title: t('router.login'),
      noTagsView: true
    }
  },
  {
    path: '/sso',
    component: () => import('@/views/Login/Login.vue'),
    name: 'SSOLogin',
    meta: {
      hidden: true,
      title: t('router.login'),
      noTagsView: true
    }
  },
  {
    path: '/social-login',
    component: () => import('@/views/Login/SocialLogin.vue'),
    name: 'SocialLogin',
    meta: {
      hidden: true,
      title: t('router.socialLogin'),
      noTagsView: true
    }
  },
  {
    path: '/open-login-callback',
    component: () => import('@/views/Login/OpenLoginCallback.vue'),
    name: 'OpenLoginCallback',
    meta: {
      hidden: true,
      title: t('router.socialLogin'),
      noTagsView: true
    }
  },
  {
    path: '/403',
    component: () => import('@/views/Error/403.vue'),
    name: 'NoAccess',
    meta: {
      hidden: true,
      title: '403',
      noTagsView: true
    }
  },
  {
    path: '/404',
    component: () => import('@/views/Error/404.vue'),
    name: 'NoFound',
    meta: {
      hidden: true,
      title: '404',
      noTagsView: true
    }
  },
  {
    path: '/500',
    component: () => import('@/views/Error/500.vue'),
    name: 'Error',
    meta: {
      hidden: true,
      title: '500',
      noTagsView: true
    }
  },
  {
    path: '/:pathMatch(.*)*',
    component: () => import('@/views/Error/404.vue'),
    name: '',
    meta: {
      title: '404',
      hidden: true,
      breadcrumb: false
    }
  },
  {
    path: '/tag/collection/plan/detail',
    component: MicroLayout,
    name: 'CollectTagPlanDetailRoute',
    meta: {
      hidden: true
    },
    children: [
      {
        path: '',
        component: () => import('@/views/label/collect_tag/plan/detail.vue'),
        name: 'CollectTagPlanDetail',
        meta: {
          hidden: true,
          canTo: true,
          title: '打标计划详情',
          activeMenu: '/collection/tag/collection/plan'
        }
      }
    ]
  },
  {
    path: '/data-labeling/taskManage',
    component: MicroLayout,
    name: 'DataLabelingTaskManage',
    meta: {
      hidden: true
    },
    children: [
      {
        path: '',
        component: () => import('@/views/data-label/task/index.vue'),
        // name 不能用组件名 DataLabelTaskList：动态菜单注册同名路由时会先移除本路由
        // （Vue Router addRoute 同名替换），导致 /data-labeling/taskManage 空白
        name: 'DataLabelTaskListEntry',
        meta: {
          hidden: true,
          canTo: true,
          title: '任务列表'
        }
      },
      {
        path: 'batch',
        component: () => import('@/views/data-label/batch/index.vue'),
        name: 'DataLabelBatchList',
        meta: {
          hidden: true,
          canTo: true,
          title: '批次列表',
          activeMenu: '/data-labeling/taskManage'
        }
      },
      {
        path: 'clip',
        component: () => import('@/views/data-label/clip/index.vue'),
        name: 'DataLabelClipList',
        meta: {
          hidden: true,
          canTo: true,
          title: 'Clip 列表',
          activeMenu: '/data-labeling/taskManage'
        }
      }
    ]
  },
  {
    path: '/data-collection/:subPath(.*)*',
    component: MicroLayout,
    name: 'DataCollectionCatchAllRoot',
    meta: { title: '数据采集', icon: 'ep:monitor', hidden: true },
    children: [
      {
        path: '',
        component: () => import('@/views/micro/MicroAppHost.vue'),
        name: 'DataCollectionCatchAll',
        meta: { hidden: true, noCache: true, query: { appKey: 'data-collection' } }
      }
    ]
  },
  {
    path: '/data-management/:subPath(.*)*',
    component: MicroLayout,
    name: 'DataManagementCatchAllRoot',
    meta: { title: '数据管理', icon: 'ep:set-up', hidden: true },
    children: [
      {
        path: '',
        component: () => import('@/views/micro/MicroAppHost.vue'),
        name: 'DataManagementCatchAll',
        meta: { hidden: true, noCache: true, query: { appKey: 'data-management' } }
      }
    ]
  },
  {
    path: '/data/visualization/:subPath(.*)*',
    component: MicroLayout,
    name: 'DataVisualizationCatchAllRoot',
    meta: { title: '可视化', icon: 'ep:data-analysis', hidden: true },
    children: [
      {
        path: '',
        component: () => import('@/views/micro/MicroAppHost.vue'),
        name: 'DataVisualizationCatchAll',
        meta: { hidden: true, noCache: true, query: { appKey: 'data-visualization' } }
      }
    ]
  },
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
  },
  {
    path: '/logsim/:subPath(.*)*',
    component: MicroLayout,
    name: 'LogsimCatchAllRoot',
    meta: { title: '仿真平台', icon: 'ep:connection', hidden: true },
    children: [
      {
        path: '',
        component: () => import('@/views/micro/MicroAppHost.vue'),
        name: 'LogsimCatchAll',
        meta: { hidden: true, noCache: true, query: { appKey: 'logsim' } }
      }
    ]
  },
  {
    path: '/clip-viewer/:subPath(.*)*',
    component: MicroLayout,
    name: 'ClipViewerCatchAllRoot',
    meta: { title: 'Clip查看器', icon: 'ep:film', hidden: true },
    children: [
      {
        path: '',
        component: () => import('@/views/micro/MicroAppHost.vue'),
        name: 'ClipViewerCatchAll',
        meta: { hidden: true, noCache: true, query: { appKey: 'clip-viewer' } }
      }
    ]
  },
  {
    path: '/ml-platform/:subPath(.*)*',
    component: MicroLayout,
    name: 'MlPlatformCatchAllRoot',
    meta: { title: '学习平台', icon: 'ep:cpu', hidden: true },
    children: [
      {
        path: '',
        component: () => import('@/views/micro/MicroAppHost.vue'),
        name: 'MlPlatformCatchAll',
        meta: { hidden: true, noCache: true, query: { appKey: 'ml-platform' } }
      }
    ]
  },
  {
    path: '/data-dashboard/slice-analysis-dashboard/:subPath(.*)*',
    component: MicroLayout,
    name: 'SliceAnalysisDashboardCatchAllRoot',
    meta: { title: '切片', icon: 'ep:data-analysis', hidden: true },
    children: [
      {
        path: '',
        component: () => import('@/views/micro/MicroAppHost.vue'),
        name: 'SliceAnalysisDashboardCatchAll',
        meta: { hidden: true, noCache: true, query: { appKey: 'slice-analysis-dashboard' } }
      }
    ]
  },
  {
    path: '/problem-analysis/:subPath(.*)*',
    component: MicroLayout,
    name: 'ProblemAnalysisCatchAllRoot',
    meta: { title: '问题分析', icon: 'ep:data-analysis', hidden: true },
    children: [
      {
        path: '',
        component: () => import('@/views/micro/MicroAppHost.vue'),
        name: 'ProblemAnalysisCatchAll',
        meta: { hidden: true, noCache: true, query: { appKey: 'problem-analysis' } }
      }
    ]
  },
  {
    path: '/open/open-platform-admin',
    redirect: '/system/open-platform-admin/apps',
    name: 'OpenPlatformAdminLegacy',
    meta: { hidden: true, noTagsView: true }
  },
  {
    path: '/open/open-platform-admin/apps',
    redirect: '/system/open-platform-admin/apps',
    name: 'OpenPlatformAdminAppsLegacy',
    meta: { hidden: true, noTagsView: true }
  },
  {
    path: '/open/open-platform-admin/apis',
    redirect: '/system/open-platform-admin/apis',
    name: 'OpenPlatformAdminApisLegacy',
    meta: { hidden: true, noTagsView: true }
  },
  {
    path: '/open/open-platform-admin/groups',
    redirect: '/system/open-platform-admin/groups',
    name: 'OpenPlatformAdminGroupsLegacy',
    meta: { hidden: true, noTagsView: true }
  },
  {
    path: '/open/open-platform-admin/authorization',
    redirect: '/system/open-platform-admin/authorization',
    name: 'OpenPlatformAdminAuthorizationLegacy',
    meta: { hidden: true, noTagsView: true }
  }
  // {
  //   path: '/label/workbench',
  //   component: Layout,
  //   name: 'LabelWorkbenchDev',
  //   meta: { hidden: false, canTo: true, title: '标签工作台' },
  //   children: [
  //     {
  //       path: '',
  //       component: () => import('@/views/label/workbench/index.vue'),
  //       name: 'LabelWorkbenchDevIndex',
  //       meta: { title: '工作台' }
  //     }
  //   ]
  // },
  // {
  //   path: '/label/catalog',
  //   component: Layout,
  //   name: 'LabelCatalogDev',
  //   meta: { hidden: false, canTo: true, title: '目录管理' },
  //   children: [
  //     {
  //       path: '',
  //       component: () => import('@/views/label/catalog/index.vue'),
  //       name: 'LabelCatalogDevIndex',
  //       meta: { title: '目录管理' }
  //     }
  //   ]
  // },
  // {
  //   path: '/label/version',
  //   component: Layout,
  //   name: 'LabelVersionDev',
  //   meta: { hidden: false, canTo: true, title: '版本管理' },
  //   children: [
  //     {
  //       path: '',
  //       component: () => import('@/views/label/version/index.vue'),
  //       name: 'LabelVersionDevIndex',
  //       meta: { title: '版本管理' }
  //     }
  //   ]
  // },
  // {
  //   path: '/label/labeling-result',
  //   component: Layout,
  //   name: 'LabelLabelingResultDev',
  //   meta: { hidden: false, canTo: true, title: '打标结果' },
  //   children: [
  //     {
  //       path: '',
  //       component: () => import('@/views/label/labeling-result/index.vue'),
  //       name: 'LabelLabelingResultDevIndex',
  //       meta: { title: '打标结果' }
  //     }
  //   ]
  // }
]

export default remainingRouter
