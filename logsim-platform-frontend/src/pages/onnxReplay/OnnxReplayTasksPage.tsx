import {
  CloseCircleOutlined,
  RedoOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import {
  App,
  Button,
  Card,
  Descriptions,
  Form,
  Input,
  Modal,
  Progress,
  Select,
  Space,
  Spin,
  Switch,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  cancelOnnxReplayBatch,
  createOnnxReplayTask,
  createReplayEvaluationTask,
  fetchOnnxReplayModels,
  fetchReplayEvaluationTasks,
  fetchReplayModelExecutionDetail,
  fetchOnnxReplayTasks,
  retryOnnxReplayTask,
} from '../../api/onnxReplay';
import { fetchScenarioSets } from '../../api/scenarioSet';
import OnnxStatusBadge from '../../components/OnnxStatusBadge';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import ReplayPageHeader from '../../components/ReplayPageHeader';
import { formatDatetime } from '../../components/TableEllipsisCell';
import { ONNX_TASK_TYPE, buildHbmTaskDetailPath, buildOnnxSetsPath } from '../../constants/simulation';
import {
  formatOnnxReplayConfigLabel,
  useOnnxReplayConfigs,
} from '../../hooks/useOnnxReplayConfigs';
import { usePageQuery } from '../../hooks/usePageQuery';
import { getModelCategory, MODEL_CATEGORY_OPTIONS } from '../../utils/modelCategory';
import type { ScenarioSet } from '../../types';
import type {
  CreateTaskRequest,
  ReplayEvaluationCase,
  ReplayEvaluationTask,
  ReplayEvaluationType,
  ModelVersion,
  ReplayRunMode,
  ReplayModelExecutionDetail,
  ReplayTask,
  TaskStatus,
} from '../../types/onnxReplay';
import {
  ONNX_TASK_STATUS_META,
  deriveOnnxTaskCaseCounts,
  deriveOnnxTaskProgressSplit,
  isOnnxTaskArtifactsArchived,
} from '../../utils/onnxReplayDisplay';

const { Text } = Typography;
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];
const DEFAULT_CONFIG_KEY = '__CONTAINER_DEFAULT__';
const REPLAY_MODE_OPTIONS = [
  { label: 'ONNX 回灌', value: 'ONNX' },
  { label: 'BC 回灌', value: 'BC' },
  { label: 'HBM 回灌', value: 'HBM' },
];
const EVALUATION_TYPE_OPTIONS = [
  { label: 'ONNX + BC 评测回灌', value: 'ONNX_BC' },
  { label: 'ONNX + HBM 评测回灌', value: 'ONNX_HBM' },
];
type TaskListFilter =
  | { kind: 'all' }
  | { kind: 'status'; status: TaskStatus }
  | { kind: 'archived' };

const TASK_LIST_FILTERS: TaskListFilter[] = [
  { kind: 'all' },
  { kind: 'status', status: 'RUNNING' },
  { kind: 'status', status: 'QUEUED' },
  { kind: 'status', status: 'FAILED' },
  { kind: 'status', status: 'SUCCEEDED' },
  { kind: 'status', status: 'CANCELLED' },
  { kind: 'archived' },
];

function parseTaskListFilter(params: URLSearchParams): TaskListFilter {
  if (params.get('archived') === '1' || params.get('artifactsArchived') === 'true') {
    return { kind: 'archived' };
  }
  // Alias for deep-links / bookmarks: ?retryable=1 → failed tasks needing re-run.
  if (params.get('retryable') === '1' || params.get('retryable') === 'true') {
    return { kind: 'status', status: 'FAILED' };
  }
  const raw = params.get('status');
  const allowed: TaskStatus[] = ['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED'];
  if (raw && allowed.includes(raw as TaskStatus)) {
    return { kind: 'status', status: raw as TaskStatus };
  }
  return { kind: 'all' };
}

function taskListFilterKey(filter: TaskListFilter): string {
  if (filter.kind === 'status') return filter.status;
  return filter.kind;
}

function taskListFilterLabel(filter: TaskListFilter): string {
  if (filter.kind === 'all') return '全部';
  if (filter.kind === 'archived') return '已归档';
  if (filter.status === 'FAILED') return '失败·待重试';
  return ONNX_TASK_STATUS_META[filter.status].text;
}

interface SingleTaskDraft {
  runMode: 'ONNX' | 'BC' | 'HBM';
  modelVersionId?: string;
  configPath?: string;
  artifactId?: string;
}

interface CreateFormValues {
  name?: string;
  scenarioSetIds?: string[];
  evaluationType?: 'ONNX_BC' | 'ONNX_HBM';
  serialExecution?: boolean;
  tasks?: SingleTaskDraft[];
}

const evaluationTasks = (type: CreateFormValues['evaluationType']): SingleTaskDraft[] => [
  { runMode: 'ONNX' },
  { runMode: type === 'ONNX_HBM' ? 'HBM' : 'BC' },
];

export default function OnnxReplayTasksPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { message, modal } = App.useApp();
  const taskCategory = searchParams.get('category') === 'evaluation' ? 'evaluation' : 'single';
  const selectedEvaluationType = searchParams.get('evaluationType') === 'ONNX_HBM'
    ? 'ONNX_HBM' as const
    : searchParams.get('evaluationType') === 'ONNX_BC' ? 'ONNX_BC' as const : undefined;
  const selectedRunMode: ReplayRunMode | 'ALL' = ['ONNX', 'BC', 'HBM'].includes(searchParams.get('mode') ?? '')
    ? (searchParams.get('mode') as ReplayRunMode)
    : 'ALL';
  const selectedModelType = searchParams.get('modelType') || 'ALL';
  const { configs, loading: configsLoading } = useOnnxReplayConfigs(true);
  const [form] = Form.useForm<CreateFormValues>();
  const [keywordInput, setKeywordInput] = useState('');
  const [keyword, setKeyword] = useState('');
  const [listFilter, setListFilter] = useState<TaskListFilter>(() => parseTaskListFilter(searchParams));
  const [batchId, setBatchId] = useState<string | undefined>(() => searchParams.get('batchId') || undefined);
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [cancellingBatch, setCancellingBatch] = useState(false);
  const [retryingTaskId, setRetryingTaskId] = useState<string>();
  const [batchRetrying, setBatchRetrying] = useState(false);
  const [selectedFailedKeys, setSelectedFailedKeys] = useState<string[]>([]);
  const [presetModelSelectionLocked, setPresetModelSelectionLocked] = useState(false);
  const [presetArtifacts, setPresetArtifacts] = useState<Array<{ id: string; type: ReplayRunMode; uri: string }>>([]);
  const [presetBagIds, setPresetBagIds] = useState<number[]>();
  const [models, setModels] = useState<ModelVersion[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelDetail, setModelDetail] = useState<ReplayModelExecutionDetail>();
  const [modelDetailOpen, setModelDetailOpen] = useState(false);
  const [modelDetailLoading, setModelDetailLoading] = useState(false);
  const [scenarioSets, setScenarioSets] = useState<ScenarioSet[]>([]);
  const [setsLoading, setSetsLoading] = useState(false);
  const status = listFilter.kind === 'status' ? listFilter.status : undefined;
  const artifactsArchived = listFilter.kind === 'archived' ? true : undefined;
  const failedFilterActive = listFilter.kind === 'status' && listFilter.status === 'FAILED';

  const showModelDetail = async (taskId: string) => {
    setModelDetail(undefined);
    setModelDetailOpen(true);
    setModelDetailLoading(true);
    try {
      setModelDetail(await fetchReplayModelExecutionDetail(taskId));
    } catch (error) {
      message.error(error instanceof Error ? error.message : '模型详情加载失败');
      setModelDetailOpen(false);
    } finally {
      setModelDetailLoading(false);
    }
  };

  const loader = useCallback(
    (page: number, pageSize: number) => taskCategory === 'evaluation'
      ? Promise.resolve({ records: [], total: 0, totalPages: 0, page, pageSize })
      : fetchOnnxReplayTasks({
        page,
        pageSize,
        keyword: keyword || undefined,
        status,
        batchId: batchId || undefined,
        taskCategory,
        runMode: taskCategory === 'single' && selectedRunMode !== 'ALL' ? selectedRunMode : undefined,
        modelType: taskCategory === 'single' && selectedModelType !== 'ALL' ? selectedModelType : undefined,
        artifactsArchived,
        }),
    [keyword, status, batchId, taskCategory, selectedRunMode, selectedModelType, artifactsArchived],
  );
  const {
    records,
    total,
    page,
    pageSize,
    loading,
    setPage,
    setPageSize,
    reload,
  } = usePageQuery<ReplayTask>(loader, [keyword, status, batchId, taskCategory, selectedRunMode, selectedModelType, artifactsArchived]);

  const evaluationLoader = useCallback(
    (nextPage: number, nextPageSize: number) => fetchReplayEvaluationTasks({
      page: nextPage,
      pageSize: nextPageSize,
      keyword: keyword || undefined,
      status,
      evaluationType: selectedEvaluationType,
    }),
    [keyword, status, selectedEvaluationType],
  );
  const evaluationQuery = usePageQuery<ReplayEvaluationTask>(
    evaluationLoader,
    [keyword, status, selectedEvaluationType],
  );

  const switchRunMode = (runMode: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('category', 'single');
    next.set('mode', runMode);
    setSearchParams(next, { replace: true });
    setPage(1);
  };

  const switchModelType = (modelType: string) => {
    const next = new URLSearchParams(searchParams);
    if (modelType === 'ALL') next.delete('modelType');
    else next.set('modelType', modelType);
    setSearchParams(next, { replace: true });
    setPage(1);
  };

  const switchEvaluationType = (evaluationType: string) => {
    const next = new URLSearchParams(searchParams);
    if (evaluationType === 'ALL') next.delete('evaluationType');
    else next.set('evaluationType', evaluationType);
    setSearchParams(next, { replace: true });
    evaluationQuery.setPage(1);
  };

  const handleRetryFailed = useCallback(
    (record: ReplayTask) => {
      modal.confirm({
        title: `重试失败任务「${record.name}」？`,
        content:
          '将重置失败的 Case 并重新提交流水线；已成功的 Case 不会重跑。未提交的 Pending 会继续排队。',
        okText: '重试',
        cancelText: '取消',
        onOk: async () => {
          setRetryingTaskId(record.id);
          try {
            await retryOnnxReplayTask(record.id);
            message.success('已重新排队，流水线将在后台提交');
            await reload();
          } catch (requestError) {
            message.error(
              requestError instanceof Error ? requestError.message : '重试失败',
            );
            throw requestError;
          } finally {
            setRetryingTaskId(undefined);
          }
        },
      });
    },
    [message, modal, reload],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = await fetchOnnxReplayModels({ page: 1, pageSize: 200 });
        if (!cancelled) {
          setModels(result.records ?? []);
        }
      } catch {
        // List can still render with ids; create-modal reload will retry.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const modelById = useMemo(() => {
    const map = new Map<string, ModelVersion>();
    (models ?? []).forEach((item) => map.set(item.id, item));
    return map;
  }, [models]);

  const recordsRef = useRef(records);
  recordsRef.current = records;
  const pollingRef = useRef(false);

  // Poll quietly while tab is visible; avoid recreating timers on every records update
  // and skip overlapping reloads that used to pile up until the tab crashed.
  useEffect(() => {
    const tick = async () => {
      if (document.visibilityState === 'hidden' || pollingRef.current) {
        return;
      }
      const hasActive = (recordsRef.current ?? []).some(
        (item) => item.status === 'RUNNING' || item.status === 'QUEUED',
      );
      if (!hasActive) {
        return;
      }
      pollingRef.current = true;
      try {
        await reload({ quiet: true });
      } finally {
        pollingRef.current = false;
      }
    };
    const timer = window.setInterval(() => {
      void tick();
    }, 10_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void tick();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [reload]);

  const evaluationRecordsRef = useRef(evaluationQuery.records);
  evaluationRecordsRef.current = evaluationQuery.records;
  const evaluationPollingRef = useRef(false);
  useEffect(() => {
    if (taskCategory !== 'evaluation') return undefined;
    const tick = async () => {
      if (document.visibilityState === 'hidden' || evaluationPollingRef.current) return;
      const hasActive = (evaluationRecordsRef.current ?? []).some(
        (item) => item.status === 'RUNNING' || item.status === 'QUEUED',
      );
      if (!hasActive) return;
      evaluationPollingRef.current = true;
      try {
        await evaluationQuery.reload({ quiet: true });
      } finally {
        evaluationPollingRef.current = false;
      }
    };
    const timer = window.setInterval(() => void tick(), 10_000);
    return () => window.clearInterval(timer);
  }, [evaluationQuery.reload, taskCategory]);

  const applyBatchFilter = (nextBatchId?: string) => {
    setPage(1);
    setBatchId(nextBatchId);
    const next = new URLSearchParams(searchParams);
    if (nextBatchId) {
      next.set('batchId', nextBatchId);
    } else {
      next.delete('batchId');
    }
    setSearchParams(next, { replace: true });
  };
  const openCreate = useCallback(
    async (options?: {
      presetModelId?: string;
      presetConfigPath?: string;
      presetArtifactId?: string;
      presetArtifactUri?: string;
      presetRunMode?: 'ONNX' | 'BC' | 'HBM';
      presetTasks?: SingleTaskDraft[];
      presetArtifacts?: Array<{ id: string; type: ReplayRunMode; uri: string }>;
      presetSetIds?: string[];
      presetBagIds?: number[];
      taskCategory?: 'single' | 'evaluation';
      evaluationType?: CreateFormValues['evaluationType'];
    }) => {
      const evaluationType = options?.evaluationType ?? 'ONNX_BC';
      const presetMode = options?.presetRunMode
        ?? (selectedRunMode === 'ONNX' || selectedRunMode === 'BC' || selectedRunMode === 'HBM'
          ? selectedRunMode
          : 'ONNX');
      const initialTasks = options?.presetTasks?.length
        ? options.presetTasks
        : taskCategory === 'evaluation'
          ? evaluationTasks(evaluationType)
          : [{
              runMode: presetMode,
              modelVersionId: options?.presetModelId,
              configPath: options?.presetConfigPath,
              artifactId: options?.presetArtifactId,
            }];
      setModalOpen(true);
      setPresetModelSelectionLocked(initialTasks.every((item) => item.modelVersionId && item.artifactId));
      setPresetBagIds(options?.presetBagIds);
      setPresetArtifacts(options?.presetArtifacts ?? (options?.presetArtifactId && options.presetRunMode ? [{
        id: options.presetArtifactId,
        type: options.presetRunMode,
        uri: options.presetArtifactUri ?? options.presetArtifactId,
      }] : []));
      form.setFieldsValue({
        name: undefined,
        scenarioSetIds: options?.presetSetIds ?? [],
        evaluationType: taskCategory === 'evaluation' ? evaluationType : undefined,
        tasks: initialTasks,
        serialExecution: true,
      });
      setModelsLoading(true);
      setSetsLoading(true);
      try {
        const [modelResult, setResult] = await Promise.all([
          fetchOnnxReplayModels({ page: 1, pageSize: 100 }),
          fetchScenarioSets({ page: 1, pageSize: 100, taskType: ONNX_TASK_TYPE }),
        ]);
        const modelRecords = modelResult.records ?? [];
        const setRecords = setResult.records ?? [];
        setModels(modelRecords);
        setScenarioSets(setRecords);
        form.setFieldsValue({ tasks: initialTasks.map((item) => ({
          ...item,
          configPath: item.configPath || modelRecords
            .find((model) => model.id === item.modelVersionId)?.configPath?.trim() || undefined,
        })) });
        if (options?.presetSetIds?.length) {
          const validIds = options.presetSetIds.filter((id) =>
            setRecords.some((item) => item.id === id),
          );
          form.setFieldsValue({ scenarioSetIds: validIds });
        }
      } catch (requestError) {
        message.error(
          `加载失败：${requestError instanceof Error ? requestError.message : '请求失败'}`,
        );
      } finally {
        setModelsLoading(false);
        setSetsLoading(false);
      }
    },
    [form, message, selectedRunMode, taskCategory],
  );

  useEffect(() => {
    const batchFromQuery = searchParams.get('batchId');
    setBatchId(batchFromQuery || undefined);
    setListFilter(parseTaskListFilter(searchParams));
  }, [searchParams]);

  const applyListFilter = (nextFilter: TaskListFilter) => {
    setPage(1);
    evaluationQuery.setPage(1);
    setSelectedFailedKeys([]);
    setListFilter(nextFilter);
    const next = new URLSearchParams(searchParams);
    next.delete('status');
    next.delete('archived');
    next.delete('artifactsArchived');
    next.delete('retryable');
    if (nextFilter.kind === 'status') {
      next.set('status', nextFilter.status);
      if (nextFilter.status === 'FAILED') {
        next.set('retryable', '1');
      }
    } else if (nextFilter.kind === 'archived') {
      next.set('archived', '1');
    }
    setSearchParams(next, { replace: true });
  };

  const handleBatchRetryFailed = useCallback(async () => {
    const ids = selectedFailedKeys.filter(Boolean);
    if (ids.length === 0) {
      message.warning('请先勾选需要重试的失败任务');
      return;
    }
    modal.confirm({
      title: `批量重试 ${ids.length} 个失败任务？`,
      content: '将重置各任务中失败的 Case 并重新排队；已成功的 Case 不会重跑。',
      okText: '批量重试',
      cancelText: '取消',
      onOk: async () => {
        setBatchRetrying(true);
        let ok = 0;
        const failures: string[] = [];
        try {
          for (const id of ids) {
            try {
              await retryOnnxReplayTask(id);
              ok += 1;
            } catch (requestError) {
              failures.push(
                requestError instanceof Error ? requestError.message : String(id),
              );
            }
          }
          if (ok > 0) {
            message.success(`已重新排队 ${ok} 个任务`);
          }
          if (failures.length > 0) {
            message.error(`部分失败：${failures.slice(0, 3).join('；')}`);
          }
          setSelectedFailedKeys([]);
          await reload();
        } finally {
          setBatchRetrying(false);
        }
      },
    });
  }, [message, modal, reload, selectedFailedKeys]);

  useEffect(() => {
    const modelId = searchParams.get('modelId');
    const configPath = searchParams.get('configPath');
    const artifactIds = searchParams.getAll('artifactId');
    const artifactTypes = searchParams.getAll('artifactType');
    const artifactUris = searchParams.getAll('artifactUri');
    const setIdParam = searchParams.get('setId');
    const bagIdsParam = searchParams.get('bagIds');
    const createRequested = searchParams.get('create') === '1';
    if (!modelId && !setIdParam && !createRequested) return;

    const next = new URLSearchParams(searchParams);
    next.delete('modelId');
    next.delete('configPath');
    next.delete('artifactId');
    next.delete('artifactType');
    next.delete('artifactUri');
    next.delete('setId');
    next.delete('bagIds');
    next.delete('create');
    next.delete('evaluationType');
    setSearchParams(next, { replace: true });

    const presetSetIds = setIdParam
      ? setIdParam.split(',').map((item) => item.trim()).filter(Boolean)
      : undefined;
    void openCreate({
      presetModelId: modelId || undefined,
      presetConfigPath: configPath || undefined,
      presetArtifactId: artifactIds[0] || undefined,
      presetArtifactUri: artifactUris[0] || undefined,
      presetRunMode: ['ONNX', 'BC', 'HBM'].includes(artifactTypes[0] ?? '')
        ? artifactTypes[0] as 'ONNX' | 'BC' | 'HBM'
        : selectedRunMode === 'ALL' || selectedRunMode === 'COMPARE' ? undefined : selectedRunMode,
      presetTasks: artifactIds.map((artifactId, index) => ({
        runMode: artifactTypes[index] as 'ONNX' | 'BC' | 'HBM',
        modelVersionId: modelId || undefined,
        configPath: configPath || undefined,
        artifactId,
      })),
      presetArtifacts: artifactIds.map((artifactId, index) => ({
        id: artifactId,
        type: artifactTypes[index] as ReplayRunMode,
        uri: artifactUris[index] || artifactId,
      })),
      presetSetIds,
      presetBagIds: bagIdsParam
        ? bagIdsParam.split(',').map(Number).filter((id) => Number.isFinite(id))
        : undefined,
      evaluationType: searchParams.get('evaluationType') === 'ONNX_HBM' ? 'ONNX_HBM' : 'ONNX_BC',
    });
  }, [openCreate, searchParams, selectedRunMode, setSearchParams]);

  const submit = async () => {
    const values = await form.validateFields();
    const taskDrafts = values.tasks ?? [];
    const setIds = values.scenarioSetIds ?? [];
    if (!setIds.length) {
      message.error('请至少选择一个场景集');
      return;
    }
    if (!values.name?.trim()) {
      return;
    }
    if (!taskDrafts.length) {
      message.error('请至少添加一个单回灌任务');
      return;
    }

    const nameMap = Object.fromEntries(scenarioSets.map((set) => [set.id, set.name]));
    const baseName = values.name.trim();
    const taskCount = setIds.length * taskDrafts.length;
    const sharedBatchId = taskCount > 1 ? crypto.randomUUID() : undefined;

    setSubmitting(true);
    try {
      if (taskCategory === 'evaluation') {
        const [onnx, target] = taskDrafts;
        if (!onnx?.modelVersionId || !onnx.artifactId || !target?.modelVersionId || !target.artifactId) {
          message.error('请完整选择两条回灌链路的模型、配置和产物');
          return;
        }
        const evaluationType = values.evaluationType ?? 'ONNX_BC';
        let lastEvaluation: ReplayEvaluationTask | undefined;
        for (const setId of setIds) {
          const setName = nameMap[setId] ?? setId;
          lastEvaluation = await createReplayEvaluationTask({
            name: setIds.length > 1 ? `${baseName} · ${setName}` : baseName,
            sceneSetId: Number(setId),
            bagIds: presetBagIds,
            serialExecution: values.serialExecution !== false,
            evaluationType,
            onnx: {
              modelVersionId: onnx.modelVersionId,
              modelArtifactId: onnx.artifactId,
              configPath: onnx.configPath === DEFAULT_CONFIG_KEY ? undefined : onnx.configPath,
            },
            target: {
              modelVersionId: target.modelVersionId,
              modelArtifactId: target.artifactId,
              configPath: target.configPath === DEFAULT_CONFIG_KEY ? undefined : target.configPath,
            },
          });
        }
        message.success(setIds.length === 1 ? '评测任务创建成功' : `已创建 ${setIds.length} 个评测任务`);
        setModalOpen(false);
        setPresetModelSelectionLocked(false);
        form.resetFields();
        if (lastEvaluation && setIds.length === 1) {
          navigate(`/sim/onnx-replay/evaluation-tasks/${lastEvaluation.id}`);
        } else {
          await evaluationQuery.reload();
        }
        return;
      }
      let lastTask: ReplayTask | undefined;
      for (const setId of setIds) {
        const setName = nameMap[setId] ?? setId;
        for (const draft of taskDrafts) {
          const suffix = [setIds.length > 1 ? setName : '', taskDrafts.length > 1 ? draft.runMode : '']
            .filter(Boolean)
            .join(' · ');
          const taskName = suffix ? `${baseName} · ${suffix}` : baseName;
          const body: CreateTaskRequest = {
            name: taskName,
            modelVersionId: draft.modelVersionId,
            sceneSetId: Number(setId),
            bagIds: presetBagIds,
            batchId: sharedBatchId,
            serialExecution: values.serialExecution !== false,
            configPath: draft.configPath === DEFAULT_CONFIG_KEY ? undefined : draft.configPath,
            modelArtifactId: draft.artifactId,
            runMode: draft.runMode,
          };
          lastTask = await createOnnxReplayTask(body);
        }
      }
      message.success(taskCount === 1 ? '回灌任务创建成功' : `已创建 ${taskCount} 个回灌任务`);
      setModalOpen(false);
      setPresetModelSelectionLocked(false);
      form.resetFields();
      if (lastTask && taskCount === 1) {
        navigate(
          taskDrafts[0].runMode === 'HBM'
            ? buildHbmTaskDetailPath(lastTask.id)
            : `/sim/onnx-replay/tasks/${lastTask.id}`,
        );
      } else if (sharedBatchId) {
        applyBatchFilter(sharedBatchId);
        await reload();
      } else {
        await reload();
      }
    } catch (requestError) {
      message.error(requestError instanceof Error ? requestError.message : '任务创建失败');
    } finally {
      setSubmitting(false);
    }
  };

  const evaluationColumns: ColumnsType<ReplayEvaluationTask> = [
    {
      title: '任务名称',
      dataIndex: 'name',
      width: 240,
      render: (value: string, record) => (
        <Link to={`/sim/onnx-replay/evaluation-tasks/${record.id}`}>{value}</Link>
      ),
    },
    {
      title: '评测类型',
      dataIndex: 'evaluationType',
      width: 140,
      render: (value: ReplayEvaluationType) => (
        <Tag color={value === 'ONNX_HBM' ? 'orange' : 'purple'}>
          {value === 'ONNX_HBM' ? 'ONNX + HBM' : 'ONNX + BC'}
        </Tag>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 130,
      render: (value: TaskStatus) => {
        const meta = taskStatusMeta(value);
        return <OnnxStatusBadge text={meta.text} tone={meta.tone} pulse={value === 'RUNNING' || value === 'QUEUED'} />;
      },
    },
    {
      title: '三阶段进度',
      width: 430,
      render: (_, record) => <EvaluationProgress task={record} />,
    },
    {
      title: 'Case 数',
      width: 100,
      render: (_, record) => record.cases.length,
    },
    {
      title: '模型版本',
      width: 250,
      render: (_, record) => {
        const targetType = record.evaluationType === 'ONNX_HBM' ? 'HBM' : 'BC';
        return (
          <div className="replay-evaluation-model-versions">
            <EvaluationModelVersionLine
              replayType="ONNX"
              modelType={record.onnxModel?.modelType}
              version={record.onnxModel?.modelVersion}
            />
            <EvaluationModelVersionLine
              replayType={targetType}
              modelType={record.targetModel?.modelType}
              version={record.targetModel?.modelVersion}
            />
          </div>
        );
      },
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      width: 170,
      render: (value: string) => formatDatetime(value),
    },
    {
      title: '操作',
      width: 100,
      render: (_, record) => (
        <Link to={`/sim/onnx-replay/evaluation-tasks/${record.id}`}>查看详情</Link>
      ),
    },
  ];

  const columns: ColumnsType<ReplayTask> = [
    {
      title: '任务名称',
      dataIndex: 'name',
      width: 210,
      fixed: 'left',
      render: (value: string, record) => (
        <Link to={record.runMode === 'HBM' ? buildHbmTaskDetailPath(record.id) : `/sim/onnx-replay/tasks/${record.id}`}>
          {value}
        </Link>
      ),
    },
    {
      title: '批次',
      dataIndex: 'batchId',
      width: 140,
      render: (value?: string | null) =>
        value ? (
          <Button
            type="link"
            size="small"
            style={{ padding: 0 }}
            onClick={() => applyBatchFilter(value)}
            title={value}
          >
            {shortBatchId(value)}
          </Button>
        ) : (
          <Text type="secondary">-</Text>
        ),
    },
    {
      title: '回灌类型',
      dataIndex: 'runMode',
      width: 110,
      render: (value?: ReplayRunMode) => {
        const color = value === 'ONNX' ? 'blue' : value === 'BC' ? 'purple' : value === 'HBM' ? 'orange' : 'default';
        return <Tag color={color}>{value || '-'}</Tag>;
      },
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 200,
      render: (value: TaskStatus, record) => {
        const meta = taskStatusMeta(value);
        return (
        <Space size={6} wrap>
          <OnnxStatusBadge
            text={meta.text}
            tone={meta.tone}
            pulse={value === 'RUNNING' || value === 'QUEUED'}
          />
          {record.serialExecution !== false && (
            <OnnxStatusBadge text="串行" tone="muted" />
          )}
          {isOnnxTaskArtifactsArchived(record) && (
            <OnnxStatusBadge text="已归档" tone="muted" />
          )}
        </Space>
        );
      },
    },
    {
      title: '进度',
      width: 200,
      render: (_, record) => {
        const running = record.status === 'RUNNING' || record.status === 'QUEUED';
        const counts = deriveOnnxTaskCaseCounts(record);
        const split = deriveOnnxTaskProgressSplit(record);
        const tone =
          counts.failed > 0 && counts.succeeded > 0
            ? 'warning'
            : taskStatusMeta(record.status).tone;
        const tip = `成功 ${counts.succeeded} · 失败 ${counts.failed}${
          counts.cancelled ? ` · 取消 ${counts.cancelled}` : ''
        } · 共 ${counts.total}`;
        return (
          <span title={tip}>
            <Progress
              className={`onnx-progress--${tone}${running ? ' onnx-progress--active' : ''}`}
              percent={split.percent}
              size="small"
              status={
                counts.failed > 0 && counts.succeeded === 0
                  ? 'exception'
                  : running
                    ? 'active'
                    : undefined
              }
              success={{
                percent: split.successPercent,
                strokeColor: 'var(--onnx-success, #00b42a)',
              }}
              strokeColor={
                counts.failed > 0 ? 'var(--onnx-danger, #f53f3f)' : undefined
              }
              format={() => split.label}
            />
          </span>
        );
      },
    },
    {
      title: 'Case 数',
      width: 140,
      render: (_, record) => {
        const counts = deriveOnnxTaskCaseCounts(record);
        if (counts.total === 0) return 0;
        if (counts.succeeded + counts.failed + counts.cancelled > 0) {
          return (
            <Text
              title={`成功 ${counts.succeeded} · 失败 ${counts.failed}${
                counts.cancelled ? ` · 取消 ${counts.cancelled}` : ''
              }`}
            >
              {counts.total}
              <Text type="secondary">
                {' '}
                · {counts.succeeded}/{counts.failed}
              </Text>
            </Text>
          );
        }
        if (record.serialExecution !== false && counts.pending > 0) {
          return (
            <Text title={`Pending ${counts.pending}`}>
              {counts.total}
              <Text type="secondary"> · P{counts.pending}</Text>
            </Text>
          );
        }
        return counts.total;
      },
    },
    {
      title: '模型类型',
      width: 110,
      render: (_, record) => {
        const model = record.modelVersionId ? modelById.get(record.modelVersionId) : undefined;
        const category = model
          ? getModelCategory(model)
          : getModelCategory({ name: record.modelName || '-', modelType: record.modelName });
        return <Tag color="geekblue">{category}</Tag>;
      },
    },
    {
      title: '模型版本',
      dataIndex: 'modelVersionId',
      width: 220,
      render: (_: string, record) => (
        <Button type="link" size="small" style={{ padding: 0 }} onClick={() => showModelDetail(record.id)}>
          查看详情
        </Button>
      ),
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      width: 170,
      render: (value: string) => formatDatetime(value),
    },
    {
      title: '操作',
      width: 120,
      fixed: 'right',
      render: (_, record) => (
        <Space size={0}>
          {record.status === 'FAILED' ? (
            <Button
              type="link"
              size="small"
              icon={<RedoOutlined />}
              loading={retryingTaskId === record.id}
              onClick={() => handleRetryFailed(record)}
            >
              重试
            </Button>
          ) : (
            <Text type="secondary">-</Text>
          )}
        </Space>
      ),
    },
  ];

  return (
    <div className="page-stack onnx-replay-page">
      <PageBreadcrumb
        items={[
          { title: '仿真任务' },
          { title: '模型回灌与评测', path: '/sim/onnx-replay' },
          { title: '回灌任务' },
        ]}
      />
      <div className="onnx-model-vault onnx-replay-unified-section">
        <ReplayPageHeader
          eyebrow={taskCategory === 'evaluation' ? 'Evaluation Replay' : 'Single Replay'}
          title={taskCategory === 'evaluation' ? '评测回灌任务' : '单回灌任务'}
          description={taskCategory === 'evaluation' ? '配置 ONNX + BC 或 ONNX + HBM 双链路回灌与对比评测。' : '按回灌类型查看和创建任务。'}
        />

      <Card className="table-card">
        <div className="onnx-replay-toolbar" style={{ marginBottom: 12 }}>
          <Space wrap>
            {taskCategory === 'evaluation' && (
              <Select
                value={selectedEvaluationType ?? 'ALL'}
                onChange={switchEvaluationType}
                style={{ width: 170 }}
                options={[
                  { label: '全部评测类型', value: 'ALL' },
                  ...EVALUATION_TYPE_OPTIONS,
                ]}
              />
            )}
            {taskCategory === 'single' && (
              <Select
                value={selectedModelType}
                onChange={switchModelType}
                style={{ width: 150 }}
                options={[
                  { label: '全部模型类型', value: 'ALL' },
                  ...MODEL_CATEGORY_OPTIONS.map((value) => ({ label: value, value })),
                ]}
              />
            )}
            {taskCategory === 'single' && (
              <Select
                value={selectedRunMode}
                onChange={switchRunMode}
                style={{ width: 150 }}
                options={[
                  { label: '全部回灌类型', value: 'ALL' },
                  { label: 'ONNX 回灌', value: 'ONNX' },
                  { label: 'BC 回灌', value: 'BC' },
                  { label: 'HBM 回灌', value: 'HBM' },
                ]}
              />
            )}
            <Input.Search
              allowClear
              placeholder="搜索任务名称"
              value={keywordInput}
              onChange={(event) => setKeywordInput(event.target.value)}
              onSearch={(value) => {
                setPage(1);
                evaluationQuery.setPage(1);
                setKeyword(value.trim());
              }}
              style={{ width: 240 }}
            />
            {batchId && (
              <Space size={4}>
                <Text type="secondary">批次筛选：</Text>
                <Text code title={batchId}>
                  {shortBatchId(batchId)}
                </Text>
                <Button size="small" onClick={() => applyBatchFilter(undefined)}>
                  清除
                </Button>
              </Space>
            )}
          </Space>
          <Space wrap>
            <Button
              icon={<ReloadOutlined />}
              onClick={() => taskCategory === 'evaluation' ? evaluationQuery.reload() : reload()}
            >
              刷新
            </Button>
            <Button onClick={() => navigate(buildOnnxSetsPath())}>管理数据集</Button>
            {batchId && (
              <Button
                danger
                icon={<CloseCircleOutlined />}
                loading={cancellingBatch}
                onClick={() => {
                  modal.confirm({
                    title: '确认停止任务组？',
                    content:
                      '将取消当前批次下所有未结束的回灌任务；流水线实例会在后台逐个终止。已完成的任务不受影响。',
                    okText: '停止任务组',
                    okButtonProps: { danger: true },
                    cancelText: '返回',
                    onOk: async () => {
                      setCancellingBatch(true);
                      try {
                        const result = await cancelOnnxReplayBatch(batchId);
                        message.success(
                          `停止已受理：已标记取消 ${result.cancelledCount} 个任务` +
                            (result.skippedTerminalCount > 0
                              ? `，跳过已结束 ${result.skippedTerminalCount} 个`
                              : '') +
                            '；流水线终止在后台进行',
                        );
                        reload();
                      } catch (requestError) {
                        message.error(
                          requestError instanceof Error ? requestError.message : '停止任务组失败',
                        );
                      } finally {
                        setCancellingBatch(false);
                      }
                    },
                  });
                }}
              >
                停止任务组
              </Button>
            )}
            <Button type="primary" onClick={() => void openCreate()}>
              创建任务
            </Button>
          </Space>
        </div>

        <div className="onnx-status-filter onnx-status-filter--below-toolbar">
            {TASK_LIST_FILTERS.filter((item) => taskCategory === 'single' || item.kind !== 'archived').map((item) => {
              const key = taskListFilterKey(item);
              const active = taskListFilterKey(listFilter) === key;
              return (
                <button
                  key={key}
                  type="button"
                  className={`onnx-status-chip${active ? ' is-active' : ''}`}
                  onClick={() => applyListFilter(item)}
                >
                  {taskListFilterLabel(item)}
                </button>
              );
            })}
        </div>

        {taskCategory === 'single' && failedFilterActive && (
          <div style={{ marginBottom: 12 }}>
            <Space wrap>
              <Text type="secondary">
                当前为失败·待重试列表，可勾选后批量重跑
                {selectedFailedKeys.length > 0 ? `（已选 ${selectedFailedKeys.length}）` : ''}
              </Text>
              <Button
                type="primary"
                icon={<RedoOutlined />}
                disabled={selectedFailedKeys.length === 0}
                loading={batchRetrying}
                onClick={() => void handleBatchRetryFailed()}
              >
                重试所选
              </Button>
              {selectedFailedKeys.length > 0 && (
                <Button size="small" onClick={() => setSelectedFailedKeys([])}>
                  清除选择
                </Button>
              )}
            </Space>
          </div>
        )}

        {taskCategory === 'evaluation' ? (
          <Table<ReplayEvaluationTask>
            className="scrollable-data-table"
            rowKey="id"
            loading={evaluationQuery.loading}
            columns={evaluationColumns}
            dataSource={evaluationQuery.records ?? []}
            scroll={{ x: 1480 }}
            pagination={{
              current: evaluationQuery.page,
              pageSize: evaluationQuery.pageSize,
              total: evaluationQuery.total,
              showSizeChanger: true,
              pageSizeOptions: PAGE_SIZE_OPTIONS,
              showTotal: (count) => `共 ${count} 条`,
              onChange: (nextPage, nextPageSize) => {
                if (nextPageSize !== evaluationQuery.pageSize) {
                  evaluationQuery.setPage(1);
                  evaluationQuery.setPageSize(nextPageSize);
                } else {
                  evaluationQuery.setPage(nextPage);
                }
              },
            }}
          />
        ) : (
          <Table<ReplayTask>
            className="scrollable-data-table"
            rowKey="id"
            loading={loading}
            columns={columns}
            dataSource={records ?? []}
            scroll={{ x: 1280 }}
            rowSelection={
              failedFilterActive
                ? {
                    selectedRowKeys: selectedFailedKeys,
                    onChange: (keys) => setSelectedFailedKeys(keys.map(String)),
                    getCheckboxProps: (record) => ({
                      disabled: record.status !== 'FAILED',
                    }),
                  }
                : undefined
            }
            pagination={{
              current: page,
              pageSize,
              total,
              showSizeChanger: true,
              pageSizeOptions: PAGE_SIZE_OPTIONS,
              showTotal: (count) => `共 ${count} 条`,
              onChange: (nextPage, nextPageSize) => {
                if (nextPageSize !== pageSize) {
                  setPage(1);
                  setPageSize(nextPageSize);
                  return;
                }
                setPage(nextPage);
              },
            }}
          />
        )}
      </Card>
      </div>

      <Modal
        title="模型详情"
        open={modelDetailOpen}
        footer={null}
        onCancel={() => setModelDetailOpen(false)}
        destroyOnClose
        width={620}
      >
        <Spin spinning={modelDetailLoading}>
          {modelDetail && (
            <Descriptions bordered column={1} size="small" labelStyle={{ width: 140 }}>
              <Descriptions.Item label="模型类型">
                <Tag color="geekblue">{modelDetail.modelType || '-'}</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="版本号">
                <Text strong>{modelDetail.modelVersion || '-'}</Text>
              </Descriptions.Item>
              <Descriptions.Item label="配置 YAML">
                <Text code>{modelDetail.configPath || '无 YAML 配置'}</Text>
              </Descriptions.Item>
              <Descriptions.Item label="模型产物">
                {modelDetail.modelArtifactName || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="模型产物 MD5">
                <Text code copyable={Boolean(modelDetail.modelContentMd5)}>
                  {modelDetail.modelContentMd5 || '-'}
                </Text>
              </Descriptions.Item>
            </Descriptions>
          )}
        </Spin>
      </Modal>

      <Modal
        className="onnx-replay-task-modal"
        title={taskCategory === 'evaluation' ? '创建评测回灌任务' : '创建单回灌任务'}
        width={taskCategory === 'evaluation' ? 920 : 640}
        open={modalOpen}
        forceRender
        confirmLoading={submitting}
        okText="创建并执行"
        destroyOnHidden
        onOk={() => void submit()}
        onCancel={() => {
          setModalOpen(false);
          setPresetModelSelectionLocked(false);
        }}
      >
        <Form
          form={form}
          layout="vertical"
          preserve={false}
          initialValues={{
            tasks: [{ runMode: 'ONNX' }],
            evaluationType: 'ONNX_BC',
            serialExecution: true,
          }}
        >
          <Form.Item name="name" label="任务名称" rules={[{ required: true, whitespace: true }]}>
            <Input placeholder="问题数据快速回灌" />
          </Form.Item>
          <Form.Item
            name="scenarioSetIds"
            label="场景集"
            rules={[{ required: true, type: 'array', min: 1, message: '请至少选择一个场景集' }]}
            extra="可多选；每个场景集会创建独立回灌任务"
          >
            <Select
              mode="multiple"
              showSearch
              loading={setsLoading}
              placeholder="选择回灌场景集"
              optionFilterProp="label"
              options={scenarioSets.map((set) => ({
                value: set.id,
                label: `${set.name}（${set.sceneCount} bags）`,
                disabled: set.sceneCount === 0,
              }))}
              notFoundContent={setsLoading ? <Spin size="small" /> : '暂无可用场景集'}
            />
          </Form.Item>
          {taskCategory === 'evaluation' && (
            <Form.Item
              name="evaluationType"
              label="评测回灌类型"
              rules={[{ required: true, message: '请选择评测回灌类型' }]}
              extra="两条回灌链路使用同一场景集，产物完成后进入对比评测。"
            >
              <Select
                className="replay-evaluation-type-select"
                options={EVALUATION_TYPE_OPTIONS}
                onChange={(value: CreateFormValues['evaluationType']) => {
                  form.setFieldValue('tasks', evaluationTasks(value));
                }}
              />
            </Form.Item>
          )}
          <Form.List
            name="tasks"
            rules={[{
              validator: async (_, value) => value?.length
                ? Promise.resolve()
                : Promise.reject(new Error('请至少配置一条回灌链路')),
            }]}
          >
            {(fields, { add, remove }, { errors }) => (
              <div className={`replay-create-task-list${taskCategory === 'evaluation' ? ' replay-evaluation-task-grid' : ''}`}>
                {fields.map((field, index) => (
                  <Card
                    key={field.key}
                    size="small"
                    className={taskCategory === 'evaluation' ? 'replay-evaluation-task-card' : undefined}
                    title={taskCategory === 'evaluation'
                      ? `${form.getFieldValue(['tasks', field.name, 'runMode']) ?? (index ? 'BC' : 'ONNX')} 回灌`
                      : `单回灌任务 ${index + 1}`}
                    extra={taskCategory !== 'evaluation' && !presetModelSelectionLocked && fields.length > 1 ? <Button danger type="link" onClick={() => remove(field.name)}>删除</Button> : null}
                  >
                    {taskCategory === 'evaluation' && (
                      <Form.Item name={[field.name, 'runMode']} hidden>
                        <Input />
                      </Form.Item>
                    )}
                    {taskCategory !== 'evaluation' && (
                      <Form.Item
                        name={[field.name, 'runMode']}
                        label="回灌类型"
                        rules={[{ required: true, message: '请选择回灌类型' }]}
                      >
                        <Select
                          disabled={presetModelSelectionLocked}
                          options={REPLAY_MODE_OPTIONS}
                          onChange={() => form.setFieldValue(['tasks', field.name], { runMode: form.getFieldValue(['tasks', field.name, 'runMode']) })}
                        />
                      </Form.Item>
                    )}
                    <Form.Item noStyle shouldUpdate>
                      {() => {
                        const draft = form.getFieldValue(['tasks', field.name]) as SingleTaskDraft | undefined;
                        const mode = draft?.runMode ?? 'ONNX';
                        const selectedModel = models.find((model) => model.id === draft?.modelVersionId);
                        const configPaths = selectedModel?.configPaths ?? [];
                        const configOptions = configPaths.map((path) => {
                          if (path === DEFAULT_CONFIG_KEY) return { value: path, label: '无 YAML 配置（使用镜像默认配置）' };
                          const record = configs.find((config) => config.configPath === path);
                          return { value: path, label: record ? formatOnnxReplayConfigLabel(record) : path };
                        });
                        const artifacts = selectedModel?.artifacts?.filter((artifact) =>
                          artifact.replayType === mode && (draft?.configPath === DEFAULT_CONFIG_KEY
                            ? (artifact.useContainerDefault ?? !artifact.configPath)
                            : artifact.configPath === draft?.configPath)) ?? [];
                        const artifactOptions = artifacts.map((artifact) => ({ value: artifact.id, label: artifact.uri }));
                        presetArtifacts
                          .filter((artifact) => artifact.type === mode && !artifactOptions.some((item) => item.value === artifact.id))
                          .forEach((artifact) => artifactOptions.push({ value: artifact.id, label: artifact.uri }));
                        return (
                          <>
                            <Form.Item name={[field.name, 'modelVersionId']} label="模型版本" rules={[{ required: true, message: '请选择模型版本' }]}>
                              <Select
                                disabled={presetModelSelectionLocked}
                                showSearch
                                loading={modelsLoading}
                                placeholder="选择模型版本"
                                optionFilterProp="label"
                                options={models.map((model) => ({
                                  value: model.id,
                                  label: `${getModelCategory(model)} / ${model.version}`,
                                  disabled: !model.artifacts?.some((artifact) => artifact.replayType === mode),
                                }))}
                                onChange={() => {
                                  form.setFieldValue(['tasks', field.name, 'configPath'], undefined);
                                  form.setFieldValue(['tasks', field.name, 'artifactId'], undefined);
                                }}
                              />
                            </Form.Item>
                            <Form.Item name={[field.name, 'configPath']} label="回灌配置" rules={[{ required: true, message: '请选择回灌配置' }]} extra="必选；无 YAML 配置表示使用镜像内置配置。">
                              <Select
                                disabled={presetModelSelectionLocked}
                                showSearch
                                loading={configsLoading}
                                placeholder="选择该版本的回灌配置"
                                optionFilterProp="label"
                                options={configOptions}
                                onChange={() => form.setFieldValue(['tasks', field.name, 'artifactId'], undefined)}
                              />
                            </Form.Item>
                            <Form.Item name={[field.name, 'artifactId']} label={`${mode} 模型产物`} rules={[{ required: true, message: `请选择 ${mode} 模型产物` }]}>
                              <Select
                                disabled={presetModelSelectionLocked}
                                showSearch
                                placeholder={`选择此配置下的 ${mode} 产物 BOS 地址`}
                                optionFilterProp="label"
                                options={artifactOptions}
                              />
                            </Form.Item>
                          </>
                        );
                      }}
                    </Form.Item>
                  </Card>
                ))}
                {taskCategory !== 'evaluation' && !presetModelSelectionLocked && <Button block type="dashed" onClick={() => add({ runMode: 'ONNX' })}>＋ 增加单回灌任务</Button>}
                <Form.ErrorList errors={errors} />
              </div>
            )}
          </Form.List>
          <Form.Item name="serialExecution" label="串行执行" valuePropName="checked" extra="同一批创建的任务按批次管理；每个任务内部默认分批提交。">
            <Switch checkedChildren="串行" unCheckedChildren="并行" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}

function taskStatusMeta(status?: TaskStatus | string | null) {
  return (
    (status ? ONNX_TASK_STATUS_META[status as TaskStatus] : undefined) ?? {
      text: status || '未知',
      color: 'default',
      tone: 'muted' as const,
    }
  );
}

function shortBatchId(batchId: string) {
  return batchId.length <= 8 ? batchId : `${batchId.slice(0, 8)}…`;
}

function EvaluationModelVersionLine({
  replayType,
  modelType,
  version,
}: {
  replayType: 'ONNX' | 'BC' | 'HBM';
  modelType?: string | null;
  version?: string | null;
}) {
  return (
    <div className="replay-evaluation-model-version-line">
      <span className={`replay-evaluation-model-version-line__type replay-evaluation-model-version-line__type--${replayType.toLowerCase()}`}>
        {replayType}
      </span>
      <span className="replay-evaluation-model-version-line__value">
        {modelType || '-'} <span>/</span> {version || '-'}
      </span>
    </div>
  );
}

function EvaluationProgress({ task }: { task: ReplayEvaluationTask }) {
  const targetLabel = task.evaluationType === 'ONNX_HBM' ? 'HBM' : 'BC';
  return (
    <div className="replay-evaluation-progress">
      <EvaluationProgressLane label="ONNX" cases={task.cases} status={(item) => item.onnxStatus} />
      <span className="replay-evaluation-progress__separator">/</span>
      <EvaluationProgressLane label={targetLabel} cases={task.cases} status={(item) => item.targetStatus} />
      <span className="replay-evaluation-progress__separator">/</span>
      <EvaluationProgressLane label="评测" cases={task.cases} status={(item) => item.evalStatus} />
    </div>
  );
}

function EvaluationProgressLane({
  label,
  cases,
  status,
}: {
  label: string;
  cases: ReplayEvaluationCase[];
  status: (item: ReplayEvaluationCase) => TaskStatus | null | undefined;
}) {
  const statuses = cases.map((item) => status(item) ?? 'QUEUED');
  const total = statuses.length;
  const count = (value: TaskStatus) => statuses.filter((item) => item === value).length;
  const succeeded = count('SUCCEEDED');
  const failed = count('FAILED');
  const cancelled = count('CANCELLED');
  const running = count('RUNNING');
  const completed = succeeded + failed + cancelled;
  const successPercent = total ? Math.round((succeeded / total) * 100) : 0;
  const percent = total
    ? Math.max(successPercent, Math.round(((completed + running * 0.5) / total) * 100))
    : 0;
  const tone = failed
    ? 'danger'
    : running
      ? 'running'
      : cancelled
        ? 'muted'
        : succeeded
          ? 'success'
          : 'queued';
  return (
    <div
      className="replay-evaluation-progress__lane"
      title={`${label}：${succeeded} 成功，${failed} 失败，${running} 运行中，${cancelled} 取消，共 ${total}`}
    >
      <span>{label}</span>
      <Text type="secondary">{completed}/{total}</Text>
      <Progress
        className={`onnx-progress--${tone}${running ? ' onnx-progress--active' : ''}`}
        percent={percent}
        size="small"
        status={failed ? 'exception' : running ? 'active' : undefined}
        success={{ percent: successPercent, strokeColor: 'var(--onnx-success, #00b42a)' }}
        strokeColor={
          failed
            ? 'var(--onnx-danger, #f53f3f)'
            : running
              ? 'var(--onnx-running, #165dff)'
              : cancelled
                ? 'var(--onnx-muted, #86909c)'
                : undefined
        }
        format={() => `${completed}/${total}`}
      />
    </div>
  );
}
