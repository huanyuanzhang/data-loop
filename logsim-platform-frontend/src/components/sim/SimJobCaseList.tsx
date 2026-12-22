import { FileSearchOutlined, PlayCircleOutlined, UnorderedListOutlined } from '@ant-design/icons';
import { Button, Popover, Progress, Space, Table, Tag, Tooltip, message } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchJobArtifacts, openSimCaseViewer, retrySimCase } from '../../api/sim';
import { buildDataLogsPath } from '../../constants/dataAssets';
import PingCodeLink from '../PingCodeLink';
import EvalCheckerHover, { EvalCheckerPopoverContent } from '../eval/EvalCheckerHover';
import { renderCaseRunStatus } from '../StatusTag';
import type { SimCaseArtifactSummary, SimJobCase, SimStatus, SimTaskType } from '../../types';
import { canViewEvalReport } from '../../utils/evalReportDisplay';
import {
  CASE_PIPELINE_STEPS,
  getCasePipelineView,
  parallelLaneLabel,
  type ParallelLaneStatus,
} from '../../utils/simJobProgress';
import { parseCheckerBundle } from '../../utils/checkerResult';
import SimCaseArtifactsLinks from './SimCaseArtifactsLinks';
import SimCaseDispatchLogDrawer from './SimCaseDispatchLogDrawer';
import { buildPipelineInstanceUrl } from '../../utils/pipelineLinks';

interface SimJobCaseListProps {
  cases: SimJobCase[];
  jobId: string;
  /** retained for call-site compatibility */
  taskType: SimTaskType;
  /** retained for call-site compatibility */
  projectId: string;
  onNavigate: (path: string) => void;
  /** Refresh parent job after a case retry. */
  onCaseRetried?: () => void;
  selectedRowKeys?: string[];
  onSelectedRowKeysChange?: (keys: string[]) => void;
}

/** Finished cases can be selected for retry (overwrite artifacts). */
export function canSelectCaseForRetry(record: SimJobCase): boolean {
  return (
    record.status === 'FAILED' ||
    record.status === 'POST_FAILED' ||
    record.status === 'CANCELED' ||
    record.status === 'SUCCEEDED'
  );
}

function progressStatus(status: SimStatus, failStepIndex: number | null) {
  if (status === 'FAILED' || status === 'POST_FAILED' || status === 'CANCELED') return 'exception' as const;
  if (
    status === 'RUNNING'
    || status === 'EVALUATING'
    || status === 'PREFETCHING'
    || status === 'UPLOADING_SIM'
    || status === 'VIZ_CONVERT'
    || status === 'UPLOADING_EVAL'
  ) return 'active' as const;
  if (status === 'SUCCEEDED' && failStepIndex == null) return 'success' as const;
  return undefined;
}

function laneClass(status: ParallelLaneStatus): string {
  return `sim-case-parallel-lane sim-case-parallel-lane-${status}`;
}

function dataLogPath(record: SimJobCase) {
  return buildDataLogsPath({
    scenarioId: record.dataAssetId || undefined,
    name: record.bagName || record.dataId || undefined,
  });
}

function SceneCell({ record }: { record: SimJobCase }) {
  const dataId = record.dataId || record.bagName;
  const sceneName = record.sceneName ?? dataId;
  const to = dataLogPath(record);
  if (sceneName !== dataId) {
    return (
      <Link to={to} className="sim-case-scene-link" title={`打开数据管理：${dataId}`}>
        <div className="sim-case-scene-cell">
          <div className="sim-case-scene-name">{sceneName}</div>
          <div className="sim-case-scene-data-id">{dataId}</div>
        </div>
      </Link>
    );
  }
  return (
    <Link to={to} className="sim-case-scene-link" title={`打开数据管理：${dataId}`}>
      {dataId}
    </Link>
  );
}

function StatusWithEvalHover({ record }: { record: SimJobCase }) {
  const bundle = parseCheckerBundle(record.checkerResult ?? '');
  const statusNode = renderCaseRunStatus(record.status, record.result);

  if (bundle.totalCount === 0) {
    return statusNode;
  }

  return (
    <Popover
      title="评测项明细"
      trigger="hover"
      placement="topLeft"
      overlayClassName="eval-result-popover"
      content={<EvalCheckerPopoverContent checkerResult={record.checkerResult} />}
    >
      <span className="sim-case-status-hover">{statusNode}</span>
    </Popover>
  );
}

export default function SimJobCaseList({
  cases,
  jobId,
  taskType: _taskType,
  projectId: _projectId,
  onNavigate,
  onCaseRetried,
  selectedRowKeys,
  onSelectedRowKeysChange,
}: SimJobCaseListProps) {
  const [artifacts, setArtifacts] = useState<SimCaseArtifactSummary[]>([]);
  const [logCase, setLogCase] = useState<SimJobCase | null>(null);
  const casesArtifactKey = useMemo(
    () =>
      cases
        .map(
          (c) =>
            `${c.id}:${c.status}:${c.resultBosUri ?? ''}:${c.pipelineInstanceId ?? ''}:${c.checkerResult ? '1' : '0'}:${c.artifactsArchivedAt ?? ''}`,
        )
        .join('|'),
    [cases],
  );

  useEffect(() => {
    let cancelled = false;
    fetchJobArtifacts(jobId)
      .then((data) => {
        if (!cancelled) setArtifacts(data);
      })
      .catch(() => {
        if (!cancelled) setArtifacts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [jobId, casesArtifactKey]);

  const artifactByCasePk = useMemo(() => {
    const map = new Map<string, SimCaseArtifactSummary>();
    for (const item of artifacts) {
      map.set(String(item.casePk), item);
    }
    return map;
  }, [artifacts]);

  return (
    <>
    <Table<SimJobCase>
      className="sim-case-table"
      rowKey="id"
      dataSource={cases}
      pagination={false}
      size="middle"
      scroll={{ x: 1420 }}
      rowSelection={{
        selectedRowKeys: selectedRowKeys ?? [],
        onChange: (keys) => onSelectedRowKeysChange?.(keys.map(String)),
        getCheckboxProps: (record) => ({
          disabled: !canSelectCaseForRetry(record),
        }),
        preserveSelectedRowKeys: true,
      }}
      columns={[
        {
          title: 'Case',
          dataIndex: 'caseId',
          width: 72,
          fixed: 'left',
          render: (caseId: number) => <Tag color="blue" bordered={false}>#{caseId}</Tag>,
        },
        {
          title: '场景',
          key: 'scene',
          width: 200,
          ellipsis: true,
          render: (_: unknown, record: SimJobCase) => <SceneCell record={record} />,
        },
        {
          title: 'PingCode',
          key: 'pingcodeNumber',
          width: 140,
          ellipsis: true,
          render: (_: unknown, record: SimJobCase) => (
            <PingCodeLink issueId={record.pingcodeNumber} />
          ),
        },
        {
          title: '状态',
          dataIndex: 'status',
          width: 110,
          render: (_: unknown, record: SimJobCase) => <StatusWithEvalHover record={record} />,
        },
        {
          title: '评价结果',
          dataIndex: 'result',
          width: 220,
          render: (result: string | null | undefined, record: SimJobCase) => (
            <EvalCheckerHover checkerResult={record.checkerResult} result={result} />
          ),
        },
        {
          title: '产物',
          key: 'artifacts',
          width: 120,
          render: (_: unknown, record: SimJobCase) => (
            <SimCaseArtifactsLinks
              casePk={record.id}
              caseId={record.caseId}
              summary={artifactByCasePk.get(record.id)}
              uploadingHint={
                (record.status === 'SUCCEEDED' || record.status === 'RUNNING') &&
                !record.artifactsArchivedAt
              }
            />
          ),
        },
        {
          title: '处理进度',
          key: 'progress',
          width: 320,
          render: (_: unknown, record: SimJobCase) => {
            const artifact = artifactByCasePk.get(record.id);
            const view = getCasePipelineView(record, {
              hasMcap: Boolean(artifact?.mcapUri),
              hasPipeline: Boolean(artifact?.pipelineInstanceId || record.pipelineInstanceId),
            });
            const schedulerHref =
              record.status === 'PENDING' ||
              record.status === 'PREFETCHING' ||
              record.status === 'RUNNING' ||
              record.status === 'EVALUATING'
                ? `/runtime/scheduler?taskId=${encodeURIComponent(jobId)}&casePk=${encodeURIComponent(String(record.id))}`
                : null;
            const showParallel = view.stepIndex >= 2 || record.status === 'EVALUATING';
            return (
              <div className="sim-case-table-progress">
                <div className="sim-case-table-progress-head">
                  {schedulerHref ? (
                    <Tooltip title="查看域控板卡调度视图中的排队/运行位置">
                      <Link to={schedulerHref} className="sim-case-step-link">
                        {view.stepLabel}
                      </Link>
                    </Tooltip>
                  ) : (
                    <Tooltip title={view.failReason || undefined}>
                      <span className={view.failReason ? 'sim-case-step-failed-label' : undefined}>
                        {view.stepLabel}
                      </span>
                    </Tooltip>
                  )}
                  <span>{view.percent}%</span>
                </div>
                <Progress
                  percent={view.percent}
                  size="small"
                  status={progressStatus(record.status, view.failStepIndex)}
                  showInfo={false}
                />
                <div className="sim-case-pipeline-steps sim-case-pipeline-steps-compact">
                  {CASE_PIPELINE_STEPS.map((step, index) => {
                    const isFailHere = view.failStepIndex === index;
                    const isDone = index < view.stepIndex || (index === view.stepIndex && !isFailHere && record.status === 'SUCCEEDED');
                    const isCurrent = index === view.stepIndex;
                    return (
                      <span
                        key={step}
                        className={[
                          'sim-case-step',
                          isDone || (isCurrent && !isFailHere) ? 'sim-case-step-done' : '',
                          isCurrent && record.status !== 'FAILED' && record.status !== 'CANCELED'
                            ? 'sim-case-step-current'
                            : '',
                          isFailHere ? 'sim-case-step-failed' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      >
                        {step}
                      </span>
                    );
                  })}
                </div>
                {showParallel ? (
                  <div className="sim-case-parallel-lanes" title="仿真成功后并行：评测 ‖ 转可视化">
                    <span className={laneClass(view.parallel.eval)}>
                      评测·{parallelLaneLabel(view.parallel.eval)}
                    </span>
                    <span className="sim-case-parallel-sep">‖</span>
                    {(() => {
                      const vizInstanceId =
                        record.pipelineInstanceId ||
                        artifactByCasePk.get(record.id)?.pipelineInstanceId ||
                        null;
                      const vizHref = buildPipelineInstanceUrl(vizInstanceId);
                      const label = `转可视化·${parallelLaneLabel(view.parallel.viz)}`;
                      if (vizHref) {
                        return (
                          <a
                            href={vizHref}
                            target="_blank"
                            rel="noreferrer"
                            className={laneClass(view.parallel.viz)}
                            title="打开转可视化流水线实例"
                          >
                            {label}
                          </a>
                        );
                      }
                      return (
                        <span className={laneClass(view.parallel.viz)}>{label}</span>
                      );
                    })()}
                  </div>
                ) : null}
                {view.failReason ? (
                  <Tooltip title={view.failReason}>
                    <div className="sim-case-fail-reason">{view.failReason}</div>
                  </Tooltip>
                ) : null}
              </div>
            );
          },
        },
        {
          title: '实例 ID',
          key: 'pipelineInstanceId',
          width: 120,
          render: (_: unknown, record: SimJobCase) => {
            const instanceId =
              record.pipelineInstanceId ||
              artifactByCasePk.get(record.id)?.pipelineInstanceId ||
              null;
            const href = buildPipelineInstanceUrl(instanceId);
            if (!instanceId || !href) {
              return <span style={{ color: 'var(--ant-color-text-secondary, #8c8c8c)' }}>-</span>;
            }
            return (
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                title="打开流水线平台实例"
              >
                {instanceId}
              </a>
            );
          },
        },
        {
          title: '操作',
          key: 'actions',
          width: 280,
          fixed: 'right',
          render: (_: unknown, record: SimJobCase) => {
            const statusAllowsVisualize =
              record.status === 'SUCCEEDED' ||
              record.status === 'RUNNING' ||
              record.status === 'FAILED' ||
              record.status === 'POST_FAILED';
            const artifact = artifactByCasePk.get(record.id);
            const hasVizArtifact = Boolean(artifact?.viewerUrl || artifact?.mcapUri);
            const canVisualize = statusAllowsVisualize && hasVizArtifact;
            const visualizeTip = !hasVizArtifact ? '无可视化产物' : undefined;
            const canEval = canViewEvalReport(record.status, record.result, record.checkerResult);
            return (
              <Space size={0} wrap>
                {canSelectCaseForRetry(record) && (
                  <Button
                    type="link"
                    size="small"
                    onClick={() => {
                      void retrySimCase(record.id)
                        .then(() => {
                          message.success('Case 已重试，产物将覆盖写入');
                          onCaseRetried?.();
                        })
                        .catch((err: unknown) => {
                          message.error(err instanceof Error ? err.message : '重试失败');
                        });
                    }}
                  >
                    重试
                  </Button>
                )}
                <Tooltip title={visualizeTip}>
                  <span>
                    <Button
                      type="link"
                      size="small"
                      icon={<PlayCircleOutlined />}
                      disabled={!canVisualize}
                      className="sim-case-visualize-btn"
                      onClick={() => {
                        void openSimCaseViewer(record.id).then((res) => {
                          if (!res.ok) {
                            message.warning(res.message || '暂无可视化 MCAP');
                          }
                        });
                      }}
                    >
                      可视化
                    </Button>
                  </span>
                </Tooltip>
                <Button
                  type="link"
                  size="small"
                  icon={<FileSearchOutlined />}
                  disabled={!canEval}
                  onClick={() => onNavigate(`/eval/reports/${record.id}`)}
                >
                  评测报告
                </Button>
                <Button
                  type="link"
                  size="small"
                  icon={<UnorderedListOutlined />}
                  onClick={() => setLogCase(record)}
                >
                  调度日志
                </Button>
              </Space>
            );
          },
        },
      ]}
    />
    <SimCaseDispatchLogDrawer
      casePk={logCase?.id}
      caseLabel={logCase ? `#${logCase.caseId} ${logCase.bagName || logCase.dataId || ''}` : undefined}
      open={Boolean(logCase)}
      onClose={() => setLogCase(null)}
    />
    </>
  );
}
