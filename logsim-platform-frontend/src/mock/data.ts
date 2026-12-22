import type {
  AlgoVersion,
  ClusterRecord,
  DashboardRun,
  EvalReport,
  LogRecord,
  ScenarioRecord,
  ScenarioSet,
  SimInstance,
  SimJob,
} from '../types';

export const dashboardStats = {
  scenarioCount: 1286,
  todayRuns: 47,
  passRate: 92.3,
  onlineClusters: 3,
};

export const simTrend = [
  { date: '06-20', value: 32 },
  { date: '06-21', value: 41 },
  { date: '06-22', value: 38 },
  { date: '06-23', value: 55 },
  { date: '06-24', value: 49 },
  { date: '06-25', value: 62 },
  { date: '06-26', value: 47 },
];

export const recentRuns: DashboardRun[] = [
  { id: '1', jobName: '高速匝道回归-v2.3', status: 'RUNNING', startedAt: '2026-06-26 09:12' },
  { id: '2', jobName: '城区Cut-in评测', status: 'SUCCEEDED', startedAt: '2026-06-26 08:45' },
  { id: '3', jobName: '感知闭环冒烟', status: 'FAILED', startedAt: '2026-06-26 08:20' },
  { id: '4', jobName: 'L4-489复现', status: 'PENDING', startedAt: '2026-06-26 08:00' },
  { id: '5', jobName: '夜间场景集', status: 'CANCELED', startedAt: '2026-06-25 22:30' },
];

export const logRecords: LogRecord[] = [
  {
    id: 'log-001',
    name: 'E2521_2221_20250620_143022',
    size: '4.2 GB',
    duration: '12m 34s',
    sensors: 'LiDAR, Camera×6, IMU',
    collectedAt: '2026-06-20 14:30',
    ingestStatus: 'SYNCED',
  },
  {
    id: 'log-002',
    name: 'E2521_2221_20250621_091015',
    size: '2.8 GB',
    duration: '8m 12s',
    sensors: 'LiDAR, Camera×6',
    collectedAt: '2026-06-21 09:10',
    ingestStatus: 'SYNCING',
  },
  {
    id: 'log-003',
    name: 'E2521_2221_20250622_163045',
    size: '6.1 GB',
    duration: '18m 05s',
    sensors: 'LiDAR, Camera×6, Radar',
    collectedAt: '2026-06-22 16:30',
    ingestStatus: 'FAILED',
  },
];

export const scenarioRecords: ScenarioRecord[] = [
  {
    id: 'sc-001',
    dataId: 'L4-489_匝道汇入',
    name: 'L4-489_匝道汇入',
    source: '日志切片',
    tags: ['匝道', 'Cut-in'],
    difficulty: '中',
    relatedLog: 'E2521_2221_20250620_143022',
    sceneType: '高速',
    carId: 'E2521_2221',
  },
  {
    id: 'sc-002',
    dataId: '静止障碍物_城区',
    name: '静止障碍物_城区',
    source: 'OpenSCENARIO',
    tags: ['静止障碍物', '城区'],
    difficulty: '低',
    relatedLog: '-',
    sceneType: '城区',
    carId: 'E2521_2221',
  },
  {
    id: 'sc-003',
    dataId: '夜间行人横穿',
    name: '夜间行人横穿',
    source: '参数化生成',
    tags: ['夜间', '行人'],
    difficulty: '高',
    relatedLog: 'E2521_2221_20250622_163045',
    sceneType: '城区',
    carId: 'E2521_3301',
  },
  {
    id: 'sc-004',
    dataId: '高速Cut-in_左道',
    name: '高速Cut-in_左道',
    source: '日志切片',
    tags: ['Cut-in', '高速'],
    difficulty: '中',
    relatedLog: 'E2521_2221_20250621_091015',
    sceneType: '高速',
    carId: 'E2521_2221',
  },
  {
    id: 'sc-005',
    dataId: '感知漏检_锥桶',
    name: '感知漏检_锥桶',
    source: '日志切片',
    tags: ['锥桶', '漏检'],
    difficulty: '高',
    relatedLog: 'E2521_2221_20250620_143022',
    sceneType: '城区',
    carId: 'E2521_2221',
  },
];

export const scenarioSets: ScenarioSet[] = [
  {
    id: 'set-001',
    name: '高速场景集-A',
    taskType: 'control',
    sceneCount: 48,
    scenarioIds: ['sc-001', 'sc-004'],
    updatedAt: '2026-06-25 18:00',
    description: '高速匝道、Cut-in 回归',
  },
  {
    id: 'set-002',
    name: '城区Cut-in集',
    taskType: 'control',
    sceneCount: 120,
    scenarioIds: ['sc-002', 'sc-004'],
    updatedAt: '2026-06-24 10:30',
    description: '城区复杂交互场景',
  },
  {
    id: 'set-003',
    name: '感知冒烟集',
    taskType: 'perception',
    sceneCount: 20,
    scenarioIds: ['sc-003', 'sc-005'],
    updatedAt: '2026-06-26 08:00',
    description: '感知发版冒烟',
  },
  {
    id: 'set-004',
    name: '规控测试1',
    taskType: 'control',
    sceneCount: 15,
    scenarioIds: ['sc-001', 'sc-002'],
    updatedAt: '2026-06-20 14:00',
  },
  {
    id: 'set-005',
    name: '预测轨迹集',
    taskType: 'prediction',
    sceneCount: 32,
    scenarioIds: ['sc-001', 'sc-003', 'sc-004'],
    updatedAt: '2026-06-23 16:00',
  },
];

export const simJobs: SimJob[] = [
  {
    id: 'job-001',
    name: '高速匝道回归-v2.3',
    taskType: 'control',
    mode: '开环',
    scenarioSetId: 'set-001',
    scenarioSet: '高速场景集-A',
    algoVersion: 'planning-v2.3.1',
    cluster: 'ray-sim-prod',
    status: 'RUNNING',
    createdAt: '2026-06-26 09:00',
  },
  {
    id: 'job-002',
    name: '城区Cut-in评测',
    taskType: 'control',
    mode: '闭环',
    scenarioSetId: 'set-002',
    scenarioSet: '城区Cut-in集',
    algoVersion: 'planning-v2.2.8',
    cluster: 'ray-sim-dev',
    status: 'SUCCEEDED',
    createdAt: '2026-06-26 08:30',
  },
  {
    id: 'job-003',
    name: '感知闭环冒烟',
    taskType: 'perception',
    mode: '闭环',
    scenarioSetId: 'set-003',
    scenarioSet: '感知冒烟集',
    algoVersion: 'perception-v1.5.0',
    cluster: 'ray-sim-prod',
    status: 'FAILED',
    createdAt: '2026-06-26 08:00',
  },
  {
    id: 'job-004',
    name: '预测ADE回归',
    taskType: 'prediction',
    mode: '开环',
    scenarioSetId: 'set-005',
    scenarioSet: '预测轨迹集',
    algoVersion: 'prediction-v0.8.2',
    cluster: 'ray-sim-dev',
    status: 'PENDING',
    createdAt: '2026-06-25 22:00',
  },
];

export const simInstances: SimInstance[] = [
  {
    id: 'inst-001',
    jobId: 'job-001',
    jobName: '高速匝道回归-v2.3',
    taskType: 'control',
    status: 'RUNNING',
    duration: '12m 30s',
    scenarioCount: 48,
    passed: 32,
    failed: 2,
    startedAt: '2026-06-26 09:12',
  },
  {
    id: 'inst-002',
    jobId: 'job-002',
    jobName: '城区Cut-in评测',
    taskType: 'control',
    status: 'SUCCEEDED',
    duration: '45m 18s',
    scenarioCount: 120,
    passed: 115,
    failed: 5,
    startedAt: '2026-06-26 08:45',
  },
  {
    id: 'inst-003',
    jobId: 'job-003',
    jobName: '感知闭环冒烟',
    taskType: 'perception',
    status: 'FAILED',
    duration: '8m 02s',
    scenarioCount: 20,
    passed: 12,
    failed: 8,
    startedAt: '2026-06-26 08:20',
  },
];

export function getScenarioSetById(id: string) {
  return scenarioSets.find((s) => s.id === id);
}

export function getScenariosBySetId(setId: string) {
  const set = getScenarioSetById(setId);
  if (!set) return [];
  return scenarioRecords.filter((s) => set.scenarioIds.includes(s.id));
}

export const evalReports: EvalReport[] = [
  {
    id: 'eval-001',
    scenarioName: 'L4-489_匝道汇入',
    jobName: '高速匝道回归-v2.3',
    totalScore: 87.5,
    safety: 95,
    compliance: 88,
    comfort: 82,
    progress: 85,
    passed: true,
    baselineDiff: 2.3,
  },
  {
    id: 'eval-002',
    scenarioName: '静止障碍物_城区',
    jobName: '城区Cut-in评测',
    totalScore: 72.1,
    safety: 65,
    compliance: 90,
    comfort: 78,
    progress: 80,
    passed: false,
    baselineDiff: -8.5,
  },
  {
    id: 'eval-003',
    scenarioName: '夜间行人横穿',
    jobName: '感知闭环冒烟',
    totalScore: 91.2,
    safety: 98,
    compliance: 92,
    comfort: 85,
    progress: 90,
    passed: true,
    baselineDiff: 5.1,
  },
];

export const algoVersions: AlgoVersion[] = [
  {
    id: 'algo-001',
    name: 'planning-v2.3.1',
    image: 'registry.example.com/planning:2.3.1',
    branch: 'release/2.3',
    commit: 'a3f2c91',
    useSimTime: true,
    status: 'ACTIVE',
    updatedAt: '2026-06-25 18:00',
  },
  {
    id: 'algo-002',
    name: 'perception-v1.5.0',
    image: 'registry.example.com/perception:1.5.0',
    branch: 'main',
    commit: 'b7e4d02',
    useSimTime: true,
    status: 'ACTIVE',
    updatedAt: '2026-06-24 10:30',
  },
  {
    id: 'algo-003',
    name: 'planning-v2.2.8',
    image: 'registry.example.com/planning:2.2.8',
    branch: 'release/2.2',
    commit: 'c1a9f33',
    useSimTime: true,
    status: 'DEPRECATED',
    updatedAt: '2026-06-20 14:00',
  },
];

export const clusterRecords: ClusterRecord[] = [
  {
    id: 'cls-001',
    name: 'ray-sim-prod',
    cpu: '128 核',
    gpu: '8 × A100',
    slots: 32,
    usedSlots: 24,
    health: 'HEALTHY',
  },
  {
    id: 'cls-002',
    name: 'ray-sim-dev',
    cpu: '64 核',
    gpu: '4 × A100',
    slots: 16,
    usedSlots: 8,
    health: 'HEALTHY',
  },
  {
    id: 'cls-003',
    name: 'ray-sim-staging',
    cpu: '32 核',
    gpu: '2 × A100',
    slots: 8,
    usedSlots: 8,
    health: 'DEGRADED',
  },
];

export const biMetrics = {
  throughput: 156,
  cpuUtilization: 78.5,
  gpuUtilization: 65.2,
  topFailures: [
    { reason: '碰撞检测失败', count: 23 },
    { reason: '超时未响应', count: 18 },
    { reason: '轨迹偏离', count: 12 },
    { reason: '传感器数据缺失', count: 8 },
  ],
  algoTrend: [
    { version: 'v2.3.1', passRate: 92.3 },
    { version: 'v2.3.0', passRate: 89.1 },
    { version: 'v2.2.8', passRate: 85.6 },
    { version: 'v2.2.7', passRate: 84.2 },
  ],
};
