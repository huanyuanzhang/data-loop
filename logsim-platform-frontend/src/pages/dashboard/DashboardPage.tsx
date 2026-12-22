import { Line, Pie } from '@ant-design/charts';
import {
  AppstoreOutlined,
  ArrowRightOutlined,
  ClusterOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import { Button, Card, DatePicker, Empty, Progress, Space, Spin, Typography } from 'antd';
import type { Dayjs } from 'dayjs';
import dayjs from 'dayjs';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  fetchDashboardSummary,
  fetchDashboardTrends,
  fetchRecentRuns,
  type DashboardSummary,
  type DashboardTrendPoint,
} from '../../api/dashboard';
import { fetchBoards } from '../../api/runtime';
import OnnxStatusBadge from '../../components/OnnxStatusBadge';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import { renderSimStatus } from '../../components/StatusTag';
import { formatDatetime } from '../../components/TableEllipsisCell';
import {
  SIM_SIDEBAR_TYPES,
  TASK_TYPE_META,
  DEFAULT_PROJECT_ID,
  buildSimProjectsPath,
  buildSimJobDetailPath,
} from '../../constants/simulation';
import type { Board, DashboardRun, SimStatus, SimTaskType } from '../../types';

const { Text } = Typography;

const FLOW_STEPS = [
  ['准备场景', '场景库挑选 bag，组成场景集'],
  ['创建任务', '选择场景集、算法包与评测项'],
  ['板上仿真', '调度域控板卡执行并回传结果'],
  ['评测与产物', '查看评测报告，下载 bag / 日志'],
] as const;

const TREND_TYPE_COLORS: Record<string, string> = {
  感知仿真: '#165dff',
  功能级仿真: '#00b42a',
  预测仿真: '#722ed1',
};

function defaultTrendRange(latestCreatedAt?: string): [Dayjs, Dayjs] {
  const today = dayjs();
  const latest = latestCreatedAt ? dayjs(latestCreatedAt) : null;
  if (latest?.isValid() && latest.isBefore(today.subtract(6, 'day'), 'day')) {
    return [latest.subtract(6, 'day').startOf('day'), latest.endOf('day')];
  }
  return [today.subtract(6, 'day').startOf('day'), today.endOf('day')];
}

const STATUS_CHART_COLORS: Record<string, string> = {
  待执行: '#86909c',
  运行中: '#165dff',
  评测中: '#ff7d00',
  成功: '#00b42a',
  失败: '#f53f3f',
};

function simStatusTone(status: SimStatus): 'queued' | 'running' | 'success' | 'danger' | 'warning' {
  if (status === 'RUNNING') return 'running';
  if (status === 'EVALUATING') return 'warning';
  if (status === 'SUCCEEDED') return 'success';
  if (status === 'FAILED' || status === 'POST_FAILED' || status === 'CANCELED') return 'danger';
  return 'queued';
}

function formatMetric(value: number, digits = 2) {
  return value.toLocaleString('zh-CN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function trendValue(point: DashboardTrendPoint, taskType: SimTaskType): number {
  if (taskType === 'perception' || taskType === 'control' || taskType === 'prediction') {
    return point[taskType] ?? 0;
  }
  return 0;
}

function simStatusText(status: SimStatus) {
  if (status === 'PENDING') return '待执行';
  if (status === 'RUNNING') return '运行中';
  if (status === 'EVALUATING') return '评测中';
  if (status === 'SUCCEEDED') return '成功';
  if (status === 'FAILED') return '失败';
  if (status === 'CANCELED') return '已取消';
  return status;
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const [summary, setSummary] = useState<DashboardSummary>();
  const [trends, setTrends] = useState<DashboardTrendPoint[]>([]);
  const [trendRange, setTrendRange] = useState<[Dayjs, Dayjs]>(() => defaultTrendRange());
  const [trendLoading, setTrendLoading] = useState(false);
  const [recentRuns, setRecentRuns] = useState<DashboardRun[]>([]);
  const [boards, setBoards] = useState<Board[]>([]);
  const [loading, setLoading] = useState(true);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [, setError] = useState<string | null>(null);

  const loadTrends = useCallback(async (range: [Dayjs, Dayjs]) => {
    setTrendLoading(true);
    try {
      const nextTrends = await fetchDashboardTrends({
        startDate: range[0].format('YYYY-MM-DD'),
        endDate: range[1].format('YYYY-MM-DD'),
      });
      setTrends(nextTrends);
    } finally {
      setTrendLoading(false);
    }
  }, []);

  const loadSummary = useCallback(async () => {
    setSummaryLoading(true);
    try {
      setSummary(await fetchDashboardSummary());
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const range = defaultTrendRange();
    setTrendRange(range);
    const summaryP = loadSummary();
    const trendsP = loadTrends(range);
    try {
      const [runs, nextBoards] = await Promise.all([
        fetchRecentRuns(),
        fetchBoards().catch(() => [] as Board[]),
      ]);
      setRecentRuns(runs);
      setBoards(nextBoards);
    } catch (e) {
      setError(e instanceof Error ? e.message : '工作台加载失败');
    } finally {
      setLoading(false);
    }
    await Promise.allSettled([summaryP, trendsP]);
  }, [loadSummary, loadTrends]);

  useEffect(() => {
    void load();
  }, [load]);

  const goControlJobs = () => {
    navigate(buildSimProjectsPath('control'));
  };

  const passRate =
    summary && summary.totalCases > 0
      ? Math.round((summary.succeededCases / summary.totalCases) * 1000) / 10
      : 0;
  const onlineBoards = (summary?.totalBoards ?? 0) - (summary?.offlineBoards ?? 0);
  const activeJobs =
    (summary?.runningJobs ?? 0) + (summary?.pendingJobs ?? 0) + (summary?.evaluatingJobs ?? 0);

  const statusPieData = useMemo(() => {
    if (!summary) return [];
    return [
      { type: '待执行', value: summary.pendingJobs },
      { type: '运行中', value: summary.runningJobs },
      { type: '评测中', value: summary.evaluatingJobs },
      { type: '成功', value: summary.succeededJobs },
      { type: '失败', value: summary.failedJobs },
    ].filter((item) => item.value > 0);
  }, [summary]);

  const trendLineData = useMemo(
    () =>
      trends.flatMap((point) =>
        SIM_SIDEBAR_TYPES.map((taskType) => ({
          date: point.date,
          type: TASK_TYPE_META[taskType].sidebarLabel,
          value: trendValue(point, taskType),
        })),
      ),
    [trends],
  );

  const attentionItems = useMemo(() => {
    const offline = boards
      .filter((b) => b.status === 'OFFLINE' || b.status === 'MAINTENANCE')
      .slice(0, 3)
      .map((b) => ({
        key: `board-${b.boardId}`,
        title: b.boardId,
        meta: `${b.masterIp} · ${b.status === 'MAINTENANCE' ? '维护中' : '离线'}`,
        kind: 'board' as const,
        boardId: b.boardId,
        status: b.status,
      }));
    const jobs = recentRuns
      .filter((r) => r.status === 'RUNNING' || r.status === 'FAILED' || r.status === 'EVALUATING')
      .slice(0, 4)
      .map((r) => ({
        key: `job-${r.id}`,
        title: r.jobName,
        meta: `${formatDatetime(r.startedAt)} · ${TASK_TYPE_META[(r.taskType ?? 'control') as SimTaskType]?.label ?? '仿真'}`,
        kind: 'job' as const,
        job: r,
      }));
    return [...jobs, ...offline].slice(0, 6);
  }, [boards, recentRuns]);

  const taskSummary = [
    {
      label: '仿真里程',
      value: `${formatMetric(summary?.totalDistanceKm ?? 0)} KM`,
      hint: '来自 DistanceTask.distance_km',
      tone: 'success' as const,
    },
    {
      label: '仿真总场景数',
      value: summary?.totalScenes ?? 0,
      hint: '已展开的仿真 Case',
      tone: 'accent' as const,
    },
    {
      label: '仿真总任务数',
      value: summary?.totalJobs ?? 0,
      hint: '累计创建的仿真任务',
      tone: 'accent' as const,
    },
    {
      label: '仿真时长',
      value: `${formatMetric(summary?.totalDurationHours ?? 0)} H`,
      hint: '来自 DurationTask.duration',
      tone: 'success' as const,
    },
  ];

  const kpis = [
    {
      label: '进行中',
      value: activeJobs,
      hint: `运行 ${summary?.runningJobs ?? 0} · 评测 ${summary?.evaluatingJobs ?? 0} · 待执行 ${summary?.pendingJobs ?? 0}`,
      tone: 'accent' as const,
      onClick: goControlJobs,
    },
    {
      label: '在线板卡',
      value: onlineBoards,
      hint: `空闲 ${summary?.idleBoards ?? 0} · 忙碌 ${summary?.busyBoards ?? 0} · 离线 ${summary?.offlineBoards ?? 0}`,
      tone: 'accent' as const,
      onClick: () => navigate('/runtime/boards'),
    },
    {
      label: '失败任务',
      value: summary?.failedJobs ?? 0,
      hint: `累计任务 ${summary?.totalJobs ?? 0}`,
      tone: 'danger' as const,
      onClick: goControlJobs,
    },
    {
      label: '算法版本',
      value: summary?.algoVersions ?? 0,
      hint: '可选用算法包',
      tone: 'accent' as const,
      onClick: () => navigate('/algo/versions'),
    },
  ];

  return (
    <div className="page-stack onnx-replay-page">
      <PageBreadcrumb items={[{ title: '平台概览' }]} />

      <Card className="onnx-replay-section-card" title="任务汇总">
        <Spin spinning={summaryLoading}>
          <div className="onnx-kpi-strip" style={{ marginBottom: 0 }}>
            {taskSummary.map((item) => (
              <div key={item.label} className={`onnx-kpi-card onnx-kpi-card--${item.tone}`}>
                <div className="onnx-kpi-card__label">{item.label}</div>
                <div className="onnx-kpi-card__value">{item.value}</div>
                <div className="onnx-kpi-card__hint">{item.hint}</div>
              </div>
            ))}
          </div>
        </Spin>
      </Card>

      <div className="onnx-workbench-hero">
        <div className="onnx-workbench-panel onnx-workbench-panel--charts">
          <div className="onnx-workbench-panel__header">
            <div>
              <div className="onnx-workbench-kicker">
                <ClusterOutlined />
                Logsim Platform Workbench
              </div>
              <h1 className="onnx-workbench-title">仿真工作台</h1>
              <p className="onnx-workbench-desc">
                聚焦运行中的任务与板卡健康，从场景集创建到评测报告、产物下载一条链路完成。
              </p>
            </div>
            <div className="onnx-workbench-actions">
              <Button type="primary" icon={<PlusOutlined />} onClick={goControlJobs}>
                创建仿真任务
              </Button>
              <Button icon={<AppstoreOutlined />} onClick={() => navigate('/runtime/boards')}>
                域控板卡
              </Button>
              <Button icon={<ReloadOutlined />} onClick={() => void load()}>
                刷新
              </Button>
            </div>
          </div>

          <div className="onnx-workbench-charts">
              <div className="onnx-workbench-chart-card">
                <div className="onnx-workbench-chart-card__title">任务状态分布</div>
                <Spin spinning={summaryLoading}>
                {statusPieData.length === 0 ? (
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无任务数据" />
                ) : (
                  <Pie
                    height={210}
                    data={statusPieData}
                    angleField="value"
                    colorField="type"
                    innerRadius={0.62}
                    legend={{ color: { position: 'right', rowPadding: 4 } }}
                    color={statusPieData.map((item) => STATUS_CHART_COLORS[item.type] ?? '#86909c')}
                    tooltip={{
                      title: (d: { type?: string }) => d.type,
                      items: [{ field: 'value', name: '任务数' }],
                    }}
                  />
                )}
                </Spin>
              </div>

              <div className="onnx-workbench-chart-card">
                <div className="onnx-workbench-chart-card__title">Case 通过率</div>
                <Spin spinning={summaryLoading}>
                {(summary?.totalCases ?? 0) === 0 ? (
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无 Case 数据" />
                ) : (
                  <div className="onnx-verdict-progress">
                    <Progress
                      type="dashboard"
                      percent={passRate}
                      size={140}
                      strokeColor="#165dff"
                      format={(percent) => (
                        <div className="onnx-verdict-progress__center">
                          <div className="onnx-verdict-progress__value">{percent}%</div>
                          <div className="onnx-verdict-progress__label">通过率</div>
                        </div>
                      )}
                    />
                    <div className="onnx-verdict-progress__stats">
                      <div className="onnx-verdict-stat">
                        <span className="onnx-verdict-stat__label">成功 Case</span>
                        <span className="onnx-verdict-stat__value onnx-verdict-stat__value--success">
                          {summary?.succeededCases ?? 0}
                        </span>
                      </div>
                      <div className="onnx-verdict-stat">
                        <span className="onnx-verdict-stat__label">失败 Case</span>
                        <span className="onnx-verdict-stat__value onnx-verdict-stat__value--warning">
                          {summary?.failedCases ?? 0}
                        </span>
                      </div>
                      <div className="onnx-verdict-stat">
                        <span className="onnx-verdict-stat__label">Case 总数</span>
                        <span className="onnx-verdict-stat__value">{summary?.totalCases ?? 0}</span>
                      </div>
                    </div>
                  </div>
                )}
                </Spin>
              </div>

              <div className="onnx-workbench-chart-card onnx-workbench-chart-card--wide">
                <div className="onnx-workbench-chart-card__header">
                  <div className="onnx-workbench-chart-card__title">任务趋势</div>
                  <DatePicker.RangePicker
                    size="small"
                    allowClear={false}
                    value={trendRange}
                    disabledDate={(current) => current && current.isAfter(dayjs(), 'day')}
                    onChange={(next) => {
                      if (!next?.[0] || !next[1]) return;
                      const range: [Dayjs, Dayjs] = [next[0].startOf('day'), next[1].endOf('day')];
                      if (range[1].diff(range[0], 'day') > 89) {
                        range[0] = range[1].subtract(89, 'day');
                      }
                      setTrendRange(range);
                      void loadTrends(range);
                    }}
                  />
                </div>
                <Spin spinning={trendLoading}>
                  {trendLineData.length === 0 ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无任务趋势数据" />
                  ) : (
                    <Line
                      height={220}
                      data={trendLineData}
                      xField="date"
                      yField="value"
                      colorField="type"
                      legend={{ color: { position: 'top' } }}
                      axis={{ y: { title: false, tick: false } }}
                      scale={{
                        color: {
                          relations: [
                            [(d: string) => d === '感知仿真', TREND_TYPE_COLORS['感知仿真']],
                            [(d: string) => d === '功能级仿真', TREND_TYPE_COLORS['功能级仿真']],
                            [(d: string) => d === '预测仿真', TREND_TYPE_COLORS['预测仿真']],
                          ],
                        },
                      }}
                      tooltip={{
                        items: [{ field: 'value', name: '任务量' }],
                      }}
                      interaction={{ legendFilter: true }}
                      style={{
                        lineWidth: 2,
                      }}
                    />
                  )}
                </Spin>
              </div>
            </div>
        </div>

        <div className="onnx-workbench-panel">
          <Text strong>今日关注</Text>
          <div style={{ marginTop: 12 }}>
            <Spin spinning={loading}>
              {attentionItems.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无需要关注的项" />
              ) : (
                <div className="onnx-attention-list">
                  {attentionItems.map((item) => (
                    <div
                      key={item.key}
                      className="onnx-attention-item"
                      onClick={() => {
                        if (item.kind === 'board') {
                          navigate(`/runtime/boards/${item.boardId}`);
                          return;
                        }
                        const job = item.job;
                        navigate(
                          buildSimJobDetailPath(
                            (job.taskType ?? 'control') as SimTaskType,
                            job.projectKey ?? DEFAULT_PROJECT_ID,
                            job.id,
                          ),
                        );
                      }}
                    >
                      <div className="onnx-attention-item__main">
                        <div className="onnx-attention-item__title">{item.title}</div>
                        <div className="onnx-attention-item__meta">{item.meta}</div>
                      </div>
                      <Space>
                        {item.kind === 'job' ? (
                          <OnnxStatusBadge
                            text={simStatusText(item.job.status)}
                            tone={simStatusTone(item.job.status)}
                            pulse={item.job.status === 'RUNNING' || item.job.status === 'EVALUATING'}
                          />
                        ) : (
                          <OnnxStatusBadge
                            text={item.status === 'MAINTENANCE' ? '维护' : '离线'}
                            tone={item.status === 'MAINTENANCE' ? 'warning' : 'danger'}
                          />
                        )}
                        <ArrowRightOutlined style={{ color: '#c9cdd4' }} />
                      </Space>
                    </div>
                  ))}
                </div>
              )}
            </Spin>
          </div>

          {recentRuns.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                最近任务
              </Text>
              <div className="onnx-attention-list" style={{ marginTop: 8 }}>
                {recentRuns.slice(0, 4).map((run) => (
                  <div
                    key={run.id}
                    className="onnx-attention-item"
                    onClick={() =>
                      navigate(
                        buildSimJobDetailPath(
                          (run.taskType ?? 'control') as SimTaskType,
                          run.projectKey ?? DEFAULT_PROJECT_ID,
                          run.id,
                        ),
                      )
                    }
                  >
                    <div className="onnx-attention-item__main">
                      <div className="onnx-attention-item__title">{run.jobName}</div>
                      <div className="onnx-attention-item__meta">{formatDatetime(run.startedAt)}</div>
                    </div>
                    {renderSimStatus(run.status)}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <Spin spinning={summaryLoading}>
      <div className="onnx-kpi-strip">
        {kpis.map((item) => (
          <button
            key={item.label}
            type="button"
            className={`onnx-kpi-card onnx-kpi-card--${item.tone} onnx-kpi-card--clickable`}
            onClick={item.onClick}
          >
            <div className="onnx-kpi-card__label">{item.label}</div>
            <div className="onnx-kpi-card__value">{item.value}</div>
            <div className="onnx-kpi-card__hint">{item.hint}</div>
          </button>
        ))}
      </div>
      </Spin>

      <Card className="onnx-replay-section-card" title="仿真主路径">
        <div className="onnx-flow-rail">
          {FLOW_STEPS.map(([title, desc], index) => (
            <div key={title} className="onnx-flow-step-card">
              <div className="onnx-flow-step-card__index">STEP {index + 1}</div>
              <div className="onnx-flow-step-card__title">{title}</div>
              <div className="onnx-flow-step-card__desc">{desc}</div>
            </div>
          ))}
        </div>
        <div style={{ marginTop: 16 }}>
          <Link to={buildSimProjectsPath('control')}>
            查看功能级仿真任务 →
          </Link>
        </div>
      </Card>
    </div>
  );
}
