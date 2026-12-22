import { getAccessToken, getTenantId, getVisitTenantId } from '@/utils/auth'
import { refreshAccessToken } from '@/config/axios/service'

/** 微前端子应用配置 */
export interface MicroAppConfig {
  name: string
  /** Tab 栏显示名称 */
  label: string
  /** 主应用路由路径（用于 tab 切换导航） */
  path: string
  /** 子应用在宿主内的基础路径 */
  basePath?: string
  /**
   * 渲染模式：
   * - 'main'：使用主应用侧边栏布局，页面直接渲染
   * - 'standalone'：全屏独立应用，无侧边栏，页面直接渲染
   * - 'micro'：使用 wujie 沙箱加载子应用
   * - 'iframe'：使用真实 iframe 加载子应用，保留独立浏览器上下文
   */
  type: 'main' | 'standalone' | 'micro' | 'iframe'
  /** 子应用地址，type 为 'micro' 或 'iframe' 时需要配置；支持完整域名或同域路径前缀 */
  url?: string
  alive?: boolean
  exec?: boolean
  props?: Record<string, any>
  /** 统一菜单图标（Element Plus icon 名称） */
  icon?: string
  /** 统一菜单排序（越小越靠前） */
  order?: number
  /** 是否支持统一菜单融合 */
  supportsUnifiedMenu?: boolean
  /** 统一菜单模式：'integrated' 融合进宿主菜单 */
  menuMode?: 'integrated' | 'standalone'
  /** 统一菜单中显示的标题 */
  sidebarTitle?: string
}

export const microApps: Record<string, MicroAppConfig> = {
  main: {
    name: 'main',
    label: 'admin平台',
    path: '/',
    type: 'main',
    icon: 'ep:home-filled',
    order: 0,
    supportsUnifiedMenu: true,
    menuMode: 'integrated'
  },
  'data-collection': {
    name: 'data-collection',
    label: '数据采集',
    path: '/data-collection',
    basePath: '/data-collection',
    type: 'micro',
    url: `${import.meta.env.VITE_MICRO_DATA_COLLECTION_URL || 'http://localhost:5174'}`,
    alive: false,
    exec: true,
    icon: 'ep:monitor',
    order: 1,
    supportsUnifiedMenu: true,
    menuMode: 'integrated',
    sidebarTitle: '数据采集'
  },
  'data-management': {
    name: 'data-management',
    label: '数据管理',
    path: '/data-management',
    basePath: '/data-management',
    type: 'micro',
    url: `${import.meta.env.VITE_MICRO_DATA_MANAGEMENT_URL || 'http://localhost:5175'}`,
    alive: false,
    exec: true,
    icon: 'ep:set-up',
    order: 2,
    supportsUnifiedMenu: true,
    menuMode: 'integrated',
    sidebarTitle: '数据管理'
  },
  'data-labeling': {
    name: 'data-labeling',
    label: '数据标注',
    path: '/data-labeling',
    basePath: '/data-labeling',
    type: 'standalone',
    icon: 'ep:edit-pen',
    order: 3,
    supportsUnifiedMenu: true,
    menuMode: 'integrated',
    sidebarTitle: '数据标注'
  },
  'data-visualization': {
    name: 'data-visualization',
    label: '数据可视化',
    path: '/data/visualization',
    basePath: '/data/visualization',
    type: 'iframe',
    url: `${import.meta.env.VITE_MICRO_DATA_VISUALIZATION_URL || 'https://traffic-viewer-test02.deepway-inc.com/'}`,
    icon: 'ep:data-analysis',
    order: 4,
    supportsUnifiedMenu: true,
    menuMode: 'integrated',
    sidebarTitle: '可视化'
  },
  'slice-analysis-dashboard': {
    name: 'slice-analysis-dashboard',
    label: '切片',
    path: '/data-dashboard/slice-analysis-dashboard',
    basePath: '/data-dashboard/slice-analysis-dashboard',
    type: 'iframe',
    url: `${import.meta.env.VITE_MICRO_SLICE_ANALYSIS_DASHBOARD_URL || 'https://bi.aliyuncs.com/token3rd/dashboard/view/pc.htm?pageId=2e50a1e7-0b38-4b82-b08e-8c7dae246284&accessTicket=934cc794-30c8-4377-bf9a-5b1ba490dbc0&dd_orientation=auto'}`,
    icon: 'ep:data-analysis',
    order: 5,
    supportsUnifiedMenu: true,
    menuMode: 'integrated',
    sidebarTitle: '切片'
  },
  pipeline: {
    name: 'pipeline',
    label: 'pipeline',
    path: '/pipeline',
    basePath: '/pipeline',
    type: 'micro',
    url: `${import.meta.env.VITE_MICRO_PIPELINE_URL || '/pipeline/'}`,
    alive: false,
    exec: true,
    icon: 'ep:share',
    order: 6,
    supportsUnifiedMenu: true,
    menuMode: 'integrated',
    sidebarTitle: 'pipeline'
  },
  logsim: {
    name: 'logsim',
    label: '仿真平台',
    path: '/logsim',
    basePath: '/logsim',
    type: 'micro',
    url: `${import.meta.env.VITE_MICRO_LOGSIM_URL || '/logsim/'}`,
    alive: false,
    exec: true,
    icon: 'ep:connection',
    order: 7,
    supportsUnifiedMenu: true,
    menuMode: 'integrated',
    sidebarTitle: '仿真平台'
  },
  'clip-viewer': {
    name: 'clip-viewer',
    label: 'Clip查看器',
    path: '/clip-viewer',
    basePath: '/clip-viewer',
    type: 'micro',
    url: `${import.meta.env.VITE_MICRO_CLIP_VIEWER_URL || 'http://localhost:5182'}`,
    alive: false,
    exec: true,
    icon: 'ep:film',
    order: 8,
    supportsUnifiedMenu: true,
    menuMode: 'integrated',
    sidebarTitle: 'Clip查看器'
  },
  'ml-platform': {
    name: 'ml-platform',
    label: '学习平台',
    path: '/ml-platform',
    basePath: '/ml-platform',
    type: 'micro',
    url: `${import.meta.env.VITE_MICRO_ML_PLATFORM_URL || 'http://localhost:5280'}`,
    alive: false,
    exec: true,
    icon: 'ep:cpu',
    order: 9,
    supportsUnifiedMenu: true,
    menuMode: 'integrated',
    sidebarTitle: '学习平台'
  },
  'problem-analysis': {
    name: 'problem-analysis',
    label: '问题分析',
    path: '/problem-analysis',
    basePath: '/problem-analysis',
    type: 'iframe',
    url: `${import.meta.env.VITE_MICRO_PROBLEM_ANALYSIS_URL || 'https://bi.aliyuncs.com/token3rd/dashboard/view/pc.htm?pageId=ef48e576-3048-4dfa-bb1d-8f1522f03b49&accessTicket=ac23519c-5ad4-4b4c-8486-aa0aea058330&dd_orientation=auto'}`,
    icon: 'ep:data-analysis',
    order: 10,
    supportsUnifiedMenu: true,
    menuMode: 'integrated',
    sidebarTitle: '问题分析'
  }
}

/** 有序子应用列表，用于 Tab 栏渲染 */
export const microAppList: MicroAppConfig[] = Object.values(microApps)

/** 获取传递给子应用的基础 props（token、用户信息等） */
export function getMicroAppProps() {
  return {
    embedded: true,
    token: getAccessToken() || '',
    // Wujie 启动 props 是快照；子应用通过函数读取并刷新当前会话。
    getAccessToken: () => getAccessToken() || '',
    refreshAccessToken,
    tenantId: getTenantId() || '',
    visitTenantId: getVisitTenantId() || '',
    baseUrl: import.meta.env.VITE_BASE_URL || ''
  }
}
