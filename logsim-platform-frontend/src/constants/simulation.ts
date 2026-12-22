import type { BreadcrumbItem } from '../components/PageBreadcrumb';
import type { SimTaskType } from '../types';

export type WorkspaceTab = 'jobs' | 'sets';

export interface SimProject {
  id: string;
  name: string;
  description?: string;
  createdAt?: string;
  updatedAt?: string;
  /** 创建者；空表示系统预置。TODO: 接入用户体系后与登录用户对齐 */
  createdBy?: string | null;
}

export const TASK_TYPE_META: Record<
  SimTaskType,
  { label: string; sidebarLabel: string; color: string; workspace: string }
> = {
  perception: {
    label: '感知仿真',
    sidebarLabel: '感知仿真',
    color: 'blue',
    workspace: '感知任务',
  },
  control: {
    label: '功能级仿真',
    sidebarLabel: '功能级仿真',
    color: 'green',
    workspace: '规控任务',
  },
  prediction: {
    label: '预测仿真',
    sidebarLabel: '预测仿真',
    color: 'purple',
    workspace: '预测任务',
  },
  e2e: {
    label: '端到端',
    sidebarLabel: '端到端',
    color: 'orange',
    workspace: '端到端任务',
  },
  onnx: {
    label: 'ONNX 回灌',
    sidebarLabel: 'ONNX 回灌',
    color: 'cyan',
    workspace: 'ONNX 回灌',
  },
};

export const SIM_SIDEBAR_TYPES: SimTaskType[] = ['perception', 'control', 'prediction'];

export const DEFAULT_PROJECT_ID = 'default';
export const UNASSIGNED_PROJECT_ID = DEFAULT_PROJECT_ID;

export const SIM_MENU_PATH = '/sim';
export const SIM_MENU_KEY = SIM_MENU_PATH;
export const SIM_ALL_TAB_KEY = 'all';
export const ONNX_REPLAY_MENU_KEY = 'onnx-replay';
export const ONNX_REPLAY_PATH = '/sim/onnx-replay';
export const ONNX_REPLAY_TASKS_MENU_KEY = 'onnx-replay-tasks';
export const HBM_REPLAY_PATH = '/sim/hbm-replay';
export const ONNX_TASK_TYPE: SimTaskType = 'onnx';

export function buildHbmTasksPath() {
  return `${HBM_REPLAY_PATH}/tasks`;
}

export function buildHbmTaskDetailPath(taskId: string) {
  return `${HBM_REPLAY_PATH}/tasks/${taskId}`;
}

export function buildOnnxSetsPath() {
  return `${ONNX_REPLAY_PATH}/sets`;
}

export function buildOnnxSetDetailPath(setId: string) {
  return `${ONNX_REPLAY_PATH}/sets/${setId}`;
}
export const TASK_TYPE_OPTIONS = (Object.keys(TASK_TYPE_META) as SimTaskType[]).map((key) => ({
  value: key,
  label: TASK_TYPE_META[key].label,
}));

/** 平台配置（算法接入等）可选算法类型；暂不含 ONNX（ONNX 走独立回灌入口） */
export const PLATFORM_ALGO_TYPES: SimTaskType[] = ['perception', 'control', 'prediction', 'e2e'];

export const PLATFORM_ALGO_TYPE_OPTIONS = PLATFORM_ALGO_TYPES.map((key) => ({
  value: key,
  label: TASK_TYPE_META[key].label,
}));

export const DEFAULT_TASK_TYPE: SimTaskType = 'control';

export function isSimTaskType(value: string | null | undefined): value is SimTaskType {
  return Boolean(value && value in TASK_TYPE_META);
}

export function parseRouteTaskType(
  param: string | undefined,
  fallback: SimTaskType = DEFAULT_TASK_TYPE,
): SimTaskType {
  return isSimTaskType(param) ? param : fallback;
}

export function parseTaskType(search: string, fallback: SimTaskType = DEFAULT_TASK_TYPE): SimTaskType {
  const value = new URLSearchParams(search).get('taskType') as SimTaskType | null;
  return isSimTaskType(value) ? value : fallback;
}

export function parseProjectId(param: string | undefined, fallback = DEFAULT_PROJECT_ID): string {
  if (!param || param === 'unassigned') {
    return fallback;
  }
  return param;
}

export function isDefaultProject(projectId?: string | null) {
  return projectId === DEFAULT_PROJECT_ID || projectId === 'unassigned';
}

export function getProject(_taskType: SimTaskType, projectId: string): SimProject | undefined {
  if (isDefaultProject(projectId)) {
    return {
      id: DEFAULT_PROJECT_ID,
      name: '默认项目',
      description: '未指定专项时的默认项目',
    };
  }
  return undefined;
}

export function getProjectName(taskType: SimTaskType, projectId: string, fallbackName?: string): string {
  if (fallbackName) return fallbackName;
  return getProject(taskType, projectId)?.name ?? projectId;
}

export function parseWorkspaceTab(value: string | null): WorkspaceTab {
  return value === 'sets' ? 'sets' : 'jobs';
}

export function buildSimProjectsPath(taskType: SimTaskType = DEFAULT_TASK_TYPE) {
  return `${SIM_MENU_PATH}?taskType=${taskType}`;
}

export function buildSimProjectWorkspacePath(
  taskType: SimTaskType,
  projectId: string,
  tab: WorkspaceTab = 'jobs',
) {
  const base = `/sim/${taskType}/projects/${projectId}`;
  return tab === 'sets' ? `${base}?tab=sets` : base;
}

export function buildSimJobDetailPath(
  taskType: SimTaskType,
  projectId: string,
  jobId: string,
) {
  return `/sim/${taskType}/projects/${projectId}/jobs/${jobId}`;
}

/** @deprecated 使用 buildSimProjectWorkspacePath */
export function buildSimWorkspacePath(
  taskType: SimTaskType = DEFAULT_TASK_TYPE,
  tab: WorkspaceTab = 'jobs',
  projectId = DEFAULT_PROJECT_ID,
) {
  return buildSimProjectWorkspacePath(taskType, projectId, tab);
}

export function buildSimSetDetailPath(
  taskType: SimTaskType,
  projectId: string,
  setId: string,
) {
  return `/sim/${taskType}/projects/${projectId}/sets/${setId}`;
}

export function buildSimJobsPath(
  taskType: SimTaskType = DEFAULT_TASK_TYPE,
  projectId = DEFAULT_PROJECT_ID,
) {
  return buildSimProjectWorkspacePath(taskType, projectId, 'jobs');
}

export function buildScenarioSetsPath(
  taskType: SimTaskType = DEFAULT_TASK_TYPE,
  projectId = DEFAULT_PROJECT_ID,
) {
  return buildSimProjectWorkspacePath(taskType, projectId, 'sets');
}

export function withQueryParams(path: string, params: Record<string, string | undefined | null>) {
  const [pathname, search = ''] = path.split('?');
  const qs = new URLSearchParams(search);
  Object.entries(params).forEach(([key, value]) => {
    if (value != null && value !== '') {
      qs.set(key, value);
    }
  });
  const query = qs.toString();
  return query ? `${pathname}?${query}` : pathname;
}

export function getTaskTypeLabel(taskType: SimTaskType) {
  return TASK_TYPE_META[taskType].label;
}

export function getSidebarLabel(taskType: SimTaskType) {
  return TASK_TYPE_META[taskType].sidebarLabel;
}

export function getTaskTypeColor(taskType: SimTaskType) {
  return TASK_TYPE_META[taskType].color;
}

export function getTaskTypeWorkspace(taskType: SimTaskType) {
  return TASK_TYPE_META[taskType].workspace;
}

export function getVisualizationUrl(params: {
  jobId?: string;
  instanceId?: string;
  taskType?: SimTaskType;
  projectId?: string;
}) {
  const search = new URLSearchParams();
  if (params.jobId) search.set('jobId', params.jobId);
  if (params.instanceId) search.set('instanceId', params.instanceId);
  if (params.taskType) search.set('taskType', params.taskType);
  if (params.projectId) search.set('projectId', params.projectId);
  return `/sim/replay?${search.toString()}`;
}

/** @deprecated Prefer openSimCaseViewer(casePk) — traffic-viewer needs a signed MCAP URL. */
export function getFoxgloveUrl(_params: { jobId?: string; instanceId?: string }) {
  return 'https://traffic-viewer.deepway-inc.com/';
}

function isSimRoute(pathname: string) {
  return (
    pathname === SIM_MENU_PATH ||
    (pathname.startsWith('/sim/')
      && !pathname.startsWith(ONNX_REPLAY_PATH)
      && !pathname.startsWith(HBM_REPLAY_PATH))
  );
}

export function resolveSimMenuTaskType(pathname: string, search = ''): SimTaskType | null {
  if (!isSimRoute(pathname)) {
    return null;
  }
  const workspaceMatch = pathname.match(/^\/sim\/([^/]+)/);
  if (workspaceMatch && isSimTaskType(workspaceMatch[1])) {
    return workspaceMatch[1];
  }
  const value = new URLSearchParams(search).get('taskType');
  return isSimTaskType(value) ? value : null;
}

export function getMenuOpenKeys(pathname: string): string[] {
  if (
    pathname === ONNX_REPLAY_PATH
    || pathname.startsWith(`${ONNX_REPLAY_PATH}/`)
    || pathname === HBM_REPLAY_PATH
    || pathname.startsWith(`${HBM_REPLAY_PATH}/`)
  ) {
    return pathname.startsWith(`${ONNX_REPLAY_PATH}/tasks`)
      ? [ONNX_REPLAY_MENU_KEY, ONNX_REPLAY_TASKS_MENU_KEY]
      : [ONNX_REPLAY_MENU_KEY];
  }
  if (isSimRoute(pathname)) {
    return [SIM_MENU_KEY];
  }
  if (pathname.startsWith('/data') || pathname.startsWith('/scenario/library')) {
    return ['data'];
  }
  if (pathname.startsWith('/eval')) {
    return ['result'];
  }
  if (pathname.startsWith('/algo') || pathname.startsWith('/runtime') || pathname.startsWith('/reports') || pathname.startsWith('/platform')) {
    const keys = ['platform'];
    if (pathname.startsWith('/runtime/boards') || pathname.startsWith('/runtime/scheduler') || pathname.startsWith('/runtime/clusters')) {
      keys.push('runtime-boards');
    }
    return keys;
  }
  return [];
}

export function getMenuSelectedKey(pathname: string, search = ''): string {
  if (pathname.startsWith(`${ONNX_REPLAY_PATH}/sets`)) {
    return `${ONNX_REPLAY_PATH}/sets`;
  }
  if (pathname.startsWith(`${ONNX_REPLAY_PATH}/tasks`)) {
    return new URLSearchParams(search).get('category') === 'evaluation'
      ? `${ONNX_REPLAY_PATH}/tasks?category=evaluation`
      : `${ONNX_REPLAY_PATH}/tasks?category=single`;
  }
  if (pathname.startsWith(`${HBM_REPLAY_PATH}/tasks`)) {
    return `${HBM_REPLAY_PATH}/tasks`;
  }
  if (pathname === HBM_REPLAY_PATH || pathname.startsWith(`${HBM_REPLAY_PATH}/`)) {
    return `${HBM_REPLAY_PATH}/tasks`;
  }
  if (pathname.startsWith(`${ONNX_REPLAY_PATH}/models`)
      || pathname.startsWith(`${ONNX_REPLAY_PATH}/hbm-models`)) {
    return `${ONNX_REPLAY_PATH}/models`;
  }
  if (pathname === ONNX_REPLAY_PATH) {
    return ONNX_REPLAY_PATH;
  }
  const simType = resolveSimMenuTaskType(pathname, search);
  if (simType && SIM_SIDEBAR_TYPES.includes(simType)) {
    return buildSimProjectsPath(simType);
  }
  if (isSimRoute(pathname)) {
    return SIM_MENU_PATH;
  }
  if (pathname.startsWith('/runtime/scheduler')) {
    return '/runtime/scheduler';
  }
  if (pathname.startsWith('/runtime/boards')) {
    return '/runtime/boards';
  }
  if (pathname.startsWith('/runtime/clusters')) {
    return '/runtime/boards';
  }
  return pathname;
}

export function getSimBreadcrumbItems(
  taskType: SimTaskType,
  projectId: string,
  leaf: string,
  options?: { linkLeaf?: boolean; projectName?: string },
): BreadcrumbItem[] {
  const workspaceTab: WorkspaceTab = leaf === '任务' ? 'jobs' : 'sets';
  const items: BreadcrumbItem[] = [
    { title: '仿真任务', path: SIM_MENU_PATH },
    { title: getSidebarLabel(taskType), path: buildSimProjectsPath(taskType) },
    {
      title: getProjectName(taskType, projectId, options?.projectName),
      path: buildSimProjectsPath(taskType),
    },
  ];
  const leafItem: BreadcrumbItem = { title: leaf };
  if (options?.linkLeaf) {
    leafItem.path = buildSimProjectWorkspacePath(taskType, projectId, workspaceTab);
  }
  items.push(leafItem);
  return items;
}

export function legacySimRedirect(pathname: string, search: string): string | null {
  const params = new URLSearchParams(search);
  const taskType = parseTaskType(search);
  const projectId = parseProjectId(params.get('projectId') ?? undefined);

  if (pathname === '/sim/jobs' || pathname.startsWith('/sim/jobs/')) {
    params.delete('taskType');
    params.delete('projectId');
    const qs = params.toString();
    const base = buildSimProjectWorkspacePath(taskType, projectId, 'jobs');
    return qs ? `${base}${base.includes('?') ? '&' : '?'}${qs}` : base;
  }
  if (pathname === '/scenario/sets') {
    return buildSimProjectWorkspacePath(taskType, projectId, 'sets');
  }
  const setMatch = pathname.match(/^\/scenario\/sets\/([^/]+)$/);
  if (setMatch) {
    return buildSimSetDetailPath(taskType, projectId, setMatch[1]);
  }
  const oldSet = pathname.match(/^\/sim\/([^/]+)\/sets\/([^/]+)$/);
  if (oldSet && isSimTaskType(oldSet[1])) {
    return buildSimSetDetailPath(oldSet[1], projectId, oldSet[2]);
  }
  const oldWorkspace = pathname.match(/^\/sim\/([^/]+)$/);
  if (oldWorkspace && isSimTaskType(oldWorkspace[1])) {
    params.delete('taskType');
    params.delete('projectId');
    const tab = parseWorkspaceTab(params.get('tab'));
    const qs = params.toString();
    const base = buildSimProjectWorkspacePath(oldWorkspace[1], projectId, tab);
    return qs ? `${base}${base.includes('?') ? '&' : '?'}${qs}` : base;
  }
  return null;
}
