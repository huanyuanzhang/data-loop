import { ArrowLeftOutlined } from '@ant-design/icons';
import { Button, Card, Select, Slider, Space, Typography } from 'antd';
import {
  PauseCircleOutlined,
  PlayCircleOutlined,
  StepBackwardOutlined,
  StepForwardOutlined,
} from '@ant-design/icons';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { fetchSimJob } from '../../api/sim';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import {
  DEFAULT_PROJECT_ID,
  buildSimProjectWorkspacePath,
  getFoxgloveUrl,
  getSimBreadcrumbItems,
  parseProjectId,
  parseTaskType,
} from '../../constants/simulation';
import { simInstances, simJobs } from '../../mock/data';

export default function ReplayPage() {
  const [searchParams] = useSearchParams();
  const jobId = searchParams.get('jobId');
  const instanceId = searchParams.get('instanceId');
  const activeTaskType = parseTaskType(searchParams.toString());
  const [activeProjectId, setActiveProjectId] = useState(
    parseProjectId(searchParams.get('projectId') ?? undefined, DEFAULT_PROJECT_ID),
  );

  useEffect(() => {
    const fromQuery = parseProjectId(searchParams.get('projectId') ?? undefined, DEFAULT_PROJECT_ID);
    if (fromQuery && fromQuery !== DEFAULT_PROJECT_ID) {
      setActiveProjectId(fromQuery);
      return;
    }
    if (!jobId) {
      setActiveProjectId(DEFAULT_PROJECT_ID);
      return;
    }
    let cancelled = false;
    fetchSimJob(jobId)
      .then((job) => {
        if (!cancelled) {
          setActiveProjectId(job.projectKey ?? DEFAULT_PROJECT_ID);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setActiveProjectId(DEFAULT_PROJECT_ID);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [jobId, searchParams]);

  const job = jobId ? simJobs.find((j) => j.id === jobId) : undefined;
  const instance = instanceId ? simInstances.find((i) => i.id === instanceId) : undefined;
  const taskType = instance?.taskType ?? job?.taskType ?? activeTaskType;

  const title = instance
    ? `${instance.jobName} / ${instance.id}`
    : job
      ? job.name
      : '可视化回放';

  const backPath = instance
    ? `${buildSimProjectWorkspacePath(instance.taskType, activeProjectId, 'jobs')}&jobId=${instance.jobId}`
    : buildSimProjectWorkspacePath(taskType, activeProjectId, 'jobs');

  return (
    <div className="page-stack">
      <PageBreadcrumb
        items={[
          ...getSimBreadcrumbItems(taskType, activeProjectId, '任务').slice(0, -1),
          { title: '任务', path: buildSimProjectWorkspacePath(taskType, activeProjectId, 'jobs') },
          { title: '可视化回放' },
        ]}
      />
      <div className="page-header">
        <Space>
          <Link to={backPath}>
            <Button type="text" icon={<ArrowLeftOutlined />}>返回任务</Button>
          </Link>
          <div className="page-title" style={{ marginBottom: 0 }}>可视化回放</div>
        </Space>
        <Space>
          <Select
            value={instanceId ?? jobId ?? undefined}
            style={{ width: 280 }}
            placeholder="选择任务或实例"
          >
            {simInstances.map((item) => (
              <Select.Option key={item.id} value={item.id}>
                {item.jobName} / {item.id}
              </Select.Option>
            ))}
          </Select>
          <Button
            type="primary"
            href={getFoxgloveUrl({ jobId: jobId ?? undefined, instanceId: instanceId ?? undefined })}
            target="_blank"
            rel="noopener noreferrer"
          >
            打开 Foxglove
          </Button>
        </Space>
      </div>

      {(job || instance) && (
        <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
          当前：{title}
        </Typography.Text>
      )}

      <Card className="chart-card" bodyStyle={{ padding: 16 }}>
        <div className="replay-placeholder">
          3D 回放视图（rerun / Foxglove 集成占位）
        </div>
        <div className="replay-toolbar">
          <Button icon={<StepBackwardOutlined />} />
          <Button type="primary" icon={<PlayCircleOutlined />} />
          <Button icon={<PauseCircleOutlined />} />
          <Button icon={<StepForwardOutlined />} />
          <Slider defaultValue={35} style={{ flex: 1, margin: '0 16px' }} />
          <span style={{ color: '#4e5969', fontSize: 13 }}>02:15 / 08:12</span>
        </div>
      </Card>
    </div>
  );
}
