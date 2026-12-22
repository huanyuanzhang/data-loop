import { ArrowLeftOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Space } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { fetchTaskEvalSummary } from '../../api/evalReport';
import { fetchSimJob } from '../../api/sim';
import { fetchScenarioSetBags } from '../../api/scenarioSet';
import TaskEvalSummaryPanel from '../../components/eval/TaskEvalSummaryPanel';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import TaskTypeTag from '../../components/TaskTypeTag';
import { DEFAULT_PROJECT_ID, buildSimJobDetailPath } from '../../constants/simulation';
import { buildBagSceneNameMap } from '../../utils/scenarioDisplay';
import type { SimTaskType } from '../../types';
import type { TaskEvalSummary } from '../../utils/checkerResult';

export default function TaskEvalSummaryPage() {
  const { taskId } = useParams();
  const navigate = useNavigate();
  const [summary, setSummary] = useState<TaskEvalSummary | null>(null);
  const [taskType, setTaskType] = useState<SimTaskType>('control');
  const [projectKey, setProjectKey] = useState(DEFAULT_PROJECT_ID);
  const [loading, setLoading] = useState(true);
  const [, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    if (!taskId) return;
    setLoading(true);
    setError(null);
    try {
      const [evalSummary, job] = await Promise.all([
        fetchTaskEvalSummary(taskId),
        fetchSimJob(taskId).catch(() => null),
      ]);
      const resolvedTaskType = (job?.taskType ?? evalSummary.taskType) as SimTaskType;
      setTaskType(resolvedTaskType);
      setProjectKey(job?.projectKey ?? DEFAULT_PROJECT_ID);

      let sceneNameByBag: Record<string, string> = {};
      if (job?.scenarioSetId) {
        try {
          const bags = await fetchScenarioSetBags(job.scenarioSetId);
          sceneNameByBag = buildBagSceneNameMap(bags);
        } catch {
          sceneNameByBag = {};
        }
      }

      setSummary({
        ...evalSummary,
        taskName: job?.name ?? evalSummary.taskName,
        taskType: resolvedTaskType,
        cases: evalSummary.cases.map((row) => ({
          ...row,
          sceneName: sceneNameByBag[row.dataId] ?? row.sceneName,
        })),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    if (!taskId) return;
    loadSummary();
  }, [taskId, loadSummary]);

  if (!taskId) {
    return <Alert type="error" message="缺少任务 ID" showIcon />;
  }

  const jobDetailPath = buildSimJobDetailPath(taskType, projectKey, taskId);

  return (
    <div className="page-stack">
      <PageBreadcrumb
        items={[
          { title: '结果分析' },
          { title: '评测报告', path: '/eval/reports' },
          { title: summary?.taskName ?? `任务 #${taskId}` },
        ]}
      />
      <div className="page-header">
        <Space wrap>
          <Button type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate('/eval/reports')}>
            返回评测报告
          </Button>
          <div className="page-title" style={{ marginBottom: 0 }}>
            任务评测汇总
          </div>
          <TaskTypeTag taskType={taskType} />
        </Space>
        <Space>
          <Button onClick={() => navigate(jobDetailPath)}>任务详情</Button>
          <Button onClick={loadSummary} loading={loading}>刷新</Button>
        </Space>
      </div>


      {loading && !summary && <Card loading />}

      {summary && <TaskEvalSummaryPanel summary={summary} />}
    </div>
  );
}
