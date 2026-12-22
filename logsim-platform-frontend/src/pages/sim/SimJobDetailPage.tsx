import { ArrowLeftOutlined } from '@ant-design/icons';
import { Button, Card, Col, Progress, Row, Space, message } from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { cancelSimJob, fetchSimJob, retrySimJob, rerunSimJob, runSimJob } from '../../api/sim';
import { formatDatetime } from '../../components/TableEllipsisCell';
import { fetchScenarioSet, fetchScenarioSetBags } from '../../api/scenarioSet';
import { fetchTaskEvalSummary } from '../../api/evalReport';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import SimJobCaseList, { canSelectCaseForRetry } from '../../components/sim/SimJobCaseList';
import TaskEvalSummaryPanel from '../../components/eval/TaskEvalSummaryPanel';
import { renderSimStatus } from '../../components/StatusTag';
import TaskTypeTag from '../../components/TaskTypeTag';
import {
  DEFAULT_PROJECT_ID,
  buildSimJobDetailPath,
  buildSimProjectWorkspacePath,
  buildSimSetDetailPath,
  getSimBreadcrumbItems,
  isSimTaskType,
  parseRouteTaskType,
} from '../../constants/simulation';
import type { ScenarioRecord, SimJob } from '../../types';
import type { TaskEvalSummary } from '../../utils/checkerResult';
import { buildBagSceneNameMap, enrichCasesWithSceneNames } from '../../utils/scenarioDisplay';
import { computeJobProgress } from '../../utils/simJobProgress';

export default function SimJobDetailPage() {
  const { taskType: taskTypeParam, projectId: projectIdParam, jobId } = useParams();
  const navigate = useNavigate();
  const [job, setJob] = useState<SimJob | null>(null);
  const [sceneNameByBag, setSceneNameByBag] = useState<Record<string, string>>({});
  const [setBags, setSetBags] = useState<ScenarioRecord[]>([]);
  const [taskEvalSummary, setTaskEvalSummary] = useState<TaskEvalSummary | null>(null);
  const [setName, setSetName] = useState('');
  const [loading, setLoading] = useState(true);
  const [, setError] = useState<string | null>(null);
  const [acting, setActing] = useState(false);
  const [selectedCaseKeys, setSelectedCaseKeys] = useState<string[]>([]);

  const validParams = isSimTaskType(taskTypeParam) && Boolean(projectIdParam && jobId);
  const taskType = parseRouteTaskType(taskTypeParam);
  const resolvedProjectId = !projectIdParam || projectIdParam === 'unassigned'
    ? (job?.projectKey ?? DEFAULT_PROJECT_ID)
    : projectIdParam;

  const loadJob = useCallback(async (options?: { silent?: boolean }) => {
    if (!jobId) return;
    const silent = options?.silent ?? false;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const data = await fetchSimJob(jobId);
      setJob(data);
      if (data.scenarioSetId) {
        Promise.all([
          fetchScenarioSet(data.scenarioSetId),
          fetchScenarioSetBags(data.scenarioSetId),
        ])
          .then(([set, bags]) => {
            setSetName(set.name);
            setSetBags(bags);
            setSceneNameByBag(buildBagSceneNameMap(bags));
          })
          .catch(() => {
            setSetName('');
            setSetBags([]);
            setSceneNameByBag({});
          });
      } else {
        setSetBags([]);
        setSceneNameByBag({});
      }
      fetchTaskEvalSummary(jobId)
        .then((summary) => {
          setTaskEvalSummary({ ...summary, taskName: data.name });
        })
        .catch(() => setTaskEvalSummary(null));
    } catch (e) {
      if (!silent) {
        setError(e instanceof Error ? e.message : '加载失败');
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [jobId]);

  useEffect(() => {
    if (!validParams) return;
    loadJob();
  }, [validParams, loadJob]);

  useEffect(() => {
    if (!job || job.status !== 'RUNNING') return;
    const timer = window.setInterval(() => {
      loadJob({ silent: true });
    }, 5000);
    return () => window.clearInterval(timer);
  }, [job?.status, job?.id, loadJob]);

  const progress = useMemo(
    () => job?.progress ?? computeJobProgress(job?.cases),
    [job],
  );

  const displayCases = useMemo(
    () => enrichCasesWithSceneNames(job?.cases ?? [], sceneNameByBag, setBags),
    [job?.cases, sceneNameByBag, setBags],
  );

  const enrichedTaskEvalSummary = useMemo(() => {
    if (!taskEvalSummary) return null;
    return {
      ...taskEvalSummary,
      cases: taskEvalSummary.cases.map((row) => ({
        ...row,
        sceneName: sceneNameByBag[row.dataId] ?? row.sceneName,
      })),
    };
  }, [taskEvalSummary, sceneNameByBag]);

  if (!validParams) {
    return <Navigate to="/sim" replace />;
  }

  if (!projectIdParam || !jobId) {
    return <Navigate to="/sim" replace />;
  }

  const jobsPath = buildSimProjectWorkspacePath(taskType, resolvedProjectId, 'jobs');

  const handleRun = async () => {
    setActing(true);
    try {
      await runSimJob(jobId);
      message.success('任务已提交执行');
      await loadJob({ silent: true });
    } finally {
      setActing(false);
    }
  };

  const handleCancel = async () => {
    setActing(true);
    try {
      await cancelSimJob(jobId);
      message.success('任务已取消');
      await loadJob({ silent: true });
    } finally {
      setActing(false);
    }
  };

  const handleRerun = async () => {
    if (!job || !projectIdParam) return;
    setActing(true);
    try {
      const created = await rerunSimJob(job.id);
      message.success(`已创建并开始执行「${created.name}」`);
      navigate(buildSimJobDetailPath(
        taskType,
        created.projectKey ?? projectIdParam,
        created.id,
      ));
    } finally {
      setActing(false);
    }
  };

  const retryableSelectedKeys = useMemo(
    () =>
      selectedCaseKeys.filter((key) => {
        const item = job?.cases?.find((c) => c.id === key);
        return item ? canSelectCaseForRetry(item) : false;
      }),
    [selectedCaseKeys, job?.cases],
  );

  const failedCaseCount = useMemo(
    () =>
      (job?.cases ?? []).filter(
        (c) =>
          c.status === 'FAILED' ||
          c.status === 'CANCELED' ||
          (c.status === 'SUCCEEDED' && (c.result ?? '').toUpperCase() === 'FAIL'),
      ).length,
    [job?.cases],
  );

  const handleRetry = async () => {
    setActing(true);
    try {
      if (retryableSelectedKeys.length > 0) {
        await retrySimJob(jobId, retryableSelectedKeys);
        message.success(`已重试所选 ${retryableSelectedKeys.length} 个 Case，产物将覆盖写入`);
        setSelectedCaseKeys([]);
      } else {
        await retrySimJob(jobId);
        message.success('已重试失败 Case，产物将覆盖写入');
      }
      await loadJob({ silent: true });
    } finally {
      setActing(false);
    }
  };

  return (
    <div className="page-stack">
      <PageBreadcrumb
        items={[
          ...getSimBreadcrumbItems(taskType, resolvedProjectId, '任务').slice(0, -1),
          { title: '任务', path: jobsPath },
          { title: job?.name ?? jobId },
        ]}
      />

      <div className="page-header">
        <Button type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate(jobsPath)}>
          返回任务列表
        </Button>
        <div className="page-title" style={{ marginBottom: 0 }}>{job?.name ?? '任务详情'}</div>
      </div>


      {loading && !job && <Card loading />}

      {job && (
        <>
          <Card className="job-detail-summary">
            <Row gutter={[24, 16]} align="middle">
              <Col flex="auto">
                <Space wrap size="middle">
                  <TaskTypeTag taskType={job.taskType} />
                  {renderSimStatus(
                    job.status === 'SUCCEEDED' && progress.failed > 0 ? 'FAILED' : job.status,
                  )}
                  <span className="job-meta-item">
                    场景集：
                    {job.scenarioSetId ? (
                      <Link to={buildSimSetDetailPath(taskType, projectIdParam, job.scenarioSetId)}>
                        {setName || job.scenarioSetId}
                      </Link>
                    ) : (
                      '-'
                    )}
                  </span>
                  <span className="job-meta-item">ID：{job.id}</span>
                  <span className="job-meta-item">创建人：{job.creator || '-'}</span>
                  <span className="job-meta-item">
                    任务时间：{formatDatetime(job.startTime)} ~ {formatDatetime(job.endTime)}
                  </span>
                  <span className="job-meta-item">
                    通过率：{job.passRate && job.passRate.evaluated > 0 ? `${job.passRate.percent}%` : '-'}
                  </span>
                </Space>
              </Col>
              <Col>
                <Space>
                  {job.status === 'PENDING' && (
                    <Button type="primary" loading={acting} onClick={handleRun}>提交执行</Button>
                  )}
                  {(retryableSelectedKeys.length > 0 || failedCaseCount > 0 || job.status === 'FAILED') && (
                    <Button type="primary" loading={acting} onClick={handleRetry}>
                      {retryableSelectedKeys.length > 0
                        ? `重试所选（${retryableSelectedKeys.length}）`
                        : '重试失败 Case'}
                    </Button>
                  )}
                  <Button loading={acting} onClick={() => void handleRerun()}>重跑</Button>
                  {(job.status === 'PENDING' || job.status === 'PREFETCHING' || job.status === 'RUNNING' || job.status === 'EVALUATING') && (
                    <Button danger loading={acting} onClick={handleCancel}>取消</Button>
                  )}
                </Space>
              </Col>
            </Row>

            <div className="job-overall-progress">
              <div className="job-progress-header">
                <span>整体进度</span>
                <span className="job-progress-stats">
                  {progress.finished}/{progress.total} 完成
                  {progress.running > 0 && ` · ${progress.running} 运行中`}
                  {progress.succeeded > 0 && ` · ${progress.succeeded} 成功`}
                  {progress.failed > 0 && ` · ${progress.failed} 失败`}
                </span>
              </div>
              <Progress
                percent={progress.percent}
                status={
                  job.status === 'FAILED' || job.status === 'POST_FAILED' || progress.failed > 0
                    ? 'exception'
                    : job.status === 'RUNNING'
                      ? 'active'
                      : undefined
                }
                strokeColor={job.status === 'SUCCEEDED' && progress.failed === 0 ? '#00b42a' : undefined}
              />
            </div>
          </Card>

          {enrichedTaskEvalSummary && enrichedTaskEvalSummary.evaluatedCases > 0 && (
            <div className="eval-task-summary-wrap">
              <TaskEvalSummaryPanel
                summary={enrichedTaskEvalSummary}
                showMatrix={false}
                extra={
                  <Button
                    type="link"
                    size="small"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(`/eval/reports/tasks/${job.id}`);
                    }}
                  >
                    全屏查看
                  </Button>
                }
              />
            </div>
          )}

          <Card
            className="table-card"
            title={
              <Space>
                <span>Case 执行明细（{progress.total} 个）</span>
                <span className="job-meta-item">勾选 Case 后点「重试所选」；产物按原路径覆盖</span>
              </Space>
            }
          >
            {(job.cases ?? []).length === 0 ? (
              <div style={{ color: '#86909c', padding: '24px 0', textAlign: 'center' }}>
                暂无 Case，请确认场景集内包含场景
              </div>
            ) : (
              <SimJobCaseList
                cases={displayCases}
                jobId={job.id}
                taskType={job.taskType}
                projectId={projectIdParam}
                onNavigate={navigate}
                onCaseRetried={() => {
                  setSelectedCaseKeys([]);
                  void loadJob({ silent: true });
                }}
                selectedRowKeys={selectedCaseKeys}
                onSelectedRowKeysChange={setSelectedCaseKeys}
              />
            )}
          </Card>
        </>
      )}
    </div>
  );
}
