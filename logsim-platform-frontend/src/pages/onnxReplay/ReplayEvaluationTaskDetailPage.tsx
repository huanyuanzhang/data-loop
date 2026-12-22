import { ArrowLeftOutlined, CloseCircleOutlined, CopyOutlined, RedoOutlined, ReloadOutlined } from '@ant-design/icons';
import { App, Button, Card, Col, Empty, Modal, Progress, Row, Space, Spin, Table, Tabs, Tooltip, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { cancelReplayEvaluationTask, fetchReplayEvaluationCaseArtifacts, fetchReplayEvaluationTask, retryReplayEvaluationTask } from '../../api/onnxReplay';
import OnnxStatusBadge from '../../components/OnnxStatusBadge';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import ReplayArtifactBrowser from '../../components/ReplayArtifactBrowser';
import ReplayPageHeader from '../../components/ReplayPageHeader';
import { formatDatetime } from '../../components/TableEllipsisCell';
import type { ReplayCase, ReplayEvaluationCase, ReplayEvaluationModel, ReplayEvaluationTask, TaskStatus } from '../../types/onnxReplay';
import { ONNX_TASK_STATUS_META } from '../../utils/onnxReplayDisplay';

const { Text } = Typography;
const TERMINAL_STATUSES = new Set<TaskStatus>(['SUCCEEDED', 'FAILED', 'CANCELLED']);
type ArtifactLane = 'ONNX' | 'TARGET' | 'EVAL';
type ArtifactSelection = 'media' | 'video' | 'metrics';

export default function ReplayEvaluationTaskDetailPage() {
  const { message, modal } = App.useApp();
  const navigate = useNavigate();
  const { taskId = '' } = useParams();
  const [task, setTask] = useState<ReplayEvaluationTask>();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [selectedCaseId, setSelectedCaseId] = useState<string>();
  const [artifactView, setArtifactView] = useState<{
    record: ReplayEvaluationCase;
    lane: ArtifactLane;
    label: string;
    selection: ArtifactSelection;
  }>();

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      setTask(await fetchReplayEvaluationTask(taskId));
      if (manual) message.success('任务状态已刷新');
    } catch (error) {
      message.error(error instanceof Error ? error.message : '加载评测任务失败');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [message, taskId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!task || !['QUEUED', 'RUNNING'].includes(task.status)) return undefined;
    const timer = window.setInterval(() => void load(), 10_000);
    return () => window.clearInterval(timer);
  }, [load, task]);

  const targetLabel = task?.evaluationType === 'ONNX_HBM' ? 'HBM' : 'BC';
  const counts = useMemo(() => deriveEvaluationCounts(task?.cases ?? []), [task?.cases]);
  const statusMeta = task ? ONNX_TASK_STATUS_META[task.status] : ONNX_TASK_STATUS_META.QUEUED;
  const progressPercent = counts.total ? Math.round((counts.completed / counts.total) * 100) : 0;
  const selectedCase = task?.cases.find(item => item.id === selectedCaseId) ?? task?.cases[0];
  const columns: ColumnsType<ReplayEvaluationCase> = [
    { title: 'Bag', dataIndex: 'bagName', width: 300, ellipsis: true },
    {
      title: '三阶段进度', width: 540,
      render: (_, record) => <div className="replay-evaluation-case-progress">
        <CaseStageProgress record={record} targetLabel={targetLabel} />
        {record.errorMessage && <Text type="danger" className="replay-evaluation-case-progress__error">{record.errorMessage}</Text>}
      </div>,
    },
    {
      title: 'ONNX 产物',
      width: 240,
      render: (_, record) => <EvaluationArtifactActions
        uri={record.onnxResultBosUri}
        available={record.onnxStatus === 'SUCCEEDED'}
        onOpen={(selection) => setArtifactView({ record, lane: 'ONNX', label: 'ONNX', selection })}
      />,
    },
    {
      title: `${targetLabel} 产物`,
      width: 240,
      render: (_, record) => <EvaluationArtifactActions
        uri={record.targetResultBosUri}
        available={record.targetStatus === 'SUCCEEDED'}
        onOpen={(selection) => setArtifactView({ record, lane: 'TARGET', label: targetLabel, selection })}
      />,
    },
    {
      title: '评测产物',
      width: 240,
      render: (_, record) => <EvaluationArtifactActions
        uri={record.evalResultBosUri}
        available={record.evalStatus === 'SUCCEEDED'}
        onOpen={(selection) => setArtifactView({ record, lane: 'EVAL', label: '评测', selection })}
      />,
    },
  ];

  const retryTask = () => modal.confirm({
    title: '确认重新运行评测任务？',
    content: '只重新运行失败或已取消的 ONNX、BC/HBM、评测阶段；已经成功的结果继续复用。',
    okText: '重新运行',
    cancelText: '返回',
    onOk: async () => {
      setRetrying(true);
      try {
        setTask(await retryReplayEvaluationTask(taskId));
        message.success('评测任务已重新排队');
      } catch (error) {
        message.error(error instanceof Error ? error.message : '评测任务重新运行失败');
        throw error;
      } finally {
        setRetrying(false);
      }
    },
  });

  const cancelTask = () => modal.confirm({
    title: '确认停止任务组？',
    content: '将停止 ONNX、BC/HBM 两条回灌链路及已提交的评测流水线；已成功结果会保留。',
    okText: '停止任务组',
    okButtonProps: { danger: true },
    cancelText: '返回',
    onOk: async () => {
      setCancelling(true);
      try {
        setTask(await cancelReplayEvaluationTask(taskId));
        message.success('任务组已停止');
      } catch (error) {
        message.error(error instanceof Error ? error.message : '停止任务组失败');
        throw error;
      } finally {
        setCancelling(false);
      }
    },
  });

  return <div className="page-stack onnx-replay-page">
    <PageBreadcrumb items={[
      { title: '模型回灌与评测', path: '/sim/onnx-replay' },
      { title: '评测回灌任务', path: '/sim/onnx-replay/tasks?category=evaluation' },
      { title: task?.name || '任务详情' },
    ]} />
    <Spin spinning={loading}>{task && <>
      <ReplayPageHeader eyebrow="Evaluation Replay" title={task.name} description="ONNX、目标回灌和统一评测三阶段进度。" actions={<Space wrap>
        <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/sim/onnx-replay/tasks?category=evaluation')}>返回列表</Button>
        <Button icon={<ReloadOutlined spin={refreshing} />} onClick={() => void load(true)}>刷新</Button>
        {(task.status === 'FAILED' || task.status === 'CANCELLED') && (
          <Button type="primary" icon={<RedoOutlined />} loading={retrying} onClick={retryTask}>重新运行</Button>
        )}
        {(task.status === 'QUEUED' || task.status === 'RUNNING') && (
          <Button danger icon={<CloseCircleOutlined />} loading={cancelling} onClick={cancelTask}>停止任务组</Button>
        )}
      </Space>} />

      <div className="replay-evaluation-model-grid">
        <EvaluationModelSummary title="ONNX 模型信息" model={task.onnxModel} />
        <EvaluationModelSummary title={`${targetLabel} 模型信息`} model={task.targetModel} />
      </div>

      <Card className={`onnx-replay-section-card onnx-task-execution-card onnx-task-execution-card--${statusMeta.tone}`} title="任务执行">
        <Row gutter={[24, 12]}>
          <Col xs={24} md={12} xl={10}>
            <div className="onnx-task-summary-item__label">任务 ID</div>
            <div className="onnx-task-summary-item__value onnx-task-summary-item__copyable"><span>{task.id}</span>
              <Tooltip title="复制任务 ID"><Button type="text" size="small" icon={<CopyOutlined />} onClick={() => void copyValue(task.id, message.success)} /></Tooltip>
            </div>
          </Col>
          <Col xs={24} md={12} xl={10}>
            <div className="onnx-task-summary-item__label">评测类型</div>
            <div className="onnx-task-summary-item__value">{task.evaluationType.replace('_', ' + ')}</div>
          </Col>
        </Row>
        <Space align="center" wrap style={{ marginTop: 14 }}>
          {statusBadge(task.status)}
          <OnnxStatusBadge text={`${targetLabel} 联合评测`} tone="running" />
          <OnnxStatusBadge text={task.onnxModel?.modelType || task.targetModel?.modelType || '-'} tone="muted" />
        </Space>
        <div style={{ marginTop: 12 }}><Text type="secondary">
          执行进度 · 创建于 {formatDatetime(task.createdAt)} · 成功 {counts.succeeded} · 失败 {counts.failed}
          {` · 已完成 ${counts.completed}/${counts.total} · 执行中 ${counts.running} · Pending ${counts.pending}`}
        </Text></div>
        <Progress className={`onnx-progress--${counts.failed > 0 ? 'warning' : statusMeta.tone}${counts.running > 0 ? ' onnx-progress--active' : ''}`}
          percent={progressPercent} status={task.status === 'FAILED' ? 'exception' : counts.running > 0 ? 'active' : undefined}
          success={{ percent: counts.total ? Math.round((counts.succeeded / counts.total) * 100) : 0, strokeColor: 'var(--onnx-success, #00b42a)' }}
          format={() => `${counts.completed}/${counts.total}`} style={{ marginTop: 6 }} />
      </Card>

      <Card className="table-card onnx-replay-section-card" title={`Case 执行结果${task.cases.length ? ` · ${task.cases.length}` : ''}`}>
        <Table className="onnx-case-results-table" rowKey="id" columns={columns} dataSource={task.cases} pagination={false}
          scroll={{ x: 1560 }} rowClassName={record => record.id === selectedCase?.id ? 'ant-table-row-selected' : ''}
          onRow={record => ({ onClick: () => setSelectedCaseId(record.id) })} />
      </Card>

      <EvaluationArtifactWorkspace selectedCase={selectedCase} targetLabel={targetLabel} />

      <Modal
        className="onnx-artifact-tree-modal"
        title={`${artifactView?.label ?? ''} 产物 · ${artifactView?.record.bagName ?? ''}`}
        open={Boolean(artifactView)}
        onCancel={() => setArtifactView(undefined)}
        footer={null}
        width="min(1440px, 96vw)"
        centered
        destroyOnHidden
        styles={{ body: { paddingTop: 12, maxHeight: 'calc(100vh - 96px)', overflow: 'hidden' } }}
      >
        {artifactView && <ReplayArtifactBrowser
          key={`${artifactView.record.id}-${artifactView.lane}-${artifactView.selection}`}
          replayCase={toReplayCase(
            artifactView.lane === 'ONNX'
              ? artifactView.record.onnxCaseId
              : artifactView.lane === 'TARGET'
                ? artifactView.record.targetCaseId
                : artifactView.record.id,
            artifactView.record,
            artifactView.lane === 'ONNX'
              ? artifactView.record.onnxStatus
              : artifactView.lane === 'TARGET'
                ? artifactView.record.targetStatus
                : artifactView.record.evalStatus,
          )}
          loadTree={() => fetchReplayEvaluationCaseArtifacts(task.id, artifactView.record.id, artifactView.lane)}
          initialSelection={artifactView.selection}
          emptyDescription="该阶段尚未生成可查看的产物文件"
        />}
      </Modal>
    </>}</Spin>
  </div>;
}

function EvaluationModelSummary({ title, model }: { title: string; model?: ReplayEvaluationModel | null }) {
  const fields = [
    ['模型类型', model?.modelType], ['版本号', model?.modelVersion], ['配置 YAML', model?.configPath || '无 YAML 配置'],
    ['模型产物', model?.artifactName], ['模型产物地址', model?.artifactUri], ['模型产物 MD5', model?.contentMd5],
  ];
  return <div className="onnx-task-summary-bar onnx-task-summary-bar--plain"><div className="onnx-task-summary-bar__body">
    <div className="replay-evaluation-model-title"><Text strong>{title}</Text><ReplayTypeBadge replayType={model?.replayType} /></div>
    <div className="replay-evaluation-model-fields">{fields.map(([label, value]) => <div key={label}>
      <div className="onnx-task-summary-item__label">{label}</div>
      <div className="onnx-task-summary-item__value onnx-task-summary-item__copyable" title={value || '-'}><span>{value || '-'}</span>
        {value && <Tooltip title={`复制${label}`}><Button type="text" size="small" icon={<CopyOutlined />} onClick={() => void navigator.clipboard.writeText(value)} /></Tooltip>}
      </div>
    </div>)}</div>
  </div></div>;
}

function ReplayTypeBadge({ replayType }: { replayType?: ReplayEvaluationModel['replayType'] }) {
  const tone = replayType === 'HBM' ? 'success' : 'running';
  return <OnnxStatusBadge text={replayType || '-'} tone={tone} className={replayType === 'BC' ? 'replay-type-badge--bc' : undefined} />;
}

function EvaluationArtifactWorkspace({ selectedCase, targetLabel }: { selectedCase?: ReplayEvaluationCase; targetLabel: string }) {
  const onnxCase = selectedCase ? toReplayCase(selectedCase.onnxCaseId, selectedCase, selectedCase.onnxStatus) : undefined;
  const targetCase = selectedCase ? toReplayCase(selectedCase.targetCaseId, selectedCase, selectedCase.targetStatus) : undefined;
  return <Card className="onnx-replay-section-card" title={`产物工作区${selectedCase ? ` · ${selectedCase.bagName}` : ''}`}>
    {selectedCase ? <Tabs defaultActiveKey="onnx" items={[
      { key: 'onnx', label: 'ONNX 产物', children: <ReplayArtifactBrowser replayCase={onnxCase} /> },
      { key: 'target', label: `${targetLabel} 产物`, children: <ReplayArtifactBrowser replayCase={targetCase} /> },
      { key: 'evaluation', label: '评测产物', children: selectedCase.evalResultBosUri
        ? <div className="replay-evaluation-result-uri"><Text type="secondary">评测产物地址</Text><CopyableBosUri uri={selectedCase.evalResultBosUri} /></div>
        : <Empty description="评测产物尚未生成" /> },
    ]} /> : <Empty description="请选择一个 Case 查看产物工作区" />}
  </Card>;
}

function toReplayCase(id: string, item: ReplayEvaluationCase, status: TaskStatus): ReplayCase {
  return { id, taskId: item.evaluationTaskId, issueId: item.bagName, issueTitle: item.bagName, dataAssetId: item.bagId, dataUri: '', status };
}

function CaseStageProgress({ record, targetLabel }: { record: ReplayEvaluationCase; targetLabel: string }) {
  return <div className="replay-evaluation-progress">
    <CaseStage label="ONNX" status={record.onnxStatus} /><span className="replay-evaluation-progress__separator">/</span>
    <CaseStage label={targetLabel} status={record.targetStatus} /><span className="replay-evaluation-progress__separator">/</span>
    <CaseStage label="评测" status={record.evalStatus} />
  </div>;
}

function CaseStage({ label, status }: { label: string; status: TaskStatus }) {
  const failed = status === 'FAILED' || status === 'CANCELLED';
  const succeeded = status === 'SUCCEEDED';
  return <div className="replay-evaluation-progress__lane"><span>{label}</span>{statusBadge(status)}
    <Progress percent={failed || succeeded ? 100 : status === 'RUNNING' ? 55 : 10} size="small" showInfo={false}
      status={failed ? 'exception' : status === 'RUNNING' ? 'active' : undefined} strokeColor={succeeded ? '#00b42a' : undefined} />
  </div>;
}

function EvaluationArtifactActions({
  uri,
  available,
  onOpen,
}: {
  uri?: string | null;
  available: boolean;
  onOpen: (selection: ArtifactSelection) => void;
}) {
  if (!uri && !available) return <Text type="secondary">-</Text>;
  return <div className="replay-evaluation-artifact-cell" onClick={(event) => event.stopPropagation()}>
    {uri ? <CopyableBosUri uri={uri} /> : <Text type="secondary">查看产物</Text>}
    <Space size={2} wrap>
      <Button type="link" size="small" onClick={() => onOpen('video')}>视频</Button>
      <Button type="link" size="small" onClick={() => onOpen('metrics')}>指标</Button>
      <Button type="link" size="small" onClick={() => onOpen('media')}>文件树</Button>
    </Space>
  </div>;
}

function CopyableBosUri({ uri }: { uri: string }) {
  return <div className="replay-evaluation-artifact-uri">
    <Tooltip title={uri}><span>{uri}</span></Tooltip>
    <Tooltip title="复制地址"><Button type="text" size="small" icon={<CopyOutlined />} onClick={() => void navigator.clipboard.writeText(uri)} /></Tooltip>
  </div>;
}

function deriveEvaluationCounts(cases: ReplayEvaluationCase[]) {
  return cases.reduce((result, item) => {
    const statuses = [item.onnxStatus, item.targetStatus, item.evalStatus];
    const completed = statuses.every(status => TERMINAL_STATUSES.has(status));
    const failed = statuses.some(status => status === 'FAILED' || status === 'CANCELLED');
    const succeeded = statuses.every(status => status === 'SUCCEEDED');
    const running = !completed && statuses.some(status => status === 'RUNNING');
    result.completed += completed ? 1 : 0; result.failed += failed ? 1 : 0; result.succeeded += succeeded ? 1 : 0;
    result.running += running ? 1 : 0; result.pending += !completed && !running ? 1 : 0;
    return result;
  }, { total: cases.length, completed: 0, failed: 0, succeeded: 0, running: 0, pending: 0 });
}

async function copyValue(value: string, notify: (content: string) => void) { await navigator.clipboard.writeText(value); notify('任务 ID 已复制'); }

function statusBadge(status: TaskStatus) {
  const meta = ONNX_TASK_STATUS_META[status];
  return <OnnxStatusBadge text={meta?.text ?? status} tone={meta?.tone ?? 'muted'} pulse={status === 'RUNNING' || status === 'QUEUED'} />;
}
