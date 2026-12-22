import { ArrowLeftOutlined, CopyOutlined, ReloadOutlined } from '@ant-design/icons';
import {
  App,
  Button,
  Card,
  Empty,
  Modal,
  Progress,
  Space,
  Spin,
  Table,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useCallback, useEffect, useMemo, useState, type MouseEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { fetchHbmModel, fetchReplayModelExecutionDetail } from '../../api/onnxReplay';
import {
  cancelHbmReplayTask,
  fetchHbmCompareArtifacts,
  fetchHbmReplayTask,
  refreshHbmReplayCase,
  refreshHbmReplayTask,
} from '../../api/hbmReplay';
import HbmBoardProgressCell from '../../components/hbmReplay/HbmBoardProgressCell';
import OnnxStatusBadge from '../../components/OnnxStatusBadge';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import ReplayRefreshConfirmContent from '../../components/ReplayRefreshConfirmContent';
import ReplayPageHeader from '../../components/ReplayPageHeader';
import ReplayArtifactBrowser from '../../components/ReplayArtifactBrowser';
import TableEllipsisCell, { formatDatetime } from '../../components/TableEllipsisCell';
import { ONNX_REPLAY_PATH } from '../../constants/simulation';
import type {
  ArtifactNode,
  HbmModel,
  ReplayCase,
  ReplayTask,
  ReplayModelExecutionDetail,
} from '../../types/onnxReplay';
import {
  createHbmFalseFailGate,
  deriveHbmTaskCounts,
  deriveHbmTaskProgressSplit,
  fileNameFromUri,
  presentHbmTask,
  shouldKeepPollingHbm,
} from '../../utils/hbmReplayDisplay';
import {
  ONNX_TASK_STATUS_META,
  ONNX_TERMINAL_TASK_STATUSES,
  formatOnnxDuration,
} from '../../utils/onnxReplayDisplay';
import { copyTextToClipboard } from '../../utils/clipboard';

const { Text } = Typography;

export default function HbmReplayTaskDetailPage() {
  const { taskId } = useParams<{ taskId: string }>();
  const navigate = useNavigate();
  const { message, modal } = App.useApp();
  const [task, setTask] = useState<ReplayTask>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [selectedCaseId, setSelectedCaseId] = useState<string>();
  const [artifactModalOpen, setArtifactModalOpen] = useState(false);
  const [modelExecution, setModelExecution] = useState<ReplayModelExecutionDetail>();
  const [hbmModel, setHbmModel] = useState<HbmModel>();
  const falseFailGate = useMemo(() => createHbmFalseFailGate(), [taskId]);

  const load = useCallback(async () => {
    if (!taskId) return;
    setLoading(true);
    setError(null);
    try {
      const next = presentHbmTask(await fetchHbmReplayTask(taskId), falseFailGate);
      setTask(next);
      setModelExecution(await fetchReplayModelExecutionDetail(taskId).catch(() => undefined));
      setSelectedCaseId((current) => {
        if (current && next.cases?.some((item) => item.id === current)) {
          return current;
        }
        return next.cases?.[0]?.id;
      });
      if (next.hbmModelId) {
        try {
          setHbmModel(await fetchHbmModel(next.hbmModelId));
        } catch {
          setHbmModel(undefined);
        }
      } else {
        setHbmModel(undefined);
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [falseFailGate, taskId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!taskId || !shouldKeepPollingHbm(task)) {
      return;
    }
    const timer = window.setInterval(() => {
      void fetchHbmReplayTask(taskId)
        .then((next) => {
          setTask(presentHbmTask(next, falseFailGate));
          setSelectedCaseId((current) => {
            if (current && next.cases?.some((item) => item.id === current)) {
              return current;
            }
            return next.cases?.[0]?.id;
          });
        })
        .catch(() => undefined);
    }, 5_000);
    return () => window.clearInterval(timer);
  }, [falseFailGate, task, taskId]);


  const loadHbmTree = useCallback(async (caseId: string) => {
    const view = await fetchHbmCompareArtifacts(caseId);
    return (view.hbm ?? []) as ArtifactNode[];
  }, []);

  const openArtifacts = useCallback((record: ReplayCase, event?: MouseEvent) => {
    event?.stopPropagation();
    setSelectedCaseId(record.id);
    setArtifactModalOpen(true);
  }, []);


  const selectedCase = useMemo(
    () => task?.cases?.find((item) => item.id === selectedCaseId),
    [selectedCaseId, task],
  );
  const caseCounts = useMemo(() => (task ? deriveHbmTaskCounts(task) : null), [task]);
  const progressSplit = useMemo(() => (task ? deriveHbmTaskProgressSplit(task) : null), [task]);
  const boardIps = useMemo(() => {
    const ips = (task?.cases ?? [])
      .map((item) => item.hbmBoard?.masterIp)
      .filter((ip): ip is string => Boolean(ip));
    return [...new Set(ips)];
  }, [task]);
  const shadowTaskId = useMemo(() => {
    const match = (task?.cases ?? []).find((item) => item.hbmSimTaskId || item.hbmBoard?.simTaskId);
    return match?.hbmSimTaskId ?? match?.hbmBoard?.simTaskId ?? null;
  }, [task]);

  const columns: ColumnsType<ReplayCase> = useMemo(
    () => [
      {
        title: 'Issue / Bag',
        width: 240,
        ellipsis: true,
        render: (_, record) => (
          <Space direction="vertical" size={0} style={{ width: '100%', minWidth: 0 }}>
            <TableEllipsisCell text={record.issueId} />
            <TableEllipsisCell text={record.issueTitle} />
            <Text type="secondary">bag {record.dataAssetId}</Text>
          </Space>
        ),
      },
      {
        title: '板卡进度',
        width: 220,
        render: (_, record) => <HbmBoardProgressCell record={record} />,
      },
      {
        title: 'hbm 产物',
        width: 120,
        render: (_, record) => (
          <Button type="link" size="small" onClick={(event) => openArtifacts(record, event)}>
            查看产物
          </Button>
        ),
      },
      {
        title: '操作',
        width: 140,
        render: (_, record) => (
          <Space>
            {(record.hbmStatus === 'READY'
              || record.hbmStatus === 'SUCCEEDED'
              || record.hbmStatus === 'FAILED'
              || record.hbmStatus === 'CANCELLED'
              || record.status === 'SUCCEEDED'
              || record.status === 'FAILED'
              || record.status === 'CANCELLED') && (
              <Button
                type="link"
                size="small"
                onClick={() => {
                  modal.confirm({
                    title: '重刷该 HBM Case？',
                    content: (
                      <ReplayRefreshConfirmContent
                        description="将清空当前执行结果并重新调度板卡 lod_app。"
                        showOverwriteWarning={
                          record.hbmStatus === 'SUCCEEDED' || record.status === 'SUCCEEDED'
                        }
                      />
                    ),
                    onOk: async () => {
                      await refreshHbmReplayCase(record.id);
                      message.success('HBM Case 已进入重刷队列');
                      await load();
                    },
                  });
                }}
              >
                重刷
              </Button>
            )}
          </Space>
        ),
      },
    ],
    [load, message, modal, openArtifacts],
  );

  if (loading && !task) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: 80 }}>
        <Spin size="large" />
      </div>
    );
  }
  if (error || !task) {
    return <Empty description={error || '任务不存在'} />;
  }

  const running = task.status === 'RUNNING' || task.status === 'QUEUED';
  const statusMeta = ONNX_TASK_STATUS_META[task.status];
  const configPath = modelExecution?.configPath || task.configPath;
  const artifactName = modelExecution?.modelArtifactName || fileNameFromUri(hbmModel?.modelUri);
  const artifactUri = modelExecution?.modelArtifactUri || hbmModel?.modelUri;
  const modelSummaryItems = [
    { label: '模型类型', value: modelExecution?.modelType },
    { label: '版本号', value: modelExecution?.modelVersion || hbmModel?.version },
    { label: '配置 YAML', value: configPath || '无 YAML 配置', copyValue: configPath },
    { label: '模型产物', value: artifactName, copyValue: artifactName },
    { label: '模型产物地址', value: artifactUri, copyValue: artifactUri },
    { label: '模型产物 MD5', value: modelExecution?.modelContentMd5 },
    { label: 'HBM 配置 JSON', value: hbmModel?.configUri, copyValue: hbmModel?.configUri },
    { label: 'lod_app', value: hbmModel?.lodAppUri, copyValue: hbmModel?.lodAppUri },
    { label: 'lod_app 版本', value: hbmModel?.lodAppVersion },
    { label: 'Bundle SHA256', value: hbmModel?.bundleSha256, copyValue: hbmModel?.bundleSha256 },
  ];

  const copyModelField = async (label: string, value: string) => {
    if (await copyTextToClipboard(value)) message.success(`${label}已复制`);
  };

  return (
    <div className="page-stack onnx-replay-page">
      <PageBreadcrumb
        items={[
          { title: '模型回灌与评测', path: ONNX_REPLAY_PATH },
          { title: '单回灌任务', path: '/sim/onnx-replay/tasks?category=single' },
          { title: task.name },
        ]}
      />
      <ReplayPageHeader
        eyebrow="Replay Task Detail"
        title={task.name}
        actions={<Space wrap>
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/sim/onnx-replay/tasks?category=single')}>
            返回列表
          </Button>
          <Button icon={<ReloadOutlined />} onClick={() => void load()}>
            刷新
          </Button>
          {ONNX_TERMINAL_TASK_STATUSES.has(task.status) && (
            <Button
              loading={retrying}
              onClick={() => {
                modal.confirm({
                  title: '重刷该 HBM 任务？',
                  content: (
                    <ReplayRefreshConfirmContent
                      description="将清空全部 Case 当前执行结果并重新调度板卡 lod_app。"
                      showOverwriteWarning={task.status === 'SUCCEEDED'}
                    />
                  ),
                  onOk: async () => {
                    setRetrying(true);
                    try {
                      await refreshHbmReplayTask(task.id);
                      message.success('HBM 任务已进入重刷队列');
                      await load();
                    } finally {
                      setRetrying(false);
                    }
                  },
                });
              }}
            >
              重刷
            </Button>
          )}
          {!ONNX_TERMINAL_TASK_STATUSES.has(task.status) && (
            <Button
              danger
              loading={cancelling}
              onClick={() => {
                modal.confirm({
                  title: '取消 HBM 任务？',
                  content: '将停止板卡 lod_app 影子任务，不触及 ONNX 流水线。',
                  okButtonProps: { danger: true },
                  onOk: async () => {
                    setCancelling(true);
                    try {
                      await cancelHbmReplayTask(task.id);
                      message.success('已取消');
                      await load();
                    } finally {
                      setCancelling(false);
                    }
                  },
                });
              }}
            >
              取消任务
            </Button>
          )}
        </Space>}
      />

      <div className="onnx-task-summary-bar onnx-task-summary-bar--plain">
        <div className="onnx-task-summary-bar__body">
          <div className="onnx-task-summary-grid">
            {modelSummaryItems.map(({ label, value, copyValue }) => (
              <div key={label}>
                <div className="onnx-task-summary-item__label">{label}</div>
                <div className={`onnx-task-summary-item__value${copyValue ? ' onnx-task-summary-item__copyable' : ''}`}>
                  {copyValue ? (
                    <>
                      <Tooltip title={value}><span>{value}</span></Tooltip>
                      <Button
                        type="text"
                        size="small"
                        aria-label={`复制${label}`}
                        icon={<CopyOutlined />}
                        onClick={() => void copyModelField(label, copyValue)}
                      />
                    </>
                  ) : value || '-'}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <Card className={`onnx-replay-section-card onnx-task-execution-card onnx-task-execution-card--${statusMeta.tone}`} title="任务执行">
        <div className="onnx-task-summary-bar__body">
          <div className="onnx-task-summary-grid">
            <div>
              <div className="onnx-task-summary-item__label">任务 ID</div>
              <div className="onnx-task-summary-item__value">{task.id}</div>
            </div>
            <div>
              <div className="onnx-task-summary-item__label">状态</div>
              <OnnxStatusBadge text={statusMeta.text} tone={statusMeta.tone} pulse={running} />
            </div>
            <div>
              <div className="onnx-task-summary-item__label">批次 ID</div>
              <div className="onnx-task-summary-item__value">{task.batchId || '-'}</div>
            </div>
            <div>
              <div className="onnx-task-summary-item__label">板卡 UDF 缓存</div>
              <div className="onnx-task-summary-item__value">
                {task.clearBoardUdfCache ? '发起时清理后下发' : '复用已有缓存'}
              </div>
            </div>
            <div>
              <div className="onnx-task-summary-item__label">影子任务 / 板卡</div>
              <div className="onnx-task-summary-item__value">
                {shadowTaskId != null ? `#${shadowTaskId}` : '-'}
                {boardIps.length ? ` · ${boardIps.join(', ')}` : ''}
              </div>
            </div>
            <div>
              <div className="onnx-task-summary-item__label">Case / 就绪</div>
              <div className="onnx-task-summary-item__value">
                {caseCounts ? `${caseCounts.total} / ${caseCounts.ready}` : '0 / 0'}
              </div>
            </div>
            <div>
              <div className="onnx-task-summary-item__label">已运行时长</div>
              <div className="onnx-task-summary-item__value">
                {formatOnnxDuration(task.createdAt, task.updatedAt)}
              </div>
            </div>
          </div>
          <div style={{ marginTop: 14 }}>
            <Text type="secondary">
              执行进度 · 创建于 {formatDatetime(task.createdAt)}
              {caseCounts && caseCounts.total > 0
                ? ` · 成功 ${caseCounts.ready} · 失败 ${caseCounts.failed}${
                    caseCounts.cancelled > 0 ? ` · 取消 ${caseCounts.cancelled}` : ''
                  }${caseCounts.running > 0 ? ` · 执行中 ${caseCounts.running}` : ''}`
                : ''}
            </Text>
            {progressSplit ? (
              <Progress
                className={`onnx-progress--${
                  caseCounts && caseCounts.failed > 0 && caseCounts.ready > 0
                    ? 'warning'
                    : statusMeta.tone
                }${running ? ' onnx-progress--active' : ''}`}
                percent={progressSplit.percent}
                status={
                  caseCounts && caseCounts.failed > 0 && caseCounts.ready === 0
                    ? 'exception'
                    : running
                      ? 'active'
                      : undefined
                }
                success={{
                  percent: progressSplit.successPercent,
                  strokeColor: 'var(--onnx-success, #00b42a)',
                }}
                strokeColor={
                  caseCounts && caseCounts.failed > 0 ? 'var(--onnx-danger, #f53f3f)' : undefined
                }
                format={() => progressSplit.label}
                style={{ marginTop: 6 }}
              />
            ) : null}
          </div>
        </div>
      </Card>

      <Card className="table-card onnx-replay-section-card" title={`Case 执行结果 · ${task.cases?.length ?? 0}`}>
        <Table<ReplayCase>
          rowKey="id"
          tableLayout="fixed"
          scroll={{ x: 1200 }}
          columns={columns}
          dataSource={task.cases ?? []}
          rowSelection={{
            type: 'radio',
            columnWidth: 48,
            selectedRowKeys: selectedCaseId ? [selectedCaseId] : [],
            onChange: (keys) => setSelectedCaseId(String(keys[0] ?? '')),
          }}
          onRow={(record) => ({
            onClick: () => setSelectedCaseId(record.id),
          })}
          pagination={{
            pageSize: 20,
            showSizeChanger: true,
            pageSizeOptions: [10, 20, 50, 100],
            showTotal: (count) => `共 ${count} 条`,
          }}
        />
      </Card>

      <Card
        className="onnx-replay-section-card"
        title={`HBM 产物${selectedCase ? ` · ${selectedCase.issueId}` : ''}`}
        style={{ marginTop: 12 }}
      >
        <ReplayArtifactBrowser
          replayCase={selectedCase}
          loadTree={loadHbmTree}
          expandMode="none"
          emptyDescription="板卡尚未回传产物。有可视化时这里会先出现「可视化」（lod.mp4 / 帧图），json 在「板卡回传」里，默认全部闭合。"
        />
      </Card>

      <Modal
        className="onnx-artifact-tree-modal"
        title={`HBM 产物${selectedCase ? ` · ${selectedCase.issueId}` : ''}`}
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
        {artifactModalOpen ? (
          <ReplayArtifactBrowser
            replayCase={selectedCase}
            loadTree={loadHbmTree}
            expandMode="none"
            emptyDescription="板卡尚未回传产物。有可视化时这里会先出现「可视化」（lod.mp4 / 帧图），json 在「板卡回传」里，默认全部闭合。"
          />
        ) : null}
      </Modal>

    </div>
  );
}
