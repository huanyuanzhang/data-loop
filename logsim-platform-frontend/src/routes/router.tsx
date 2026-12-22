import { Spin } from 'antd';
import { Suspense, type ReactNode } from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import RouteErrorFallback from '../components/RouteErrorFallback';
import MainLayout from '../layout/MainLayout';
import { lazyWithRetry } from '../utils/lazyWithRetry';

const DashboardPage = lazyWithRetry(() => import('../pages/dashboard/DashboardPage'));
const LogManagePage = lazyWithRetry(() => import('../pages/data/LogManagePage'));
const StoragePage = lazyWithRetry(() => import('../pages/data/StoragePage'));
const ScenarioLibraryPage = lazyWithRetry(() => import('../pages/scenario/ScenarioLibraryPage'));
const ScenarioLibraryDetailPage = lazyWithRetry(
  () => import('../pages/scenario/ScenarioLibraryDetailPage'),
);
const SimProjectsPage = lazyWithRetry(() => import('../pages/sim/SimProjectsPage'));
const SimWorkspacePage = lazyWithRetry(() => import('../pages/sim/SimWorkspacePage'));
const ScenarioSetDetailPage = lazyWithRetry(() => import('../pages/sim/ScenarioSetDetailPage'));
const SimJobDetailPage = lazyWithRetry(() => import('../pages/sim/SimJobDetailPage'));
const LegacySimRedirect = lazyWithRetry(() => import('../pages/sim/LegacySimRedirect'));
const SimInstancesPage = lazyWithRetry(() => import('../pages/sim/SimInstancesPage'));
const ReplayPage = lazyWithRetry(() => import('../pages/sim/ReplayPage'));
const EvaluationsPage = lazyWithRetry(() => import('../pages/eval/EvaluationsPage'));
const EvalReportsPage = lazyWithRetry(() => import('../pages/eval/EvalReportsPage'));
const EvalReportDetailPage = lazyWithRetry(() => import('../pages/eval/EvalReportDetailPage'));
const TaskEvalSummaryPage = lazyWithRetry(() => import('../pages/eval/TaskEvalSummaryPage'));
const RecordTypesPage = lazyWithRetry(() => import('../pages/platform/RecordTypesPage'));
const DictsPage = lazyWithRetry(() => import('../pages/platform/DictsPage'));
const AlgoVersionsPage = lazyWithRetry(() => import('../pages/algo/AlgoVersionsPage'));
const BoardsPage = lazyWithRetry(() => import('../pages/runtime/BoardsPage'));
const EvalServersPage = lazyWithRetry(() => import('../pages/runtime/EvalServersPage'));
const SchedulerPage = lazyWithRetry(() => import('../pages/runtime/SchedulerPage'));
const BoardDetailPage = lazyWithRetry(() => import('../pages/runtime/BoardDetailPage'));
const BIReportPage = lazyWithRetry(() => import('../pages/reports/BIReportPage'));
const OnnxReplayOverviewPage = lazyWithRetry(
  () => import('../pages/onnxReplay/OnnxReplayOverviewPage'),
);
const OnnxReplayModelsPage = lazyWithRetry(
  () => import('../pages/onnxReplay/OnnxReplayModelsPage'),
);
const OnnxReplayConfigsPage = lazyWithRetry(
  () => import('../pages/onnxReplay/OnnxReplayConfigsPage'),
);
const OnnxScenarioSetsPage = lazyWithRetry(
  () => import('../pages/onnxReplay/OnnxScenarioSetsPage'),
);
const OnnxScenarioSetDetailPage = lazyWithRetry(
  () => import('../pages/onnxReplay/OnnxScenarioSetDetailPage'),
);
const OnnxReplayTasksPage = lazyWithRetry(
  () => import('../pages/onnxReplay/OnnxReplayTasksPage'),
);
const OnnxReplayTaskDetailPage = lazyWithRetry(
  () => import('../pages/onnxReplay/OnnxReplayTaskDetailPage'),
);
const ReplayEvaluationTaskDetailPage = lazyWithRetry(
  () => import('../pages/onnxReplay/ReplayEvaluationTaskDetailPage'),
);
const HbmReplayTasksPage = lazyWithRetry(
  () => import('../pages/hbmReplay/HbmReplayTasksPage'),
);
const HbmReplayTaskDetailPage = lazyWithRetry(
  () => import('../pages/hbmReplay/HbmReplayTaskDetailPage'),
);

function PageFallback() {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', padding: 80 }}>
      <Spin size="large" />
    </div>
  );
}

function withSuspense(element: ReactNode) {
  return <Suspense fallback={<PageFallback />}>{element}</Suspense>;
}

const routerBasename =
  import.meta.env.BASE_URL === '/' ? '/' : import.meta.env.BASE_URL.replace(/\/$/, '');

export const router = createBrowserRouter(
  [
  {
    path: '/',
    element: <MainLayout />,
    errorElement: <RouteErrorFallback />,
    children: [
      { index: true, element: <Navigate to="dashboard" replace /> },
      { path: 'dashboard', element: withSuspense(<DashboardPage />), errorElement: <RouteErrorFallback /> },
      { path: 'data/logs', element: withSuspense(<LogManagePage />), errorElement: <RouteErrorFallback /> },
      { path: 'data/storage', element: withSuspense(<StoragePage />), errorElement: <RouteErrorFallback /> },
      { path: 'scenario/library', element: withSuspense(<ScenarioLibraryPage />), errorElement: <RouteErrorFallback /> },
      {
        path: 'scenario/library/:libraryId',
        element: withSuspense(<ScenarioLibraryDetailPage />),
        errorElement: <RouteErrorFallback />,
      },
      { path: 'sim', element: withSuspense(<SimProjectsPage />), errorElement: <RouteErrorFallback /> },
      { path: 'sim/:taskType/projects/:projectId', element: withSuspense(<SimWorkspacePage />), errorElement: <RouteErrorFallback /> },
      {
        path: 'sim/:taskType/projects/:projectId/sets/:setId',
        element: withSuspense(<ScenarioSetDetailPage />),
        errorElement: <RouteErrorFallback />,
      },
      {
        path: 'sim/:taskType/projects/:projectId/jobs/:jobId',
        element: withSuspense(<SimJobDetailPage />),
        errorElement: <RouteErrorFallback />,
      },
      {
        path: 'sim/onnx-replay',
        element: withSuspense(<OnnxReplayOverviewPage />),
        errorElement: <RouteErrorFallback />,
      },
      {
        path: 'sim/onnx-replay/models',
        element: withSuspense(<OnnxReplayModelsPage />),
        errorElement: <RouteErrorFallback />,
      },
      {
        path: 'sim/onnx-replay/hbm-models',
        element: <Navigate to="/sim/onnx-replay/models?type=hbm" replace />,
        errorElement: <RouteErrorFallback />,
      },
      {
        path: 'sim/onnx-replay/configs',
        element: withSuspense(<OnnxReplayConfigsPage />),
        errorElement: <RouteErrorFallback />,
      },
      {
        path: 'sim/onnx-replay/sets',
        element: withSuspense(<OnnxScenarioSetsPage />),
        errorElement: <RouteErrorFallback />,
      },
      {
        path: 'sim/onnx-replay/sets/:setId',
        element: withSuspense(<OnnxScenarioSetDetailPage />),
        errorElement: <RouteErrorFallback />,
      },
      {
        path: 'sim/onnx-replay/tasks',
        element: withSuspense(<OnnxReplayTasksPage />),
        errorElement: <RouteErrorFallback />,
      },
      {
        path: 'sim/onnx-replay/tasks/:taskId',
        element: withSuspense(<OnnxReplayTaskDetailPage />),
        errorElement: <RouteErrorFallback />,
      },
      {
        path: 'sim/onnx-replay/evaluation-tasks/:taskId',
        element: withSuspense(<ReplayEvaluationTaskDetailPage />),
        errorElement: <RouteErrorFallback />,
      },
      {
        path: 'sim/hbm-replay',
        element: <Navigate to="/sim/hbm-replay/tasks" replace />,
        errorElement: <RouteErrorFallback />,
      },
      {
        path: 'sim/hbm-replay/tasks',
        element: withSuspense(<HbmReplayTasksPage />),
        errorElement: <RouteErrorFallback />,
      },
      {
        path: 'sim/hbm-replay/tasks/:taskId',
        element: withSuspense(<HbmReplayTaskDetailPage />),
        errorElement: <RouteErrorFallback />,
      },
      { path: 'sim/:taskType', element: withSuspense(<LegacySimRedirect />), errorElement: <RouteErrorFallback /> },
      { path: 'sim/jobs', element: withSuspense(<LegacySimRedirect />), errorElement: <RouteErrorFallback /> },
      { path: 'sim/instances', element: withSuspense(<SimInstancesPage />), errorElement: <RouteErrorFallback /> },
      { path: 'sim/replay', element: withSuspense(<ReplayPage />), errorElement: <RouteErrorFallback /> },
      { path: 'scenario/sets', element: withSuspense(<LegacySimRedirect />), errorElement: <RouteErrorFallback /> },
      { path: 'scenario/sets/:setId', element: withSuspense(<LegacySimRedirect />), errorElement: <RouteErrorFallback /> },
      { path: 'eval/reports', element: withSuspense(<EvalReportsPage />), errorElement: <RouteErrorFallback /> },
      { path: 'eval/reports/tasks/:taskId', element: withSuspense(<TaskEvalSummaryPage />), errorElement: <RouteErrorFallback /> },
      { path: 'eval/reports/:instanceId', element: withSuspense(<EvalReportDetailPage />), errorElement: <RouteErrorFallback /> },
      { path: 'platform/evaluations', element: withSuspense(<EvaluationsPage />), errorElement: <RouteErrorFallback /> },
      { path: 'platform/eval-servers', element: withSuspense(<EvalServersPage />), errorElement: <RouteErrorFallback /> },
      { path: 'platform/record-types', element: withSuspense(<RecordTypesPage />), errorElement: <RouteErrorFallback /> },
      { path: 'platform/dicts', element: withSuspense(<DictsPage />), errorElement: <RouteErrorFallback /> },
      { path: 'algo/versions', element: withSuspense(<AlgoVersionsPage />), errorElement: <RouteErrorFallback /> },
      { path: 'runtime/boards', element: withSuspense(<BoardsPage />), errorElement: <RouteErrorFallback /> },
      {
        path: 'runtime/boards/:boardId',
        element: withSuspense(<BoardDetailPage />),
        errorElement: <RouteErrorFallback />,
      },
      { path: 'runtime/scheduler', element: withSuspense(<SchedulerPage />), errorElement: <RouteErrorFallback /> },
      { path: 'runtime/clusters', element: <Navigate to="/runtime/boards" replace /> },
      { path: 'reports/bi', element: withSuspense(<BIReportPage />), errorElement: <RouteErrorFallback /> },
    ],
  },
],
  { basename: routerBasename },
);
