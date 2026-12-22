import { Column, Pie } from '@ant-design/charts';
import {
  AppstoreOutlined,
  ArrowRightOutlined,
  PlusOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { Button, Card, Empty, Progress, Space, Spin, Table, Tag, Typography } from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  fetchOnnxReplaySummary,
  fetchOnnxReplayTasks,
  fetchOnnxReplayTrends,
} from '../../api/onnxReplay';
import OnnxStatusBadge from '../../components/OnnxStatusBadge';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import type {
  DashboardSummary,
  DashboardTaskTypeSummary,
  DashboardTrendPoint,
  ReplayTask,
  TaskStatus,
} from '../../types/onnxReplay';
import {
  ONNX_TASK_STATUS_META,
  formatOnnxDuration,
} from '../../utils/onnxReplayDisplay';
import { formatDatetime } from '../../components/TableEllipsisCell';

const { Text } = Typography;

const TASK_ENTRIES = [
  {
    group: 'single',
    title: 'ONNX 回灌',
    description: '选择 ONNX 模型产物、运行配置和场景集',
    path: '/sim/onnx-replay/tasks?category=single&mode=ONNX&create=1',
    tone: 'onnx',
  },
  {
    group: 'single',
    title: 'BC 回灌',
    description: '选择 BC 模型产物、运行配置和场景集',
    path: '/sim/onnx-replay/tasks?category=single&mode=BC&create=1',
    tone: 'bc',
  },
  {
    group: 'single',
    title: 'HBM 回灌',
    description: '选择 HBM 模型产物、运行配置和场景集',
    path: '/sim/onnx-replay/tasks?category=single&mode=HBM&create=1',
    tone: 'hbm',
  },
  {
    group: 'evaluation',
    title: 'ONNX + BC 评测',
    description: '分别配置 ONNX、BC 回灌链路并执行对比评测',
    path: '/sim/onnx-replay/tasks?category=evaluation&evaluationType=ONNX_BC&create=1',
    tone: 'evaluation',
  },
  {
    group: 'evaluation',
    title: 'ONNX + HBM 评测',
    description: '分别配置 ONNX、HBM 回灌链路并执行对比评测',
    path: '/sim/onnx-replay/tasks?category=evaluation&evaluationType=ONNX_HBM&create=1',
    tone: 'evaluation',
  },
] as const;

const STATUS_CHART_COLORS: Record<string, string> = {
  排队: '#86909c',
  运行: '#165dff',
  成功: '#00b42a',
  失败: '#f53f3f',
  取消: '#c9cdd4',
};

const TASK_TYPE_META: Record<DashboardTaskTypeSummary['type'], { label: string; color: string }> = {
  ONNX: { label: 'ONNX 单回灌', color: 'blue' },
  BC: { label: 'BC 单回灌', color: 'cyan' },
  HBM: { label: 'HBM 单回灌', color: 'purple' },
  ONNX_BC: { label: 'ONNX + BC 评测', color: 'gold' },
  ONNX_HBM: { label: 'ONNX + HBM 评测', color: 'orange' },
};

export default function OnnxReplayOverviewPage() {
  const navigate = useNavigate();
  const [summary, setSummary] = useState<DashboardSummary>();
  const [trends, setTrends] = useState<DashboardTrendPoint[]>([]);
  const [attentionTasks, setAttentionTasks] = useState<ReplayTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Charts first (cheap). Attention list is secondary and must not block the page.
      const [summaryResult, trendsResult] = await Promise.allSettled([
        fetchOnnxReplaySummary(),
        fetchOnnxReplayTrends(7),
      ]);
      if (summaryResult.status === 'fulfilled') {
        setSummary(summaryResult.value);
      }
      if (trendsResult.status === 'fulfilled') {
        setTrends(trendsResult.value);
      }
      if (summaryResult.status === 'rejected' && trendsResult.status === 'rejected') {
        throw summaryResult.reason instanceof Error
          ? summaryResult.reason
          : new Error('工作台加载失败');
      }
      setLoading(false);

      const [running, queued, succeeded] = await Promise.allSettled([
        fetchOnnxReplayTasks({ page: 1, pageSize: 10, status: 'RUNNING' }),
        fetchOnnxReplayTasks({ page: 1, pageSize: 10, status: 'QUEUED' }),
        fetchOnnxReplayTasks({ page: 1, pageSize: 10, status: 'SUCCEEDED' }),
      ]);
      const runningRecords = running.status === 'fulfilled' ? running.value.records : [];
      const queuedRecords = queued.status === 'fulfilled' ? queued.value.records : [];
      const succeededRecords = succeeded.status === 'fulfilled' ? succeeded.value.records : [];
      const pendingVerdict = succeededRecords.filter((task) =>
        task.cases.some((item) => !item.verdict),
      );
      setAttentionTasks([...runningRecords, ...queuedRecords, ...pendingVerdict].slice(0, 6));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : '工作台加载失败');
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const goTasks = (status?: TaskStatus) => {
    if (status) {
      navigate(`/sim/onnx-replay/tasks?status=${status}`);
      return;
    }
    navigate('/sim/onnx-replay/tasks');
  };

  const openTaskCreate = (category: 'single' | 'evaluation') => {
    navigate(`/sim/onnx-replay/tasks?category=${category}&create=1`);
  };

  const goTaskType = (type: DashboardTaskTypeSummary['type'], status?: TaskStatus) => {
    const params = new URLSearchParams();
    if (type === 'ONNX_BC' || type === 'ONNX_HBM') {
      params.set('category', 'evaluation');
      params.set('evaluationType', type);
    } else {
      params.set('category', 'single');
      params.set('mode', type);
    }
    if (status) params.set('status', status);
    navigate(`/sim/onnx-replay/tasks?${params}`);
  };

  const statusPieData = useMemo(() => {
    if (!summary) return [];
    return [
      { type: '排队', value: summary.queued },
      { type: '运行', value: summary.running },
      { type: '成功', value: summary.succeeded },
      { type: '失败', value: summary.failed },
      { type: '取消', value: summary.cancelled },
    ].filter((item) => item.value > 0);
  }, [summary]);

  const judgedCases = Math.max(0, (summary?.replayCases ?? 0) - (summary?.pendingVerdicts ?? 0));
  const totalCases = summary?.replayCases ?? 0;
  const judgedPercent = totalCases > 0 ? Math.round((judgedCases / totalCases) * 100) : 0;

  const trendColumnData = useMemo(
    () =>
      trends.flatMap((point) => {
        const label = point.date.length >= 10 ? point.date.slice(5) : point.date;
        return [
          { date: label, metric: '创建', value: point.createdTasks },
          { date: label, metric: '成功', value: point.succeeded },
          { date: label, metric: '失败', value: point.failed },
        ];
      }),
    [trends],
  );

  const hasTrendActivity = trends.some(
    (point) => point.createdTasks > 0 || point.succeeded > 0 || point.failed > 0,
  );

  const kpis = [
    {
      label: '进行中',
      value: (summary?.running ?? 0) + (summary?.queued ?? 0),
      hint: `运行 ${summary?.running ?? 0} · 排队 ${summary?.queued ?? 0}`,
      tone: 'accent' as const,
      onClick: () => goTasks('RUNNING'),
    },
    {
      label: '待人工判断',
      value: summary?.pendingVerdicts ?? 0,
      hint: '成功任务中待结论 Case',
      tone: 'warning' as const,
      onClick: () => goTasks('SUCCEEDED'),
    },
    {
      label: '失败任务',
      value: summary?.failed ?? 0,
      hint: `累计任务 ${summary?.replayTasks ?? 0}`,
      tone: 'danger' as const,
      onClick: () => goTasks('FAILED'),
    },
    {
      label: '模型资产',
      value: summary?.modelVersions ?? 0,
      hint: '资产库中的模型版本',
      tone: 'accent' as const,
      onClick: () => navigate('/sim/onnx-replay/models'),
    },
  ];

  return (
    <div className="page-stack onnx-replay-page">
      <PageBreadcrumb items={[{ title: '仿真任务' }, { title: '模型回灌与评测' }, { title: '概览' }]} />

      <div className="onnx-workbench-hero">
        <div className="onnx-workbench-panel onnx-workbench-panel--charts">
          <div className="onnx-workbench-panel__header">
            <div>
              <div className="onnx-workbench-kicker">
                <ThunderboltOutlined />
                Model Replay &amp; Evaluation
              </div>
              <h1 className="onnx-workbench-title">模型回灌与评测</h1>
              <p className="onnx-workbench-desc">
                统一管理 ONNX、BC、HBM 单回灌任务及双链路评测任务。
              </p>
            </div>
          </div>

          <div className="onnx-overview-actions-bar">
            <Space wrap>
              <Button type="primary" icon={<PlusOutlined />} onClick={() => openTaskCreate('single')}>
                创建单回灌
              </Button>
              <Button type="primary" icon={<PlusOutlined />} onClick={() => openTaskCreate('evaluation')}>
                创建评测回灌
              </Button>
              <Button type="primary" icon={<AppstoreOutlined />} onClick={() => navigate('/sim/onnx-replay/models')}>
                管理模型
              </Button>
            </Space>
            <Button icon={<ReloadOutlined />} onClick={() => void load()}>
              刷新
            </Button>
          </div>

          <Spin spinning={loading}>
            <div className="onnx-workbench-charts">
              <div className="onnx-workbench-chart-card">
                <div className="onnx-workbench-chart-card__title">任务状态分布</div>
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
                    onReady={(plot) => {
                      plot.on('element:click', (event: { data?: { data?: { type?: string } } }) => {
                        const type = event?.data?.data?.type;
                        const statusMap: Record<string, TaskStatus> = {
                          排队: 'QUEUED',
                          运行: 'RUNNING',
                          成功: 'SUCCEEDED',
                          失败: 'FAILED',
                          取消: 'CANCELLED',
                        };
                        if (type && statusMap[type]) {
                          goTasks(statusMap[type]);
                        }
                      });
                    }}
                  />
                )}
              </div>

              <div className="onnx-workbench-chart-card">
                <div className="onnx-workbench-chart-card__title">Case 判断进度</div>
                {totalCases === 0 ? (
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无 Case 数据" />
                ) : (
                  <div className="onnx-verdict-progress">
                    <Progress
                      type="dashboard"
                      percent={judgedPercent}
                      size={140}
                      strokeColor="#165dff"
                      format={(percent) => (
                        <div className="onnx-verdict-progress__center">
                          <div className="onnx-verdict-progress__value">{percent}%</div>
                          <div className="onnx-verdict-progress__label">已判断</div>
                        </div>
                      )}
                    />
                    <div className="onnx-verdict-progress__stats">
                      <button
                        type="button"
                        className="onnx-verdict-stat"
                        onClick={() => goTasks('SUCCEEDED')}
                      >
                        <span className="onnx-verdict-stat__label">待判断</span>
                        <span className="onnx-verdict-stat__value onnx-verdict-stat__value--warning">
                          {summary?.pendingVerdicts ?? 0}
                        </span>
                      </button>
                      <div className="onnx-verdict-stat">
                        <span className="onnx-verdict-stat__label">已判断</span>
                        <span className="onnx-verdict-stat__value">{judgedCases}</span>
                      </div>
                      <div className="onnx-verdict-stat">
                        <span className="onnx-verdict-stat__label">Case 总数</span>
                        <span className="onnx-verdict-stat__value">{totalCases}</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="onnx-workbench-chart-card onnx-workbench-chart-card--wide">
                <div className="onnx-workbench-chart-card__title">近 7 日任务趋势</div>
                {!hasTrendActivity ? (
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="近 7 日暂无任务创建" />
                ) : (
                  <Column
                    height={210}
                    data={trendColumnData}
                    xField="date"
                    yField="value"
                    colorField="metric"
                    group
                    legend={{ color: { position: 'top' } }}
                    axis={{ y: { title: false, tick: false } }}
                    scale={{
                      color: {
                        relations: [
                          [(d: string) => d === '创建', '#165dff'],
                          [(d: string) => d === '成功', '#00b42a'],
                          [(d: string) => d === '失败', '#f53f3f'],
                        ],
                      },
                    }}
                    tooltip={{
                      items: [{ field: 'value', name: '数量' }],
                    }}
                  />
                )}
              </div>
            </div>
          </Spin>
        </div>

        <div className="onnx-workbench-panel">
          <Text strong>今日关注</Text>
          <div style={{ marginTop: 12 }}>
            <Spin spinning={loading}>
              {attentionTasks.length === 0 ? (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="暂无需要关注的任务"
                />
              ) : (
                <div className="onnx-attention-list">
                  {attentionTasks.map((task) => {
                    const meta = ONNX_TASK_STATUS_META[task.status];
                    const pending = task.cases.filter((item) => !item.verdict).length;
                    return (
                      <div
                        key={task.id}
                        className="onnx-attention-item"
                        onClick={() => navigate(`/sim/onnx-replay/tasks/${task.id}`)}
                      >
                        <div className="onnx-attention-item__main">
                          <div className="onnx-attention-item__title">{task.name}</div>
                          <div className="onnx-attention-item__meta">
                            {task.status === 'SUCCEEDED'
                              ? `待判断 ${pending} 个 Case`
                              : `已运行 ${formatOnnxDuration(task.createdAt, task.updatedAt)} · ${formatDatetime(task.updatedAt)}`}
                          </div>
                        </div>
                        <Space>
                          <OnnxStatusBadge
                            text={
                              task.status === 'SUCCEEDED' && pending > 0
                                ? '待判断'
                                : meta.text
                            }
                            tone={
                              task.status === 'SUCCEEDED' && pending > 0
                                ? 'warning'
                                : meta.tone
                            }
                            pulse={task.status === 'RUNNING'}
                          />
                          <ArrowRightOutlined style={{ color: '#c9cdd4' }} />
                        </Space>
                      </div>
                    );
                  })}
                </div>
              )}
            </Spin>
          </div>
        </div>
      </div>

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

      <Card className="onnx-replay-section-card" title="各类任务运行情况">
        <Table<DashboardTaskTypeSummary>
          className="onnx-task-type-summary-table"
          rowKey="type"
          size="small"
          pagination={false}
          dataSource={summary?.taskTypes ?? []}
          locale={{ emptyText: '暂无任务数据' }}
          columns={[
            {
              title: '任务类型',
              dataIndex: 'type',
              width: '34%',
              render: (type: DashboardTaskTypeSummary['type']) => (
                <Tag color={TASK_TYPE_META[type].color}>{TASK_TYPE_META[type].label}</Tag>
              ),
            },
            {
              title: '总数',
              dataIndex: 'total',
              align: 'center',
              render: (value: number, record) => (
                <button type="button" className="onnx-summary-number" onClick={() => goTaskType(record.type)}>{value}</button>
              ),
            },
            {
              title: '运行中',
              align: 'center',
              render: (_, record) => (
                <button type="button" className="onnx-summary-number onnx-summary-number--running" onClick={() => goTaskType(record.type, 'RUNNING')}>
                  {record.running}
                </button>
              ),
            },
            {
              title: '成功',
              dataIndex: 'succeeded',
              align: 'center',
              render: (value: number, record) => (
                <button type="button" className="onnx-summary-number onnx-summary-number--success" onClick={() => goTaskType(record.type, 'SUCCEEDED')}>{value}</button>
              ),
            },
            {
              title: '失败',
              dataIndex: 'failed',
              align: 'center',
              render: (value: number, record) => (
                <button type="button" className="onnx-summary-number onnx-summary-number--danger" onClick={() => goTaskType(record.type, 'FAILED')}>{value}</button>
              ),
            },
          ]}
        />
      </Card>

      <Card className="onnx-replay-section-card" title="任务类型">
        <div className="onnx-task-entry-section">
          <div className="onnx-task-entry-group">
            <div className="onnx-task-entry-group__title">
              <Text strong>单回灌任务</Text>
              <Text type="secondary">每种模型产物可独立运行</Text>
            </div>
            <div className="onnx-task-entry-grid onnx-task-entry-grid--single">
              {TASK_ENTRIES.filter((entry) => entry.group === 'single').map((entry) => (
                <button
                  key={entry.title}
                  type="button"
                  className={`onnx-task-entry onnx-task-entry--${entry.tone}`}
                  onClick={() => navigate(entry.path)}
                >
                  <span className="onnx-task-entry__title">{entry.title}</span>
                  <span className="onnx-task-entry__description">{entry.description}</span>
                  <ArrowRightOutlined />
                </button>
              ))}
            </div>
          </div>
          <div className="onnx-task-entry-group">
            <div className="onnx-task-entry-group__title">
              <Text strong>评测回灌任务</Text>
              <Text type="secondary">两条回灌链路完成后进入对比评测</Text>
            </div>
            <div className="onnx-task-entry-grid onnx-task-entry-grid--evaluation">
              {TASK_ENTRIES.filter((entry) => entry.group === 'evaluation').map((entry) => (
                <button
                  key={entry.title}
                  type="button"
                  className={`onnx-task-entry onnx-task-entry--${entry.tone}`}
                  onClick={() => navigate(entry.path)}
                >
                  <span className="onnx-task-entry__title">{entry.title}</span>
                  <span className="onnx-task-entry__description">{entry.description}</span>
                  <ArrowRightOutlined />
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="onnx-task-entry-footer">
          <Link to="/sim/onnx-replay/tasks?category=single">查看单回灌任务</Link>
          <Link to="/sim/onnx-replay/tasks?category=evaluation">查看评测回灌任务</Link>
        </div>
      </Card>
    </div>
  );
}
