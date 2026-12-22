import {
  ArrowLeftOutlined,
  CloseCircleOutlined,
  CopyOutlined,
  ExportOutlined,
  PlayCircleOutlined,
  RedoOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import {
  App,
  Button,
  Card,
  Col,
  Empty,
  Form,
  Input,
  Modal,
  Progress,
  Result,
  Row,
  Select,
  Space,
  Spin,
  Table,
  Tabs,
  Tooltip,
  Tree,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { DataNode } from 'antd/es/tree';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  cancelOnnxReplayBatch,
  cancelOnnxReplayTask,
  buildArtifactDownloadUrl,
  fetchCompareArtifacts,
  fetchOnnxReplayTask,
  fetchReplayModelExecutionDetail,
  isBosArtifactUri,
  refreshOnnxReplayCase,
  refreshOnnxReplayTask,
  retryOnnxCompareEval,
  submitOnnxReplayVerdict,
} from '../../api/onnxReplay';
import CompareSyncedVideoModal from '../../components/hbmReplay/CompareSyncedVideoModal';
import HbmBoardProgressCell from '../../components/hbmReplay/HbmBoardProgressCell';
import HbmEvalReportPanel from '../../components/hbmReplay/HbmEvalReportPanel';
import TaskEvalSummaryCard from '../../components/hbmReplay/TaskEvalSummaryCard';
import { useHbmEvalReports } from '../../hooks/useHbmEvalReports';
import OnnxStatusBadge from '../../components/OnnxStatusBadge';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import ReplayRefreshConfirmContent from '../../components/ReplayRefreshConfirmContent';
import ReplayPageHeader from '../../components/ReplayPageHeader';
import ReplayArtifactBrowser from '../../components/ReplayArtifactBrowser';
import TableEllipsisCell, { formatDatetime } from '../../components/TableEllipsisCell';
import type {
  ArtifactNode,
  CompareArtifactView,
  CompareLaneStatus,
  ReplayCase,
  ReplayModelExecutionDetail,
  ReplayTask,
  VerdictRequest,
} from '../../types/onnxReplay';
import { boardProgressPercent, shouldKeepPollingCompare } from '../../utils/hbmReplayDisplay';
import { formatEvalRatio } from '../../utils/nnEvalReport';
import { buildPingCodeItemUrl } from '../../utils/pingcodeLinks';
import { copyTextToClipboard } from '../../utils/clipboard';
import {
  ONNX_TASK_STATUS_META,
  ONNX_TERMINAL_TASK_STATUSES,
  ONNX_VERDICT_META,
  deriveOnnxCaseDisplay,
  deriveOnnxTaskCaseCounts,
  deriveOnnxTaskProgressSplit,
} from '../../utils/onnxReplayDisplay';
import { buildPipelineInstanceUrl } from '../../utils/pipelineLinks';

const { Text } = Typography;

const CASE_PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

const COMPARE_LANE_TEXT: Record<CompareLaneStatus, string> = {
  PENDING: '待开始',
  RUNNING: '进行中',
  READY: '就绪',
  WAITING: '等待齐套',
  SUBMITTED: '已提交',
  SUCCEEDED: '成功',
  FAILED: '失败',
  SKIPPED: '已跳过',
  CANCELLED: '已取消',
};

function laneBadge(status?: CompareLaneStatus | null, label?: string) {
  if (!status && !label) return <Text type="secondary">-</Text>;
  const tone =
    status === 'SUCCEEDED' || status === 'READY'
      ? 'success'
      : status === 'FAILED' || status === 'CANCELLED'
        ? 'danger'
        : status === 'SKIPPED'
          ? 'warning'
          : status === 'RUNNING' || status === 'SUBMITTED'
            ? 'running'
            : 'muted';
  return <OnnxStatusBadge text={label ?? (status ? COMPARE_LANE_TEXT[status] : '-')} tone={tone} />;
}

function normalizeLaneBadge(record: ReplayCase) {
  if (record.normalizePipelineInstanceId === 'local-skip') {
    return (
      <Tooltip title="未配置真值整理流水线。对比评测直接使用 ONNX 回放产物作为 GT，不写隔离 onnx/ 目录。">
        {laneBadge('READY', '就绪')}
      </Tooltip>
    );
  }
  return laneBadge(record.onnxNormalizeStatus);
}

function artifactTreeData(nodes?: ArtifactNode[]): DataNode[] {
  return (nodes ?? []).map((node) => ({
    key: node.uri || node.path || node.name,
    title: node.uri ? (
      <a href={buildArtifactDownloadUrl(node.uri)} title={node.uri}>
        {node.name}
      </a>
    ) : (
      node.name
    ),
    children: node.children?.length ? artifactTreeData(node.children) : undefined,
  }));
}

const ONNX_PROGRESS_STROKE: Record<string, string> = {
  queued: 'var(--onnx-queued, #86909c)',
  running: 'var(--onnx-running, #165dff)',
  success: 'var(--onnx-success, #00b42a)',
  danger: 'var(--onnx-danger, #f53f3f)',
  warning: 'var(--onnx-warning, #ff7d00)',
  muted: 'var(--onnx-muted, #c9cdd4)',
};

export default function OnnxReplayTaskDetailPage() {
  const { taskId } = useParams<{ taskId: string }>();
  const navigate = useNavigate();
  const { message, modal } = App.useApp();
  const [form] = Form.useForm<VerdictRequest>();
  const [task, setTask] = useState<ReplayTask>();
  const [modelExecution, setModelExecution] = useState<ReplayModelExecutionDetail>();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verdictCase, setVerdictCase] = useState<ReplayCase>();
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancellingBatch, setCancellingBatch] = useState(false);
  const [retryingCaseId, setRetryingCaseId] = useState<string>();
  const [retryingTask, setRetryingTask] = useState(false);
  const [retryingEvalCaseId, setRetryingEvalCaseId] = useState<string>();
  const [selectedCaseId, setSelectedCaseId] = useState<string>();
  const [artifactModalOpen, setArtifactModalOpen] = useState(false);
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareView, setCompareView] = useState<CompareArtifactView>();
  const [reportCase, setReportCase] = useState<ReplayCase>();
  const [compareVideoCase, setCompareVideoCase] = useState<ReplayCase>();
  const [expandedHbmKeys, setExpandedHbmKeys] = useState<string[]>([]);
  const [casePage, setCasePage] = useState(1);
  const [casePageSize, setCasePageSize] = useState(20);

  /** Open file-tree as a centered popup page (not a side drawer). */
  const openArtifactModal = useCallback((caseId: string) => {
    setSelectedCaseId(caseId);
    setArtifactModalOpen(true);
  }, []);

  const openCompareModal = useCallback(
    async (caseId: string) => {
      setSelectedCaseId(caseId);
      setCompareModalOpen(true);
      setCompareLoading(true);
      try {
        setCompareView(await fetchCompareArtifacts(caseId));
      } catch (requestError) {
        message.error(requestError instanceof Error ? requestError.message : '比对产物加载失败');
        setCompareView(undefined);
      } finally {
        setCompareLoading(false);
      }
    },
    [message],
  );

  const load = useCallback(
    async (quiet = false) => {
      if (!taskId) return;
      if (quiet) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const [next, executionDetail] = await Promise.all([
          fetchOnnxReplayTask(taskId),
          fetchReplayModelExecutionDetail(taskId).catch(() => undefined),
        ]);
        setTask(next);
        setModelExecution(executionDetail);
        setSelectedCaseId((prev) => {
          if (prev && next.cases.some((item) => item.id === prev)) return prev;
          return next.cases[0]?.id;
        });
      } catch (requestError) {
        setError(requestError instanceof Error ? requestError.message : '任务详情加载失败');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [taskId],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const keepPolling = shouldKeepPollingCompare(task);

  useEffect(() => {
    if (!keepPolling) return;
    let inFlight = false;
    const tick = async () => {
      if (document.visibilityState === 'hidden' || inFlight) return;
      inFlight = true;
      try {
        await load(true);
      } finally {
        inFlight = false;
      }
    };
    const timer = window.setInterval(() => {
      void tick();
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [keepPolling, load, task?.id]);

  const sortedCases = useMemo(() => {
    const cases = task?.cases ?? [];
    return [...cases].sort((left, right) => {
      const leftId = left.pipelineTaskId;
      const rightId = right.pipelineTaskId;
      if (leftId != null && rightId != null && leftId !== rightId) {
        return leftId - rightId;
      }
      if (leftId != null && rightId == null) return -1;
      if (leftId == null && rightId != null) return 1;
      return (left.createdAt ?? '').localeCompare(right.createdAt ?? '') || left.id.localeCompare(right.id);
    });
  }, [task?.cases]);

  const selectedCase = useMemo(
    () => sortedCases.find((item) => item.id === selectedCaseId),
    [selectedCaseId, sortedCases],
  );
  const compareEnabled = Boolean(task?.enableCompareEval || task?.runMode === 'COMPARE');
  const evalReports = useHbmEvalReports(compareEnabled ? (task?.cases ?? []) : []);

  const openEvalReport = useCallback((record: ReplayCase, event?: { stopPropagation(): void }) => {
    event?.stopPropagation();
    setSelectedCaseId(record.id);
    setReportCase(record);
  }, []);

  const openCompareVideo = useCallback((record: ReplayCase, event?: { stopPropagation(): void }) => {
    event?.stopPropagation();
    setSelectedCaseId(record.id);
    setCompareVideoCase(record);
  }, []);

  const loadHbmCompareTree = useCallback(async (caseId: string) => {
    const view = await fetchCompareArtifacts(caseId);
    return view.hbm ?? [];
  }, []);

  const retryEval = useCallback(
    (record: ReplayCase, event?: { preventDefault(): void; stopPropagation(): void }) => {
      event?.preventDefault();
      event?.stopPropagation();
      modal.confirm({
        title: '重跑对比评测？',
        content: '只重提评测流水线，不重跑 ONNX 回放和 HBM。真值会优先用隔离 onnx/，没有 lod json 时回退到 ONNX 产物目录。',
        okText: '重跑评测',
        cancelText: '取消',
        onOk: async () => {
          setRetryingEvalCaseId(record.id);
          try {
            await retryOnnxCompareEval(record.id);
            message.success('已重新提交对比评测');
            await load(true);
          } catch (requestError) {
            message.error(requestError instanceof Error ? requestError.message : '重跑评测失败');
            throw requestError;
          } finally {
            setRetryingEvalCaseId(undefined);
          }
        },
      });
    },
    [load, message, modal],
  );

  const cancelTask = () => {
    if (!taskId) return;
    modal.confirm({
      title: '确认取消任务？',
      content: '正在执行的 pipeline 将被终止，未提交的 Pending case 也不会再执行。取消后可在详情页重刷。',
      okText: '确认取消',
      okButtonProps: { danger: true },
      cancelText: '返回',
      onOk: async () => {
        setCancelling(true);
        try {
          await cancelOnnxReplayTask(taskId);
          message.success('取消已受理：任务已标记取消，流水线终止在后台进行');
          await load(true);
        } catch (requestError) {
          message.error(requestError instanceof Error ? requestError.message : '取消任务失败');
        } finally {
          setCancelling(false);
        }
      },
    });
  };

  const cancelBatch = () => {
    if (!task?.batchId) return;
    modal.confirm({
      title: '确认停止任务组？',
      content:
        '将取消该批次下所有未结束的回灌任务；流水线实例会在后台逐个终止。已完成的任务不受影响。',
      okText: '停止任务组',
      okButtonProps: { danger: true },
      cancelText: '返回',
      onOk: async () => {
        setCancellingBatch(true);
        try {
          const result = await cancelOnnxReplayBatch(task.batchId!);
          message.success(
            `停止已受理：已标记取消 ${result.cancelledCount} 个任务` +
              (result.skippedTerminalCount > 0
                ? `，跳过已结束 ${result.skippedTerminalCount} 个`
                : '') +
              '；流水线终止在后台进行',
          );
          await load(true);
        } catch (requestError) {
          message.error(requestError instanceof Error ? requestError.message : '停止任务组失败');
        } finally {
          setCancellingBatch(false);
        }
      },
    });
  };

  const submitVerdict = async () => {
    if (!verdictCase) return;
    const values = await form.validateFields();
    setSubmitting(true);
    try {
      const editing = Boolean(verdictCase.verdict);
      await submitOnnxReplayVerdict(verdictCase.id, values);
      message.success(editing ? '判断结果已更新' : '判断结果已提交');
      setVerdictCase(undefined);
      form.resetFields();
      await load(true);
    } catch (requestError) {
      message.error(requestError instanceof Error ? requestError.message : '判断结果提交失败');
    } finally {
      setSubmitting(false);
    }
  };

  const openVerdictModal = useCallback((record: ReplayCase) => {
    setVerdictCase(record);
  }, []);

  const refreshCase = useCallback(
    (record: ReplayCase) => {
      modal.confirm({
        title: '确认重刷该 Case？',
        content: (
          <ReplayRefreshConfirmContent
            description={`将重置 ${record.issueId || record.id} 为 Pending，并按完整 bag URI 重新提交 ONNX 回灌。`}
            showOverwriteWarning={record.status === 'SUCCEEDED'}
          />
        ),
        okText: '重刷',
        cancelText: '返回',
        onOk: async () => {
          setRetryingCaseId(record.id);
          try {
            await refreshOnnxReplayCase(record.id);
            message.success('Case 已进入重刷队列');
            await load(true);
          } catch (requestError) {
            message.error(requestError instanceof Error ? requestError.message : 'Case 重刷失败');
            throw requestError;
          } finally {
            setRetryingCaseId(undefined);
          }
        },
      });
    },
    [load, message, modal],
  );

  const refreshTask = useCallback(() => {
    if (!taskId) return;
    modal.confirm({
      title: '确认重刷该任务？',
      content: (
        <ReplayRefreshConfirmContent
          description="将清空该任务全部 Case 的当前执行结果并重新提交，包括已经成功的 Case。"
          showOverwriteWarning={task?.status === 'SUCCEEDED'}
        />
      ),
      okText: '重刷',
      cancelText: '返回',
      onOk: async () => {
        setRetryingTask(true);
        try {
          await refreshOnnxReplayTask(taskId);
          message.success('任务已进入重刷队列');
          await load(true);
        } catch (requestError) {
          message.error(requestError instanceof Error ? requestError.message : '任务重刷失败');
          throw requestError;
        } finally {
          setRetryingTask(false);
        }
      },
    });
  }, [load, message, modal, task?.status, taskId]);

  useEffect(() => {
    if (!verdictCase) return;
    form.setFieldsValue({
      verdict: verdictCase.verdict,
      comment: verdictCase.verdictComment ?? '',
    });
  }, [form, verdictCase]);

  const columns: ColumnsType<ReplayCase> = useMemo(
    () => [
      {
        title: 'Issue',
        width: 210,
        render: (_, record) => {
          const pingCodeUrl = buildPingCodeItemUrl(record.issueId);
          return (
            <div className="onnx-case-selector" onClick={(event) => {
              event.stopPropagation();
              setSelectedCaseId(record.id);
            }}>
              <Space direction="vertical" size={0}>
                <Space size={4}>
                  <Text strong>{record.issueId || '-'}</Text>
                  {pingCodeUrl ? (
                    <a href={pingCodeUrl} target="_blank" rel="noreferrer" title="打开 PingCode 工单" onClick={(event) => event.stopPropagation()}>
                    <ExportOutlined />
                    </a>
                  ) : null}
                </Space>
                <TableEllipsisCell text={record.issueTitle} maxWidth={180} />
              </Space>
            </div>
          );
        },
      },
      {
        title: 'task_id',
        width: 100,
        dataIndex: 'pipelineTaskId',
        render: (value?: number | null) => value ?? '-',
      },
      {
        title: 'Pipeline',
        width: 140,
        render: (_, record) => {
          const instanceId = record.pipelineInstanceId?.trim();
          // mock-* is local stub; only real pipeline instances are linkable.
          const href =
            instanceId && !instanceId.startsWith('mock-')
              ? buildPipelineInstanceUrl(instanceId)
              : null;
          if (!instanceId) {
            return <Text type="secondary">-</Text>;
          }
          if (!href) {
            return (
              <Text type="secondary" title="本地 mock 模式，非真实流水线实例">
                {instanceId}
              </Text>
            );
          }
          return (
            <a href={href} target="_blank" rel="noreferrer" title="打开流水线实例">
              <Space size={4}>
                <span>{instanceId}</span>
                <ExportOutlined />
              </Space>
            </a>
          );
        },
      },
      {
        title: '数据资产',
        width: 230,
        render: (_, record) => (
          <Space direction="vertical" size={0}>
            <Text>{record.dataAssetId}</Text>
            <TableEllipsisCell text={record.dataUri} maxWidth={200} />
          </Space>
        ),
      },
      ...(compareEnabled
        ? ([
            {
              title: (
                <Tooltip title="准备对比评测用的 ONNX 真值。配了整理流水线时写入隔离 onnx/；未配置则直接沿用回放产物。">
                  ONNX 真值准备
                </Tooltip>
              ),
              width: 140,
              render: (_: unknown, record: ReplayCase) => normalizeLaneBadge(record),
            },
            {
              title: (
                <Tooltip title="板卡 lod_app 回放，产出检测结果（Pred）">
                  HBM 回放
                </Tooltip>
              ),
              width: 130,
              render: (_: unknown, record: ReplayCase) => {
                const percent = boardProgressPercent(record);
                return (
                  <Space direction="vertical" size={0}>
                    {laneBadge(record.hbmStatus)}
                    {record.hbmBoard || percent > 0 ? (
                      <Text type="secondary">{percent}%</Text>
                    ) : null}
                  </Space>
                );
              },
            },
            {
              title: (
                <Tooltip title="用 ONNX 真值和 HBM 检测结果计算 F1 / Precision / Recall">
                  对比评测
                </Tooltip>
              ),
              width: 120,
              render: (_: unknown, record: ReplayCase) => laneBadge(record.evalStatus),
            },
            {
              title: '评测报告',
              width: 150,
              ellipsis: true,
              render: (_: unknown, record: ReplayCase) => {
                const canRetryEval =
                  record.evalStatus === 'SUCCEEDED' ||
                  record.evalStatus === 'FAILED' ||
                  record.evalStatus === 'SKIPPED';
                if (record.evalStatus !== 'SUCCEEDED') {
                  return (
                    <Space direction="vertical" size={0}>
                      <Text type="secondary">
                        {record.evalStatus ? COMPARE_LANE_TEXT[record.evalStatus] : '-'}
                      </Text>
                      {canRetryEval ? (
                        <Button
                          type="link"
                          size="small"
                          style={{ paddingInline: 0 }}
                          loading={retryingEvalCaseId === record.id}
                          onClick={(event) => retryEval(record, event)}
                        >
                          重跑评测
                        </Button>
                      ) : null}
                    </Space>
                  );
                }
                const entry = evalReports[record.id];
                const f1 = entry?.status === 'ready' ? formatEvalRatio(entry.report.micro?.f1) : null;
                const label =
                  entry?.status === 'loading' ? '加载指标…' : f1 ? `查看报告 · ${f1}` : '查看报告';
                return (
                  <Space direction="vertical" size={0}>
                    <Button
                      type="link"
                      size="small"
                      style={{ paddingInline: 0 }}
                      onClick={(event) => openEvalReport(record, event)}
                    >
                      {label}
                    </Button>
                    <Button
                      type="link"
                      size="small"
                      style={{ paddingInline: 0 }}
                      loading={retryingEvalCaseId === record.id}
                      onClick={(event) => retryEval(record, event)}
                    >
                      重跑评测
                    </Button>
                  </Space>
                );
              },
            },
            {
              title: '比对产物',
              width: 120,
              render: (_: unknown, record: ReplayCase) => (
                <Space direction="vertical" size={0}>
                  <Button
                    type="link"
                    size="small"
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      void openCompareModal(record.id);
                    }}
                  >
                    onnx/hbm/eval
                  </Button>
                  <Button
                    type="link"
                    size="small"
                    icon={<PlayCircleOutlined />}
                    onClick={(event) => openCompareVideo(record, event)}
                  >
                    同步对比
                  </Button>
                </Space>
              ),
            },
          ] as ColumnsType<ReplayCase>)
        : []),
      {
        title: '执行结果',
        width: 230,
        render: (_, record) => {
          const meta = deriveOnnxCaseDisplay(task?.status ?? 'QUEUED', record);
          return (
            <div className="onnx-case-result-cell">
              <OnnxStatusBadge text={meta.text} tone={meta.tone} pulse={meta.active} />
              <Progress
                className={`onnx-progress--${meta.tone}${meta.active ? ' onnx-progress--active' : ''}`}
                percent={meta.progress}
                size="small"
                showInfo={false}
                strokeColor={ONNX_PROGRESS_STROKE[meta.tone] ?? ONNX_PROGRESS_STROKE.running}
                status={meta.tone === 'danger' ? 'exception' : meta.active ? 'active' : meta.tone === 'success' ? 'success' : 'normal'}
              />
            </div>
          );
        },
      },
      {
        title: '产物',
        width: 190,
        render: (_, record) => {
          if (record.artifactsArchivedAt) {
            return (
              <Text type="secondary" title={`归档于 ${formatDatetime(record.artifactsArchivedAt)}`}>
                已归档清理
              </Text>
            );
          }
          const linkFor = (uri: string, label: string) =>
            isBosArtifactUri(uri) ? (
              <a href={buildArtifactDownloadUrl(uri)}>{label}</a>
            ) : (
              <a href={uri} target="_blank" rel="noreferrer">
                {label}
              </a>
            );
          return (
            <Space wrap>
              {record.videoUri && linkFor(record.videoUri, '视频')}
              {record.mcapUri && linkFor(record.mcapUri, 'MCAP')}
              {record.metricsUri && linkFor(record.metricsUri, '指标')}
              {(record.videoUri ||
                record.mcapUri ||
                record.metricsUri ||
                record.status === 'SUCCEEDED' ||
                record.pipelineInstanceId) && (
                <Button
                  type="link"
                  size="small"
                  htmlType="button"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    openArtifactModal(record.id);
                  }}
                >
                  文件树
                </Button>
              )}
              {!record.videoUri &&
                !record.mcapUri &&
                !record.metricsUri &&
                record.status !== 'SUCCEEDED' &&
                !record.pipelineInstanceId && <Text type="secondary">暂无</Text>}
            </Space>
          );
        },
      },
      {
        title: '人工判断',
        width: 300,
        render: (_, record) => {
          const canJudge =
            record.status === 'SUCCEEDED' ||
            Boolean(record.verdict);
          if (record.verdict) {
            return (
              <div className="onnx-case-verdict-cell">
                <OnnxStatusBadge
                  text={ONNX_VERDICT_META[record.verdict].text}
                  tone={ONNX_VERDICT_META[record.verdict].tone}
                />
                <Text ellipsis={{ tooltip: record.verdictComment || '无备注' }} type={record.verdictComment ? undefined : 'secondary'}>
                  {record.verdictComment || '无备注'}
                </Text>
                <Button size="small" type="link" disabled={!canJudge} onClick={() => openVerdictModal(record)}>
                  修改
                </Button>
              </div>
            );
          }
          return (
            <Button
              size="small"
              type="primary"
              disabled={!canJudge}
              onClick={() => openVerdictModal(record)}
            >
              提交判断
            </Button>
          );
        },
      },
      {
        title: '操作',
        width: 100,
        fixed: 'right',
        render: (_, record) => {
          const mockStub = Boolean(record.pipelineInstanceId?.startsWith('mock-'));
          const compareFailed =
            record.evalStatus === 'FAILED' ||
            record.onnxNormalizeStatus === 'FAILED' ||
            record.hbmStatus === 'FAILED';
          const terminalCase = record.status === 'SUCCEEDED'
            || record.status === 'FAILED'
            || record.status === 'CANCELLED';
          if (!terminalCase && !mockStub && !compareFailed) {
            return <Text type="secondary">-</Text>;
          }
          return (
            <Button
              type="link"
              size="small"
              icon={<RedoOutlined />}
              loading={retryingCaseId === record.id}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                refreshCase(record);
              }}
            >
              重刷
            </Button>
          );
        },
      },
    ],
    [
      compareEnabled,
      evalReports,
      openArtifactModal,
      openCompareModal,
      openCompareVideo,
      openEvalReport,
      openVerdictModal,
      refreshCase,
      retryEval,
      retryingCaseId,
      retryingEvalCaseId,
      task,
    ],
  );

  if (loading) {
    return (
      <div className="onnx-replay-center-state">
        <Spin size="large" />
      </div>
    );
  }

  if (error && !task) {
    return (
      <Result
        status="error"
        title="任务详情加载失败"
        subTitle={error}
        extra={
          <Space>
            <Button onClick={() => navigate('/sim/onnx-replay/tasks')}>返回列表</Button>
            <Button type="primary" onClick={() => void load()}>
              重试
            </Button>
          </Space>
        }
      />
    );
  }

  if (!task) return <Empty description="任务不存在" />;

  const statusMeta = ONNX_TASK_STATUS_META[task.status];
  const terminal = ONNX_TERMINAL_TASK_STATUSES.has(task.status);
  const caseCounts = deriveOnnxTaskCaseCounts(task);
  const serialMode = task.serialExecution !== false;
  const configPath = modelExecution?.configPath || task.configPath;
  const artifactName = modelExecution?.modelArtifactName;
  const artifactUri = modelExecution?.modelArtifactUri;
  const copyModelField = async (label: string, value?: string | null) => {
    if (value && await copyTextToClipboard(value)) {
      message.success(`${label}已复制`);
    }
  };

  return (
    <div className="page-stack onnx-replay-page">
      <PageBreadcrumb
        items={[
          { title: '模型回灌与评测', path: '/sim/onnx-replay' },
          { title: '回灌任务', path: '/sim/onnx-replay/tasks' },
          { title: task.name },
        ]}
      />
      <ReplayPageHeader
        eyebrow="Replay Task Detail"
        title={task.name}
        actions={<Space wrap>
          <Button
            icon={<ArrowLeftOutlined />}
            onClick={() => navigate('/sim/onnx-replay/tasks')}
          >
            返回列表
          </Button>
          <Button icon={<ReloadOutlined spin={refreshing} />} onClick={() => void load(true)}>
            刷新
          </Button>
          {terminal && (
            <Button
              type="primary"
              icon={<RedoOutlined />}
              loading={retryingTask}
              onClick={refreshTask}
            >
              重刷
            </Button>
          )}
          {!terminal && (
            <Button
              danger
              loading={cancelling}
              icon={<CloseCircleOutlined />}
              onClick={cancelTask}
            >
              取消任务
            </Button>
          )}
          {task.batchId && (
            <Button
              danger
              type="primary"
              loading={cancellingBatch}
              icon={<CloseCircleOutlined />}
              onClick={cancelBatch}
            >
              停止任务组
            </Button>
          )}
        </Space>}
      />

      <div className="onnx-task-summary-bar onnx-task-summary-bar--plain">
        <div className="onnx-task-summary-bar__body">
          <div style={{ marginBottom: 14 }}><Text strong>模型信息</Text></div>
          <div className="onnx-task-summary-grid">
            <div>
              <div className="onnx-task-summary-item__label">模型类型</div>
              <div className="onnx-task-summary-item__value">{modelExecution?.modelType || task.runMode || '-'}</div>
            </div>
            <div>
              <div className="onnx-task-summary-item__label">版本号</div>
              <div className="onnx-task-summary-item__value" title={modelExecution?.modelVersion}>{modelExecution?.modelVersion || task.modelName || '-'}</div>
            </div>
            <div>
              <div className="onnx-task-summary-item__label">配置 YAML</div>
              <div className="onnx-task-summary-item__value onnx-task-summary-item__copyable">
                <Tooltip title={configPath || '无配置文件'}><span>{configPath || '无配置文件'}</span></Tooltip>
                {configPath && <Button type="text" size="small" icon={<CopyOutlined />} onClick={() => void copyModelField('配置 YAML', configPath)} />}
              </div>
            </div>
            <div>
              <div className="onnx-task-summary-item__label">模型产物</div>
              <div className="onnx-task-summary-item__value onnx-task-summary-item__copyable">
                <Tooltip title={artifactName || '-'}><span>{artifactName || '-'}</span></Tooltip>
                {artifactName && <Button type="text" size="small" icon={<CopyOutlined />} onClick={() => void copyModelField('模型产物', artifactName)} />}
              </div>
            </div>
            <div>
              <div className="onnx-task-summary-item__label">模型产物地址</div>
              <div className="onnx-task-summary-item__value onnx-task-summary-item__copyable">
                <Tooltip title={artifactUri || '-'}><span>{artifactUri || '-'}</span></Tooltip>
                {artifactUri && <Button type="text" size="small" icon={<CopyOutlined />} onClick={() => void copyModelField('模型产物地址', artifactUri)} />}
              </div>
            </div>
            <div>
              <div className="onnx-task-summary-item__label">模型产物 MD5</div>
              <div className="onnx-task-summary-item__value">{modelExecution?.modelContentMd5 || '-'}</div>
            </div>
          </div>
        </div>
      </div>

      {compareEnabled ? (
        <TaskEvalSummaryCard cases={sortedCases} evalReports={evalReports} />
      ) : null}

      <Card className={`onnx-replay-section-card onnx-task-execution-card onnx-task-execution-card--${statusMeta.tone}`} title="任务执行">
        <Row gutter={[24, 12]}>
          <Col xs={24} md={12} xl={10}>
            <div className="onnx-task-summary-item__label">任务 ID</div>
            <div className="onnx-task-summary-item__value">{task.id}</div>
          </Col>
          <Col xs={24} md={12} xl={10}>
            <div className="onnx-task-summary-item__label">批次 ID</div>
            <div className="onnx-task-summary-item__value">
              {task.batchId ? (
                <Space size={6}>
                  <Button type="link" size="small" style={{ padding: 0 }} onClick={() => navigate(`/sim/onnx-replay/tasks?batchId=${encodeURIComponent(task.batchId!)}`)}>
                    {task.batchId}
                  </Button>
                  <Tooltip title="复制批次 ID">
                    <Button
                      type="text"
                      size="small"
                      icon={<CopyOutlined />}
                      aria-label="复制批次 ID"
                      onClick={async () => {
                        await navigator.clipboard.writeText(task.batchId!);
                        message.success('批次 ID 已复制');
                      }}
                    />
                  </Tooltip>
                </Space>
              ) : '-'}
            </div>
          </Col>
        </Row>
        <Space align="center" wrap style={{ marginTop: 14 }}>
          <OnnxStatusBadge text={statusMeta.text} tone={statusMeta.tone} pulse={task.status === 'RUNNING'} />
          {task.serialExecution !== false && <OnnxStatusBadge text="串行提交" tone="muted" />}
          {compareEnabled && <OnnxStatusBadge text="联合任务" tone="running" />}
          <OnnxStatusBadge text={modelExecution?.modelType || task.runMode || '-'} tone="muted" />
        </Space>
        <div style={{ marginTop: 12 }}>
          <Text type="secondary">
            执行进度 · 创建于 {formatDatetime(task.createdAt)}
            {caseCounts.total > 0
              ? ` · 成功 ${caseCounts.succeeded} · 失败 ${caseCounts.failed}${caseCounts.cancelled > 0 ? ` · 取消 ${caseCounts.cancelled}` : ''}`
              : ''}
            {serialMode && caseCounts.total > 0 && !terminal
              ? ` · 已完成 ${caseCounts.completed}/${caseCounts.total}${caseCounts.active > 0 ? ` · 执行中 ${caseCounts.active}` : ''} · Pending ${caseCounts.pending}`
              : ''}
          </Text>
        </div>
        {(() => {
          const split = deriveOnnxTaskProgressSplit(task);
          const running = task.status === 'RUNNING' || task.status === 'QUEUED';
          const tone = caseCounts.failed > 0 && caseCounts.succeeded > 0 ? 'warning' : statusMeta.tone;
          return (
            <Progress
              className={`onnx-progress--${tone}${running ? ' onnx-progress--active' : ''}`}
              percent={split.percent}
              status={caseCounts.failed > 0 && caseCounts.succeeded === 0 ? 'exception' : running ? 'active' : undefined}
              success={{ percent: split.successPercent, strokeColor: 'var(--onnx-success, #00b42a)' }}
              strokeColor={caseCounts.failed > 0 ? 'var(--onnx-danger, #f53f3f)' : undefined}
              format={() => split.label}
              style={{ marginTop: 6 }}
            />
          );
        })()}
      </Card>

      <Card
        className="table-card onnx-replay-section-card"
        title={`Case 执行结果${sortedCases.length ? ` · ${sortedCases.length}` : ''}`}
      >
        <Table<ReplayCase>
          className="scrollable-data-table onnx-case-results-table"
          rowKey="id"
          tableLayout="fixed"
          columns={columns}
          dataSource={sortedCases}
          scroll={{ x: compareEnabled ? 1680 : 1200 }}
          expandable={
            compareEnabled
              ? {
                  expandedRowKeys: expandedHbmKeys,
                  onExpandedRowsChange: (keys) => setExpandedHbmKeys(keys.map(String)),
                  rowExpandable: () => true,
                  expandedRowRender: (record) => (
                    <div className="compare-hbm-expand">
                      <div className="compare-hbm-expand__title">HBM 板卡进度</div>
                      <HbmBoardProgressCell record={record} />
                    </div>
                  ),
                }
              : undefined
          }
          onRow={(record) => ({
            onClick: () => setSelectedCaseId(record.id),
          })}
          pagination={{
            current: casePage,
            pageSize: casePageSize,
            total: sortedCases.length,
            showSizeChanger: true,
            pageSizeOptions: CASE_PAGE_SIZE_OPTIONS,
            showTotal: (count) => `共 ${count} 条`,
            onChange: (nextPage, nextPageSize) => {
              if (nextPageSize !== casePageSize) {
                setCasePage(1);
                setCasePageSize(nextPageSize);
                return;
              }
              setCasePage(nextPage);
            },
          }}
          locale={{ emptyText: <Empty description="暂无 Case 数据" /> }}
        />
      </Card>

      <Card
        className="onnx-replay-section-card"
        title={`产物工作区${selectedCase ? ` · ${selectedCase.issueId}` : ''}`}
        extra={
          compareEnabled && selectedCase ? (
            <Button
              type="primary"
              icon={<PlayCircleOutlined />}
              onClick={() => openCompareVideo(selectedCase)}
            >
              同步对比播放
            </Button>
          ) : null
        }
      >
        {compareEnabled ? (
          <Tabs
            defaultActiveKey="onnx"
            items={[
              {
                key: 'onnx',
                label: 'ONNX 产物',
                children: <ReplayArtifactBrowser replayCase={selectedCase} />,
              },
              {
                key: 'hbm',
                label: 'HBM 产物',
                children: (
                  <ReplayArtifactBrowser
                    replayCase={selectedCase}
                    loadTree={loadHbmCompareTree}
                    expandMode="none"
                    emptyDescription="板卡尚未回传产物。可视化（lod.mp4 / 帧图）在「可视化」里，json 在「板卡回传」里。"
                  />
                ),
              },
            ]}
          />
        ) : (
          <ReplayArtifactBrowser replayCase={selectedCase} />
        )}
      </Card>

      <Modal
        className="onnx-artifact-tree-modal"
        title={`产物文件树${selectedCase ? ` · ${selectedCase.issueId}` : ''}`}
        open={artifactModalOpen}
        onCancel={() => setArtifactModalOpen(false)}
        footer={null}
        width="min(1440px, 96vw)"
        centered
        destroyOnHidden
        styles={{
          body: {
            paddingTop: 12,
            maxHeight: 'calc(100vh - 96px)',
            overflow: 'hidden',
          },
        }}
      >
        {artifactModalOpen ? <ReplayArtifactBrowser replayCase={selectedCase} /> : null}
      </Modal>

      <CompareSyncedVideoModal
        replayCase={compareVideoCase}
        open={Boolean(compareVideoCase)}
        onClose={() => setCompareVideoCase(undefined)}
      />

      <Modal
        title={`评测报告${reportCase ? ` · ${reportCase.issueId}` : ''}`}
        open={Boolean(reportCase)}
        onCancel={() => setReportCase(undefined)}
        footer={null}
        width="min(1100px, 96vw)"
        centered
        destroyOnHidden
      >
        <HbmEvalReportPanel replayCase={reportCase} />
      </Modal>

      <Modal
        title={`比对产物${selectedCase ? ` · ${selectedCase.issueId}` : ''}`}
        open={compareModalOpen}
        onCancel={() => setCompareModalOpen(false)}
        footer={null}
        width="min(1280px, 96vw)"
        destroyOnHidden
      >
        {compareLoading ? (
          <Spin />
        ) : (
          <Row gutter={16}>
            {(
              [
                ['onnx / GT', compareView?.onnx, compareView?.compareOnnxPrefix],
                ['hbm / Pred', compareView?.hbm, compareView?.compareHbmPrefix],
                ['eval', compareView?.eval, compareView?.compareEvalPrefix],
              ] as const
            ).map(([title, tree, prefix]) => (
              <Col span={8} key={title}>
                <Card size="small" title={title}>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {prefix || '未分配前缀'}
                  </Text>
                  {tree && tree.length > 0 ? (
                    <Tree defaultExpandAll treeData={artifactTreeData(tree)} />
                  ) : (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无文件" />
                  )}
                </Card>
              </Col>
            ))}
          </Row>
        )}
      </Modal>

      <Modal
        title={`${verdictCase?.verdict ? '修改判断' : '提交判断'} · ${verdictCase?.issueId ?? ''}`}
        open={Boolean(verdictCase)}
        confirmLoading={submitting}
        okText="保存"
        destroyOnHidden
        onOk={() => void submitVerdict()}
        onCancel={() => {
          setVerdictCase(undefined);
          form.resetFields();
        }}
      >
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item
            name="verdict"
            label="判断结论"
            rules={[{ required: true, message: '请选择判断结论' }]}
          >
            <Select
              options={Object.entries(ONNX_VERDICT_META).map(([value, meta]) => ({
                value,
                label: meta.text,
              }))}
            />
          </Form.Item>
          <Form.Item
            name="comment"
            label="备注"
            rules={[{ required: true, whitespace: true, message: '请填写判断依据' }]}
          >
            <Input.TextArea
              rows={4}
              maxLength={1000}
              showCount
              placeholder="说明判断依据或异常现象"
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
