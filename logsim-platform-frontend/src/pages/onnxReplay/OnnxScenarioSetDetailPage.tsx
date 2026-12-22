import {
  ArrowLeftOutlined,
  CloudDownloadOutlined,
  CopyOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  FormOutlined,
  PlayCircleOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App,
  Button,
  Card,
  Form,
  Input,
  Modal,
  Radio,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType, TableProps } from 'antd/es/table';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { createHbmReplayTask } from '../../api/hbmReplay';
import { createOnnxReplayTask, fetchHbmModels } from '../../api/onnxReplay';
import {
  createScenario,
  fetchScenarios,
  parsePingCodeNos,
} from '../../api/scenario';
import {
  batchAddScenariosToSet,
  deleteScenarioSet,
  fetchScenarioSet,
  fetchScenarioSetBags,
  importPingCodeBagsIntoScenarioSet,
  removeBagFromScenarioSet,
  removeBagsFromScenarioSet,
  updateScenarioSet,
} from '../../api/scenarioSet';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import ReplayPageHeader from '../../components/ReplayPageHeader';
import PingCodeLink from '../../components/PingCodeLink';
import TableEllipsisCell from '../../components/TableEllipsisCell';
import {
  ONNX_TASK_TYPE,
  buildHbmTaskDetailPath,
  buildHbmTasksPath,
  buildOnnxSetsPath,
} from '../../constants/simulation';
import { useOnnxReplayConfigs } from '../../hooks/useOnnxReplayConfigs';
import type { ScenarioRecord, ScenarioSet } from '../../types';
import type { HbmModel, ModelVersion, ReplayRunMode } from '../../types/onnxReplay';

const BAG_PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

const { Text } = Typography;

function bagLocation(record: ScenarioRecord): string {
  return record.bosUrl || record.url || record.filePath || record.source || '';
}

function isHttpUrl(value?: string | null): boolean {
  if (!value) return false;
  const lower = value.trim().toLowerCase();
  return lower.startsWith('http://') || lower.startsWith('https://');
}

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
}

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(objectUrl);
}

interface ManualBagFormValues {
  bagName: string;
  sceneDisplayName?: string;
  bosUrl: string;
  carId?: string;
  label?: string;
  scene?: string;
}

interface CreateTaskFormValues {
  name: string;
  runMode?: ReplayRunMode;
  modelVersionId?: string;
  serialExecution: boolean;
  configPath?: string;
  hbmModelId?: string;
  clearBoardUdfCache?: boolean;
}

interface PingCodeImportFormValues {
  pingCodeNos: string;
}

interface BagFilterValues {
  name?: string;
  tag?: string;
  carId?: string;
  bosPath?: string;
}

function includesIgnoreCase(haystack: string | undefined | null, needle: string): boolean {
  if (!needle) return true;
  return (haystack ?? '').toLowerCase().includes(needle.toLowerCase());
}

/** Fill manual-entry fields from a BOS object or directory. Does not invent a PingCode. */
function fieldsFromBosUrl(raw: string): Partial<ManualBagFormValues> {
  const trimmed = raw.trim();
  if (!/^bos:\/\//i.test(trimmed) && !/^bos:\//i.test(trimmed)) {
    return {};
  }
  const segments = trimmed.split('/').filter(Boolean);
  const last = segments[segments.length - 1] ?? '';
  const parent = segments.length >= 2 ? segments[segments.length - 2] : '';
  const fileName = /\.(ebag|bag|mcap|db3)$/i.test(last)
    ? last
    : last.toLowerCase() === 'unzip' && parent
      ? parent
      : last;
  const vehicle = trimmed.match(/(E\d+_\d+|YJ_\d+_\d+)/i)?.[1];
  const domain = trimmed.match(/\/(?:pavaro-slice|slice)\/([^/]+)\//i)?.[1];
  const displayName = fileName.replace(/\.(ebag|bag|mcap|db3)$/i, '');
  return {
    bagName: fileName || undefined,
    sceneDisplayName: displayName || undefined,
    carId: vehicle,
    scene: domain,
  };
}

export default function OnnxScenarioSetDetailPage() {
  const { setId } = useParams<{ setId: string }>();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { options: configOptions, loading: configsLoading } = useOnnxReplayConfigs(true);
  const [editForm] = Form.useForm();
  const [addForm] = Form.useForm();
  const [manualForm] = Form.useForm<ManualBagFormValues>();
  const [createTaskForm] = Form.useForm<CreateTaskFormValues>();
  const [pingCodeForm] = Form.useForm<PingCodeImportFormValues>();
  const [filterForm] = Form.useForm<BagFilterValues>();
  const [currentSet, setCurrentSet] = useState<ScenarioSet | null>(null);
  const [setScenarios, setSetScenarios] = useState<ScenarioRecord[]>([]);
  const [candidateScenarios, setCandidateScenarios] = useState<ScenarioRecord[]>([]);
  const [selectedBagKeys, setSelectedBagKeys] = useState<string[]>([]);
  const [models] = useState<ModelVersion[]>([]);
  const [modelsLoading] = useState(false);
  const [hbmModels, setHbmModels] = useState<HbmModel[]>([]);
  const [hbmLoading, setHbmLoading] = useState(false);

  const loadHbmModels = async () => {
    setHbmLoading(true);
    try {
      const page = await fetchHbmModels({ page: 1, pageSize: 100 });
      const ready = page.records.filter(
        (item) => item.modelUri && item.configUri && item.lodAppUri && item.bundleSha256,
      );
      setHbmModels(ready);
      const current = createTaskForm.getFieldValue('hbmModelId') as string | undefined;
      if (current && !ready.some((item) => item.id === current)) {
        createTaskForm.setFieldsValue({ hbmModelId: undefined });
      } else if (!current && ready.length === 1) {
        createTaskForm.setFieldsValue({ hbmModelId: ready[0].id });
      }
    } catch {
      setHbmModels([]);
    } finally {
      setHbmLoading(false);
    }
  };
  const [loading, setLoading] = useState(false);
  const [, setError] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [pingCodeOpen, setPingCodeOpen] = useState(false);
  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [createBagIds, setCreateBagIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [bagFilters, setBagFilters] = useState<BagFilterValues>({});
  const [bagPage, setBagPage] = useState(1);
  const [bagPageSize, setBagPageSize] = useState(20);

  const loadSet = useCallback(async () => {
    if (!setId) return;
    setLoading(true);
    setError(null);
    try {
      const set = await fetchScenarioSet(setId);
      if (set.taskType !== ONNX_TASK_TYPE) {
        setError('该场景集不属于 ONNX 回灌');
        setCurrentSet(null);
        return;
      }
      setCurrentSet(set);
      const bags = await fetchScenarioSetBags(setId);
      setSetScenarios(bags);
      setSelectedBagKeys((prev) => prev.filter((key) => bags.some((bag) => bag.id === key)));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [setId]);

  useEffect(() => {
    void loadSet();
  }, [loadSet]);

  const tagOptions = useMemo(() => {
    const tags = new Set<string>();
    for (const item of setScenarios) {
      for (const tag of item.tags ?? []) {
        if (tag.trim()) tags.add(tag.trim());
      }
    }
    return Array.from(tags)
      .sort((a, b) => a.localeCompare(b))
      .map((tag) => ({ value: tag, label: tag }));
  }, [setScenarios]);

  const carIdOptions = useMemo(() => {
    const cars = new Set<string>();
    for (const item of setScenarios) {
      if (item.carId?.trim()) cars.add(item.carId.trim());
    }
    return Array.from(cars)
      .sort((a, b) => a.localeCompare(b))
      .map((carId) => ({ value: carId, label: carId }));
  }, [setScenarios]);

  const filteredScenarios = useMemo(() => {
    const name = bagFilters.name?.trim() ?? '';
    const tag = bagFilters.tag?.trim() ?? '';
    const carId = bagFilters.carId?.trim() ?? '';
    const bosPath = bagFilters.bosPath?.trim() ?? '';
    return setScenarios.filter((item) => {
      if (name) {
        const hitName =
          includesIgnoreCase(item.name, name) ||
          includesIgnoreCase(item.dataId, name) ||
          includesIgnoreCase(item.source, name);
        if (!hitName) return false;
      }
      if (tag) {
        const tags = item.tags ?? [];
        const hitTag = tags.some((t) => includesIgnoreCase(t, tag));
        if (!hitTag) return false;
      }
      if (carId && !includesIgnoreCase(item.carId, carId)) {
        return false;
      }
      if (bosPath && !includesIgnoreCase(bagLocation(item), bosPath)) {
        return false;
      }
      return true;
    });
  }, [bagFilters, setScenarios]);

  const filteredSelectedCount = useMemo(
    () => selectedBagKeys.filter((key) => filteredScenarios.some((item) => item.id === key)).length,
    [filteredScenarios, selectedBagKeys],
  );

  const applyBagFilters = (values: BagFilterValues) => {
    setBagPage(1);
    setBagFilters({
      name: values.name?.trim() || undefined,
      tag: values.tag?.trim() || undefined,
      carId: values.carId?.trim() || undefined,
      bosPath: values.bosPath?.trim() || undefined,
    });
  };

  const selectAllFilteredBags = () => {
    const filteredIds = new Set(filteredScenarios.map((item) => item.id));
    const outsideFilter = selectedBagKeys.filter((key) => !filteredIds.has(key));
    setSelectedBagKeys([...outsideFilter, ...filteredScenarios.map((item) => item.id)]);
  };

  const clearFilteredSelection = () => {
    const filteredIds = new Set(filteredScenarios.map((item) => item.id));
    setSelectedBagKeys(selectedBagKeys.filter((key) => !filteredIds.has(key)));
  };

  const bagRowSelection: TableProps<ScenarioRecord>['rowSelection'] = {
    selectedRowKeys: selectedBagKeys,
    preserveSelectedRowKeys: true,
    // Use per-row / page callbacks so pagination does not drop other-page selections.
    onSelect: (record, selected) => {
      setSelectedBagKeys((prev) =>
        selected
          ? prev.includes(record.id)
            ? prev
            : [...prev, record.id]
          : prev.filter((key) => key !== record.id),
      );
    },
    onSelectAll: (selected, _selectedRows, changeRows) => {
      const changedIds = changeRows.map((row) => row.id);
      setSelectedBagKeys((prev) => {
        if (selected) {
          const merged = new Set(prev);
          for (const id of changedIds) merged.add(id);
          return Array.from(merged);
        }
        const remove = new Set(changedIds);
        return prev.filter((key) => !remove.has(key));
      });
    },
    selections: [
      {
        key: 'all-filtered',
        text: `全选筛选结果（${filteredScenarios.length}）`,
        onSelect: () => selectAllFilteredBags(),
      },
      {
        key: 'clear-filtered',
        text: '清空筛选范围内的选择',
        onSelect: () => clearFilteredSelection(),
      },
    ],
  };

  const resetBagFilters = () => {
    filterForm.resetFields();
    setBagPage(1);
    setBagFilters({});
  };

  const selectAllFiltered = () => {
    setSelectedBagKeys(filteredScenarios.map((item) => item.id));
  };

  const loadCandidates = async () => {
    const result = await fetchScenarios({ page: 1, pageSize: 500 });
    const existingNames = new Set(
      setScenarios.map((item) => item.dataId?.trim()).filter(Boolean),
    );
    setCandidateScenarios(
      result.records.filter((item) => !existingNames.has(item.dataId?.trim() || '')),
    );
  };

  const handleSaveMeta = async () => {
    if (!currentSet) return;
    const values = await editForm.validateFields();
    setSaving(true);
    try {
      await updateScenarioSet(currentSet.id, {
        taskType: ONNX_TASK_TYPE,
        sceneName: values.name,
        description: values.description,
        bagIds: currentSet.scenarioIds,
      });
      message.success('场景集已更新');
      setEditOpen(false);
      await loadSet();
    } catch (requestError) {
      message.error(requestError instanceof Error ? requestError.message : '更新失败');
    } finally {
      setSaving(false);
    }
  };

  const handleAddBag = async () => {
    if (!currentSet) return;
    const values = await addForm.validateFields();
    const scenarioIds = (values.bagIds as string[]) ?? [];
    if (!scenarioIds.length) {
      message.error('请至少选择一个场景');
      return;
    }
    setSaving(true);
    try {
      await batchAddScenariosToSet(currentSet.id, scenarioIds);
      message.success(`已添加 ${scenarioIds.length} 个场景到场景集`);
      setAddOpen(false);
      addForm.resetFields();
      await loadSet();
    } catch (requestError) {
      message.error(requestError instanceof Error ? requestError.message : '添加失败');
    } finally {
      setSaving(false);
    }
  };

  const applyBosDerivedFields = (raw: string) => {
    const parsed = fieldsFromBosUrl(raw);
    if (!parsed.bagName) return;
    manualForm.setFieldsValue({
      bagName: parsed.bagName,
      sceneDisplayName: parsed.sceneDisplayName,
      carId: parsed.carId,
      scene: parsed.scene,
    });
  };

  const handleManualCreate = async () => {
    if (!currentSet) return;
    const values = await manualForm.validateFields();
    setSaving(true);
    try {
      const created = await createScenario({
        bagName: values.bagName.trim(),
        sceneDisplayName: values.sceneDisplayName?.trim() || values.bagName.trim(),
        bosUrl: values.bosUrl.trim(),
        carId: values.carId?.trim(),
        label: values.label?.trim(),
        scene: values.scene?.trim() || 'l4',
        ingestStatus: 'SYNCED',
      });
      // Sync by bag name. add-bag treats the new data-asset id as a bag_library id and
      // can attach a different bag that happens to share that number.
      await batchAddScenariosToSet(currentSet.id, [created.id]);
      message.success('已录入 bag 并加入场景集');
      setManualOpen(false);
      manualForm.resetFields();
      await loadSet();
    } catch (requestError) {
      message.error(requestError instanceof Error ? requestError.message : '录入失败');
    } finally {
      setSaving(false);
    }
  };

  const handlePingCodeImport = async () => {
    if (!currentSet) return;
    const values = await pingCodeForm.validateFields();
    const pingCodeNos = parsePingCodeNos(values.pingCodeNos);
    if (!pingCodeNos.length) {
      message.error('请输入至少一个 PingCode 工单号');
      return;
    }
    setSaving(true);
    try {
      const result = await importPingCodeBagsIntoScenarioSet(currentSet.id, pingCodeNos);
      const summary = `切片 ${result.sliceCount} · 新建 ${result.created} · 更新 ${result.updated} · 跳过 ${result.skipped} · 加入场景集 ${result.linkedToSceneSet}`;
      if (result.failures?.length) {
        message.warning(`${summary}；部分失败：${result.failures.slice(0, 3).join('；')}`);
      } else {
        message.success(summary);
      }
      setPingCodeOpen(false);
      pingCodeForm.resetFields();
      await loadSet();
    } catch (requestError) {
      message.error(requestError instanceof Error ? requestError.message : '导入失败');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyBos = async (record: ScenarioRecord) => {
    const location = bagLocation(record);
    if (!location) {
      message.warning('该 bag 暂无 BOS 路径');
      return;
    }
    try {
      await copyText(location);
      message.success('BOS 路径已复制');
    } catch {
      message.error('复制失败，请手动选择路径');
    }
  };

  const handleDownloadBag = (record: ScenarioRecord) => {
    if (isHttpUrl(record.url)) {
      const anchor = document.createElement('a');
      anchor.href = record.url!;
      anchor.target = '_blank';
      anchor.rel = 'noreferrer';
      anchor.download = record.dataId || record.name;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      message.success('已开始下载');
      return;
    }

    const location = bagLocation(record);
    if (!location) {
      message.warning('该 bag 暂无可下载地址');
      return;
    }

    // BOS 目录/对象暂无直链时，导出路径清单，便于 bosutil / 内网工具拉取。
    const content = [
      `bagName=${record.dataId}`,
      `displayName=${record.name}`,
      `carId=${record.carId || ''}`,
      `labels=${record.tags.join(',')}`,
      `bosUrl=${record.bosUrl || ''}`,
      `url=${record.url || ''}`,
      `filePath=${record.filePath || ''}`,
    ].join('\n');
    downloadTextFile(`${record.dataId || record.name || 'bag'}.bos.txt`, `${content}\n`);
    message.success('已下载 BOS 路径清单（直链未配置时导出路径文件）');
  };

  const openCreateTask = async (bagIds: string[]) => {
    if (!currentSet) return;
    if (bagIds.length === 0) {
      message.warning('请先勾选要回灌的 bag');
      return;
    }
    const params = new URLSearchParams({
      setId: currentSet.id,
      bagIds: bagIds.join(','),
    });
    navigate(`/sim/onnx-replay/tasks?${params.toString()}`);
  };

  const handleCreateTask = async () => {
    if (!currentSet) return;
    const values = await createTaskForm.validateFields();
    const runMode: ReplayRunMode = values.runMode ?? 'ONNX';
    const bagIds = createBagIds.map((id) => Number(id)).filter((id) => !Number.isNaN(id));
    if (bagIds.length === 0) {
      message.warning('请先勾选要回灌的 bag');
      return;
    }
    setSaving(true);
    try {
      if (runMode === 'HBM') {
        const task = await createHbmReplayTask({
          name: values.name.trim(),
          sceneSetId: Number(currentSet.id),
          bagIds,
          hbmModelId: values.hbmModelId!,
          clearBoardUdfCache: values.clearBoardUdfCache === true,
        });
        message.success(`已用 ${bagIds.length} 个 bag 创建 HBM 回灌任务，板卡 lod_app 将在后台调度`);
        setCreateTaskOpen(false);
        createTaskForm.resetFields();
        setCreateBagIds([]);
        setSelectedBagKeys([]);
        navigate(buildHbmTaskDetailPath(task.id));
        return;
      }
      const modelBound = models
        .find((item) => item.id === values.modelVersionId)
        ?.configPath?.trim();
      const configPath = values.configPath?.trim() || modelBound || undefined;
      const task = await createOnnxReplayTask({
        name: values.name.trim(),
        modelVersionId: values.modelVersionId,
        sceneSetId: Number(currentSet.id),
        bagIds,
        serialExecution: values.serialExecution !== false,
        configPath,
        runMode,
        enableCompareEval: runMode === 'COMPARE',
        hbmModelId: runMode === 'COMPARE' ? values.hbmModelId : undefined,
        clearBoardUdfCache: runMode === 'COMPARE' ? values.clearBoardUdfCache === true : undefined,
      });
      message.success(
        `已用 ${bagIds.length} 个 bag 创建回灌任务${
          values.serialExecution !== false ? '（分批提交）' : '（并行提交）'
        }${configPath ? ` · ${configPath}` : ''}，流水线将在后台开始提交`,
      );
      setCreateTaskOpen(false);
      createTaskForm.resetFields();
      setCreateBagIds([]);
      setSelectedBagKeys([]);
      navigate(`/sim/onnx-replay/tasks/${task.id}`);
    } catch (requestError) {
      message.error(requestError instanceof Error ? requestError.message : '创建任务失败');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveBag = (record: ScenarioRecord) => {
    if (!currentSet) return;
    Modal.confirm({
      title: '移出场景',
      content: `确认从场景集移出「${record.name}」？`,
      okType: 'danger',
      onOk: async () => {
        await removeBagFromScenarioSet(currentSet.id, record.id);
        message.success('已从场景集移出');
        setSelectedBagKeys((keys) => keys.filter((key) => key !== record.id));
        await loadSet();
      },
    });
  };

  const handleBatchRemoveBags = () => {
    if (!currentSet || selectedBagKeys.length === 0) return;
    Modal.confirm({
      title: '批量移出',
      content: `确认从场景集移出已选的 ${selectedBagKeys.length} 个 bag？仅解除关联，不会删除场景库中的数据。`,
      okType: 'danger',
      okText: '移出',
      onOk: async () => {
        setSaving(true);
        try {
          await removeBagsFromScenarioSet(currentSet.id, selectedBagKeys);
          message.success(`已移出 ${selectedBagKeys.length} 个 bag`);
          setSelectedBagKeys([]);
          await loadSet();
        } catch (requestError) {
          message.error(requestError instanceof Error ? requestError.message : '批量移出失败');
          throw requestError;
        } finally {
          setSaving(false);
        }
      },
    });
  };

  const handleDeleteSet = () => {
    if (!currentSet) return;
    Modal.confirm({
      title: '删除场景集',
      content: `确认删除「${currentSet.name}」？仅删除场景集关联，不会删除场景库中的 bag。`,
      okType: 'danger',
      onOk: async () => {
        await deleteScenarioSet(currentSet.id);
        message.success('场景集已删除');
        navigate(buildOnnxSetsPath());
      },
    });
  };

  const showPingCode = setScenarios.some((item) => item.pingcodeNumber?.trim());

  const columns: ColumnsType<ScenarioRecord> = [
    {
      title: '名称',
      width: 240,
      render: (_, record) => (
        <div className="onnx-bag-name-cell">
          <TableEllipsisCell text={record.name} maxWidth={220} />
          <TableEllipsisCell text={record.dataId} maxWidth={220} />
        </div>
      ),
    },
    ...(showPingCode
      ? [{
          title: 'PingCode ID',
          dataIndex: 'pingcodeNumber',
          width: 140,
          render: (value?: string) => <PingCodeLink issueId={value} />,
        } satisfies ColumnsType<ScenarioRecord>[number]]
      : []),
    {
      title: '标签',
      width: 200,
      onCell: () => ({ className: 'onnx-bag-cell-wrap' }),
      render: (_, record) =>
        record.tags.length > 0 ? (
          <div className="onnx-bag-tags">
            {record.tags.map((tag) => (
              <Tag key={tag}>{tag}</Tag>
            ))}
          </div>
        ) : (
          <Text type="secondary">-</Text>
        ),
    },
    {
      title: 'BOS 路径',
      width: 440,
      onCell: () => ({ className: 'onnx-bag-cell-wrap' }),
      render: (_, record) => {
        const location = bagLocation(record);
        if (!location) return <Text type="secondary">-</Text>;
        return (
          <div className="onnx-bag-bos-cell">
            <TableEllipsisCell text={location} maxWidth={380} />
            <Tooltip title="复制 BOS 路径">
              <Button
                type="text"
                size="small"
                icon={<CopyOutlined />}
                onClick={() => void handleCopyBos(record)}
              />
            </Tooltip>
          </div>
        );
      },
    },
    {
      title: '车号',
      dataIndex: 'carId',
      width: 120,
      render: (value) => value || '-',
    },
    {
      title: '操作',
      width: 140,
      fixed: 'right',
      render: (_, record) => (
        <Space size={8} className="table-actions">
          <Tooltip title={isHttpUrl(record.url) ? '下载 bag' : '下载 BOS 路径清单'}>
            <span className="op-link" onClick={() => handleDownloadBag(record)}>
              <DownloadOutlined /> 下载
            </span>
          </Tooltip>
          <span className="op-link danger" onClick={() => handleRemoveBag(record)}>
            移出
          </span>
        </Space>
      ),
    },
  ];

  return (
    <div className="page-stack onnx-replay-page">
      <PageBreadcrumb
        items={[
          { title: '模型回灌与评测', path: '/sim/onnx-replay' },
          { title: '场景集', path: buildOnnxSetsPath() },
          { title: currentSet?.name ?? '详情' },
        ]}
      />
      <ReplayPageHeader
        eyebrow="Scenario Set Detail"
        title={currentSet?.name ?? '场景集详情'}
        description={currentSet?.description || '维护回灌任务所需的 bag 集合。'}
      />

      <div className="onnx-scenario-detail-toolbar">
        <Space wrap>
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate(buildOnnxSetsPath())}>
            返回场景集
          </Button>
          <Button
            icon={<EditOutlined />}
            disabled={!currentSet}
            onClick={() => {
              editForm.setFieldsValue({
                name: currentSet?.name,
                description: currentSet?.description,
              });
              setEditOpen(true);
            }}
          >
            编辑
          </Button>
          <Button danger disabled={!currentSet} onClick={handleDeleteSet}>
            删除场景集
          </Button>
        </Space>
        <Space wrap>
          <Button
            type="primary"
            icon={<PlayCircleOutlined />}
            disabled={!currentSet || selectedBagKeys.length === 0}
            onClick={() => void openCreateTask(selectedBagKeys)}
          >
            创建任务{selectedBagKeys.length > 0 ? ` (${selectedBagKeys.length})` : ''}
          </Button>
          <Button
            disabled={!currentSet || filteredScenarios.length === 0}
            onClick={() => {
              selectAllFilteredBags();
              void openCreateTask(filteredScenarios.map((item) => item.id));
            }}
          >
            全选并创建{filteredScenarios.length > 0 ? ` (${filteredScenarios.length})` : ''}
          </Button>
          <Button
            disabled={!currentSet || selectedBagKeys.length === 0}
            onClick={() => {
              const params = new URLSearchParams({ setId: currentSet!.id });
              if (selectedBagKeys.length > 0) {
                params.set('bagIds', selectedBagKeys.join(','));
              }
              navigate(`${buildHbmTasksPath()}?${params.toString()}`);
            }}
          >
            创建 HBM 回灌{selectedBagKeys.length > 0 ? ` (${selectedBagKeys.length})` : ''}
          </Button>
        </Space>
      </div>

      <Card className="filter-card onnx-scenario-detail-filter" title="筛选 Bag">
        <datalist id="onnx-bag-car-id-options">
          {carIdOptions.map((item) => (
            <option key={item.value} value={item.value} />
          ))}
        </datalist>
        <Form
          form={filterForm}
          layout="inline"
          onFinish={applyBagFilters}
        >
          <Form.Item label="名称" name="name">
            <Input allowClear placeholder="名称 / 数据编号" style={{ width: 180 }} />
          </Form.Item>
          <Form.Item label="标签" name="tag">
            <Select
              allowClear
              showSearch
              placeholder="bag / ebag / pnc…"
              options={tagOptions}
              style={{ width: 160 }}
              optionFilterProp="label"
            />
          </Form.Item>
          <Form.Item label="车号" name="carId">
            <Input
              allowClear
              placeholder={carIdOptions[0]?.label ?? '如 E2521_1042'}
              list="onnx-bag-car-id-options"
              style={{ width: 160 }}
            />
          </Form.Item>
          <Form.Item label="BOS 路径" name="bosPath">
            <Input allowClear placeholder="路径关键字" style={{ width: 220 }} />
          </Form.Item>
          <Form.Item>
            <Space>
              <Button type="primary" htmlType="submit">
                筛选
              </Button>
              <Button onClick={resetBagFilters}>重置</Button>
              <Button
                disabled={filteredScenarios.length === 0}
                onClick={selectAllFiltered}
              >
                全选当前结果
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </Card>

      <Card
        className="table-card onnx-scenario-detail-table"
        loading={loading}
        title={
          (() => {
            const total = setScenarios.length;
            const shown = filteredScenarios.length;
            const selected = selectedBagKeys.length;
            const selectedInView = filteredSelectedCount;
            const filterActive = shown !== total;
            if (selected > 0) {
              return filterActive
                ? `共 ${total} 个 bag · 筛选后 ${shown} · 已选 ${selected}（当前可见 ${selectedInView}）`
                : `共 ${total} 个 bag · 已选 ${selected}`;
            }
            return filterActive ? `共 ${total} 个 bag · 筛选后 ${shown}` : `共 ${total} 个 bag`;
          })()
        }
        extra={
          <Space wrap>
            <Button
              disabled={filteredScenarios.length === 0}
              onClick={() => selectAllFilteredBags()}
            >
              全选筛选结果
            </Button>
            <Button
              type="primary"
              icon={<PlayCircleOutlined />}
              disabled={selectedBagKeys.length === 0}
              onClick={() => void openCreateTask(selectedBagKeys)}
            >
              用所选创建任务{selectedBagKeys.length > 0 ? ` (${selectedBagKeys.length})` : ''}
            </Button>
            <Button
              danger
              icon={<DeleteOutlined />}
              disabled={selectedBagKeys.length === 0}
              loading={saving}
              onClick={handleBatchRemoveBags}
            >
              批量移出{selectedBagKeys.length > 0 ? ` (${selectedBagKeys.length})` : ''}
            </Button>
            <Button
              icon={<CloudDownloadOutlined />}
              disabled={!currentSet}
              onClick={() => {
                pingCodeForm.resetFields();
                setPingCodeOpen(true);
              }}
            >
              从 PingCode 导入
            </Button>
            <Button
              icon={<FormOutlined />}
              disabled={!currentSet}
              onClick={() => {
                manualForm.resetFields();
                setManualOpen(true);
              }}
            >
              手动录入 Bag
            </Button>
            <Button
              icon={<PlusOutlined />}
              disabled={!currentSet}
              onClick={() => {
                void loadCandidates().then(() => setAddOpen(true));
              }}
            >
              从场景库添加
            </Button>
          </Space>
        }
      >
        <Table<ScenarioRecord>
          className="scrollable-data-table onnx-bag-table"
          rowKey="id"
          size="middle"
          columns={columns}
          dataSource={filteredScenarios}
          scroll={{ x: 1200 }}
          rowSelection={bagRowSelection}
          pagination={{
            current: bagPage,
            pageSize: bagPageSize,
            total: filteredScenarios.length,
            showSizeChanger: true,
            pageSizeOptions: BAG_PAGE_SIZE_OPTIONS,
            showTotal: (count) => `共 ${count} 条`,
            onChange: (nextPage, nextPageSize) => {
              if (nextPageSize !== bagPageSize) {
                setBagPage(1);
                setBagPageSize(nextPageSize);
                return;
              }
              setBagPage(nextPage);
            },
          }}
          locale={{ emptyText: setScenarios.length ? '无匹配的 bag，请调整筛选条件' : '暂无 bag' }}
        />
      </Card>

      <Modal
        title="编辑场景集"
        open={editOpen}
        confirmLoading={saving}
        okText="保存"
        destroyOnHidden
        onOk={() => void handleSaveMeta()}
        onCancel={() => setEditOpen(false)}
      >
        <Form form={editForm} layout="vertical" preserve={false}>
          <Form.Item name="name" label="场景集名称" rules={[{ required: true, whitespace: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea rows={3} maxLength={500} showCount />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="从场景库添加"
        open={addOpen}
        confirmLoading={saving}
        okText="批量添加"
        destroyOnHidden
        width={720}
        onOk={() => void handleAddBag()}
        onCancel={() => setAddOpen(false)}
      >
        <Form form={addForm} layout="vertical" preserve={false}>
          <Form.Item
            name="bagIds"
            label="场景 / Bag"
            rules={[{ required: true, type: 'array', min: 1, message: '请至少选择一个场景' }]}
            extra="从数据资产场景库多选；添加时会同步到仿真 bag 库并加入本场景集"
          >
            <Select
              mode="multiple"
              allowClear
              showSearch
              maxTagCount="responsive"
              placeholder="支持搜索，可多选批量添加"
              optionFilterProp="label"
              options={candidateScenarios.map((item) => ({
                value: item.id,
                label: `${item.name}${item.bosUrl ? ` · ${item.bosUrl}` : ''}`,
              }))}
              notFoundContent="暂无可添加场景"
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`创建回灌任务 · 已选 ${createBagIds.length} 个 bag`}
        open={createTaskOpen}
        confirmLoading={saving}
        okText="创建并提交"
        destroyOnHidden
        onOk={() => void handleCreateTask()}
        onCancel={() => {
          setCreateTaskOpen(false);
          setCreateBagIds([]);
        }}
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message={`将基于场景集「${currentSet?.name ?? ''}」中勾选的 ${createBagIds.length} 个 bag 发起回灌`}
        />
        <Form
          form={createTaskForm}
          layout="vertical"
          preserve={false}
          initialValues={{ runMode: 'ONNX', serialExecution: true }}
        >
          <Form.Item
            name="name"
            label="任务名称"
            rules={[{ required: true, whitespace: true, message: '请输入任务名称' }]}
          >
            <Input placeholder="回灌任务名称" />
          </Form.Item>
          <Form.Item
            name="runMode"
            label="回灌方式"
            extra="HBM 回灌只调度板卡 lod_app，不跑 ONNX；比对评测同时跑两者"
          >
            <Radio.Group
              optionType="button"
              buttonStyle="solid"
              onChange={(event) => {
                const next = event.target.value as ReplayRunMode;
                if (next === 'HBM' || next === 'COMPARE') {
                  void loadHbmModels();
                }
                if (next === 'ONNX') {
                  createTaskForm.setFieldsValue({ hbmModelId: undefined });
                }
              }}
            >
              <Radio.Button value="ONNX">ONNX 回灌</Radio.Button>
              <Radio.Button value="HBM">HBM 回灌</Radio.Button>
              <Radio.Button value="COMPARE">比对评测</Radio.Button>
            </Radio.Group>
          </Form.Item>
          <Form.Item noStyle shouldUpdate={(prev, next) => prev.runMode !== next.runMode}>
            {() =>
              createTaskForm.getFieldValue('runMode') !== 'HBM' ? (
                <>
                  <Form.Item
                    name="modelVersionId"
                    label="模型"
                    rules={[{ required: true, message: '请选择模型' }]}
                  >
                    <Select
                      showSearch
                      loading={modelsLoading}
                      placeholder="选择 ONNX 模型"
                      optionFilterProp="label"
                      options={models.map((model) => ({
                        value: model.id,
                        label: `${model.name} / ${model.version}${
                          model.configPath ? ` · ${model.configPath}` : ''
                        }`,
                      }))}
                      notFoundContent={modelsLoading ? '加载中…' : '暂无模型，请先到模型管理注册'}
                      onChange={(modelId: string) => {
                        const bound = models.find((item) => item.id === modelId)?.configPath?.trim();
                        createTaskForm.setFieldsValue({ configPath: bound || undefined });
                      }}
                    />
                  </Form.Item>
                  <Form.Item
                    name="configPath"
                    label="回灌配置"
                    rules={[
                      {
                        validator: async (_, value?: string) => {
                          if (value?.trim()) return;
                          const modelId = createTaskForm.getFieldValue('modelVersionId') as
                            | string
                            | undefined;
                          const bound = models.find((item) => item.id === modelId)?.configPath?.trim();
                          if (bound) return;
                          throw new Error('请选择回灌配置，或先为模型绑定默认配置');
                        },
                      },
                    ]}
                    extra="默认使用模型绑定的 YAML；需要时可改选其他常量"
                  >
                    <Select
                      allowClear
                      showSearch
                      loading={configsLoading}
                      placeholder="选择配置（模型有绑定时会自动填充）"
                      optionFilterProp="label"
                      options={configOptions}
                    />
                  </Form.Item>
                  <Form.Item
                    name="serialExecution"
                    label="串行执行"
                    valuePropName="checked"
                    extra="默认每批最多 8 个并行，本批结束后再下一批，避免占满流水线；建议保持开启（关闭也不再一次打满）"
                  >
                    <Switch checkedChildren="串行" unCheckedChildren="并行" />
                  </Form.Item>
                </>
              ) : null
            }
          </Form.Item>
          <Form.Item noStyle shouldUpdate={(prev, next) => prev.runMode !== next.runMode}>
            {() =>
              createTaskForm.getFieldValue('runMode') === 'HBM'
              || createTaskForm.getFieldValue('runMode') === 'COMPARE' ? (
                <Form.Item
                  name="hbmModelId"
                  label="HBM 模型"
                  rules={[{ required: true, message: '请选择 HBM 模型' }]}
                  extra="仅显示已上传完整包（模型文件 + 配置文件 + 回灌程序）的模型。"
                >
                  <Select
                    showSearch
                    loading={hbmLoading}
                    placeholder="选择 HBM 模型"
                    optionFilterProp="label"
                    options={hbmModels.map((model) => ({
                      value: model.id,
                      label: `${model.name} / ${model.version}`,
                    }))}
                    notFoundContent={
                      hbmLoading ? '加载中…' : '暂无 HBM，请先到模型管理上传'
                    }
                  />
                </Form.Item>
              ) : null
            }
          </Form.Item>
          <Form.Item noStyle shouldUpdate={(prev, next) => prev.runMode !== next.runMode}>
            {() =>
              createTaskForm.getFieldValue('runMode') === 'HBM'
              || createTaskForm.getFieldValue('runMode') === 'COMPARE' ? (
                <Form.Item
                  name="clearBoardUdfCache"
                  label="清理板卡 UDF 缓存"
                  valuePropName="checked"
                  extra="默认不清理：板上已有该 bag 的 UDF 则直接复用。勾选后先删掉板卡目录再下发本次切包。"
                >
                  <Switch checkedChildren="清理" unCheckedChildren="复用" />
                </Form.Item>
              ) : null
            }
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="从 PingCode 导入"
        open={pingCodeOpen}
        confirmLoading={saving}
        okText="导入并加入场景集"
        destroyOnHidden
        width={640}
        onOk={() => void handlePingCodeImport()}
        onCancel={() => setPingCodeOpen(false)}
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="按工单号从数据平台拉取关联 bag 切片，写入场景库并加入当前场景集（已存在则更新）"
        />
        <Form form={pingCodeForm} layout="vertical" preserve={false}>
          <Form.Item
            name="pingCodeNos"
            label="PingCode 工单号"
            rules={[{ required: true, whitespace: true, message: '请输入工单号' }]}
            extra="支持多个，逗号或换行分隔，例如 DEBUGBUG-L4-DEV-354"
          >
            <Input.TextArea
              rows={5}
              placeholder={'DEBUGBUG-L4-DEV-354\nDEBUGBUG-L4-DEV-355'}
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="手动录入 Bag"
        open={manualOpen}
        confirmLoading={saving}
        okText="录入并加入"
        destroyOnHidden
        width={640}
        onOk={() => void handleManualCreate()}
        onCancel={() => setManualOpen(false)}
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="数据集尚未接入时，可直接填写 BOS 路径录入 bag"
        />
        <Form form={manualForm} layout="vertical" preserve={false}>
          <Form.Item
            name="bosUrl"
            label="BOS 路径"
            rules={[
              { required: true, whitespace: true, message: '请输入 BOS 路径' },
              {
                validator: async (_, value?: string) => {
                  if (!value?.trim()) return;
                  const trimmed = value.trim().toLowerCase();
                  if (!(trimmed.startsWith('bos:/') || trimmed.startsWith('bos://'))) {
                    throw new Error('BOS 路径需以 bos:/ 或 bos:// 开头');
                  }
                },
              },
            ]}
            extra="粘贴或输入后自动填写名称、车号和场景类型。没有工单号时不会写入 PingCode。"
          >
            <Input.TextArea
              rows={3}
              placeholder="bos:/bucket/path/to/bag.ebag"
              onChange={(event) => applyBosDerivedFields(event.target.value)}
              onPaste={(event) => {
                const pasted = event.clipboardData.getData('text');
                window.setTimeout(() => applyBosDerivedFields(pasted), 0);
              }}
            />
          </Form.Item>
          <Form.Item
            name="bagName"
            label="Bag 名称 / 数据编号"
            rules={[{ required: true, whitespace: true, message: '请输入 bag 名称' }]}
          >
            <Input placeholder="如 alg_E2521_2181_bag_2026_07_17-15_12_31_904" />
          </Form.Item>
          <Form.Item name="sceneDisplayName" label="展示名称">
            <Input placeholder="可选，默认与 Bag 名称相同" />
          </Form.Item>
          <Form.Item name="carId" label="车号 / vehicle_id">
            <Input placeholder="如 E2521_2181" />
          </Form.Item>
          <Form.Item name="label" label="标签" extra="多个标签用逗号分隔，如 onnx,lod360,l4">
            <Input placeholder="onnx,lod360,l4" />
          </Form.Item>
          <Form.Item name="scene" label="场景类型">
            <Input placeholder="l4 / urban / highway" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
