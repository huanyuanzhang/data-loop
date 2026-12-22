import { ArrowLeftOutlined } from '@ant-design/icons';
import { Button, Spin, Tabs } from 'antd';
import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { fetchSimProject, type SimProjectDto } from '../../api/simProject';
import ScenarioSetsPanel from '../../components/sim/ScenarioSetsPanel';
import SimJobsPanel from '../../components/sim/SimJobsPanel';
import TaskTypeTabs from '../../components/sim/TaskTypeTabs';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import {
  DEFAULT_PROJECT_ID,
  buildSimProjectWorkspacePath,
  buildSimProjectsPath,
  getSimBreadcrumbItems,
  isSimTaskType,
  parseRouteTaskType,
  parseWorkspaceTab,
  type SimProject,
} from '../../constants/simulation';

export default function SimWorkspacePage() {
  const { taskType: taskTypeParam, projectId: projectIdParam } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const tab = parseWorkspaceTab(searchParams.get('tab'));
  const [project, setProject] = useState<SimProject | null>(null);
  const [missing, setMissing] = useState(false);
  const validParams = isSimTaskType(taskTypeParam) && Boolean(projectIdParam);
  const taskType = parseRouteTaskType(taskTypeParam);

  useEffect(() => {
    if (!validParams || !projectIdParam || projectIdParam === 'unassigned') {
      return;
    }
    let cancelled = false;
    fetchSimProject(taskType, projectIdParam)
      .then((row: SimProjectDto) => {
        if (cancelled) return;
        setProject({
          id: row.projectKey,
          name: row.name,
          description: row.description ?? undefined,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          createdBy: row.createdBy,
        });
        setMissing(false);
      })
      .catch(() => {
        if (!cancelled) {
          setProject(null);
          setMissing(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [taskType, projectIdParam, validParams]);

  if (!isSimTaskType(taskTypeParam) || !projectIdParam) {
    return <Navigate to="/sim" replace />;
  }
  if (projectIdParam === 'unassigned') {
    return (
      <Navigate
        to={buildSimProjectWorkspacePath(taskType, DEFAULT_PROJECT_ID, tab)}
        replace
      />
    );
  }
  if (missing) {
    return <Navigate to={buildSimProjectsPath(taskType)} replace />;
  }

  const onTabChange = (key: string) => {
    const next = new URLSearchParams(searchParams);
    if (key === 'jobs') {
      next.delete('tab');
      next.delete('setId');
      next.delete('setName');
    } else {
      next.set('tab', key);
      next.delete('setId');
      next.delete('setName');
    }
    setSearchParams(next, { replace: true });
  };

  const tabLabel = tab === 'sets' ? '场景集' : '任务';

  return (
    <div className="page-stack">
      <PageBreadcrumb
        items={getSimBreadcrumbItems(taskType, projectIdParam, tabLabel, { projectName: project?.name })}
      />

      <div className="page-header">
        <Button
          type="text"
          icon={<ArrowLeftOutlined />}
          onClick={() => navigate(buildSimProjectsPath(taskType))}
        >
          返回项目列表
        </Button>
        <div
          className="page-title"
          style={{ marginBottom: 0, cursor: 'pointer' }}
          onClick={() => navigate(buildSimProjectsPath(taskType))}
        >
          {project?.name ?? projectIdParam}
        </div>
      </div>

      <TaskTypeTabs activeTaskType={taskType} mode="projects" />

      {!project ? (
        <Spin />
      ) : (
        <Tabs
          className="workspace-tabs"
          activeKey={tab}
          onChange={onTabChange}
          destroyOnHidden
          items={[
            {
              key: 'jobs',
              label: '任务',
              children: (
                <SimJobsPanel
                  taskType={taskType}
                  projectId={projectIdParam}
                />
              ),
            },
            {
              key: 'sets',
              label: '场景集',
              children: (
                <ScenarioSetsPanel
                  taskType={taskType}
                  projectId={projectIdParam}
                />
              ),
            },
          ]}
        />
      )}
    </div>
  );
}
