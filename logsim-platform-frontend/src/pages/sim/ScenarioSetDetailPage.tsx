import { ArrowLeftOutlined, CopyOutlined, DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { App, Button, Card, Form, Input, Modal, Select, Space, Table, Tag, Tooltip } from 'antd';
import type { ColumnsType, TableProps } from 'antd/es/table';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { fetchEnabledDictItems } from '../../api/dict';
import {
  fetchScenarioLibraries,
  type ScenarioLibrarySet,
} from '../../api/scenarioLibrary';
import {
  batchAddScenariosToSet,
  deleteScenarioSet,
  fetchScenarioSet,
  fetchScenarioSetBags,
  removeBagFromScenarioSet,
  removeBagsFromScenarioSet,
  updateScenarioSet,
} from '../../api/scenarioSet';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import PingCodeLink from '../../components/PingCodeLink';
import TableEllipsisCell from '../../components/TableEllipsisCell';
import CreateSimJobModal from '../../components/sim/CreateSimJobModal';
import TaskTypeTag from '../../components/TaskTypeTag';
import {
  DEFAULT_PROJECT_ID,
  buildSimProjectWorkspacePath,
  buildSimProjectsPath,
  getSimBreadcrumbItems,
  isSimTaskType,
  parseRouteTaskType,
} from '../../constants/simulation';
import type { ScenarioRecord, ScenarioSet } from '../../types';

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

type BagFunction = 'pnc' | 'alg';

interface BagFilterValues {
  name?: string;
  func?: BagFunction;
  tag?: string;
}

function bagBosLocation(record: ScenarioRecord): string {
  return (record.bosUrl || record.source || record.filePath || record.url || '').trim();
}

function includesIgnoreCase(haystack: string | undefined | null, needle: string): boolean {
  if (!needle) return true;
  return (haystack ?? '').toLowerCase().includes(needle.toLowerCase());
}

/** 规控 / 感知：优先看标签，其次看展示名或数据编号前缀。 */
function resolveBagFunction(record: ScenarioRecord): BagFunction | '' {
  const tags = (record.tags ?? []).map((tag) => tag.trim().toLowerCase());
  if (tags.includes('pnc')) return 'pnc';
  if (tags.includes('alg')) return 'alg';
  const text = `${record.name} ${record.dataId}`.toLowerCase();
  if (/(^|[_\-/])pnc([_\-/]|$)/.test(text)) return 'pnc';
  if (/(^|[_\-/])alg([_\-/]|$)/.test(text)) return 'alg';
  return '';
}

const FUNCTION_LABEL: Record<BagFunction, string> = {
  pnc: '规控 (pnc)',
  alg: '感知 (alg)',
};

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

export default function ScenarioSetDetailPage() {
  const { message } = App.useApp();
  const { taskType: taskTypeParam, projectId: projectIdParam, setId } = useParams();
  const navigate = useNavigate();
  const [editForm] = Form.useForm();
  const [addForm] = Form.useForm();
  const [filterForm] = Form.useForm<BagFilterValues>();
  const [currentSet, setCurrentSet] = useState<ScenarioSet | null>(null);
  const [setScenarios, setSetScenarios] = useState<ScenarioRecord[]>([]);
  const [libraries, setLibraries] = useState<ScenarioLibrarySet[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [filters, setFilters] = useState<BagFilterValues>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [loading, setLoading] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [createJobOpen, setCreateJobOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tagOptions, setTagOptions] = useState<{ value: string; label: string }[]>([]);
  const [functionOptions, setFunctionOptions] = useState<{ value: BagFunction; label: string }[]>([]);

  const validParams = isSimTaskType(taskTypeParam) && Boolean(projectIdParam && setId);
  const taskType = parseRouteTaskType(taskTypeParam);

  const loadSet = useCallback(async () => {
    if (!setId) return;
    setLoading(true);
    try {
      const set = await fetchScenarioSet(setId);
      setCurrentSet(set);
      try {
        const bags = await fetchScenarioSetBags(setId);
        setSetScenarios(bags);
        setSelectedKeys((keys) => keys.filter((key) => bags.some((bag) => bag.id === key)));
      } catch (bagError) {
        setSetScenarios([]);
        message.error(bagError instanceof Error ? bagError.message : '场景列表加载失败');
      }
    } catch (e) {
      setCurrentSet(null);
      setSetScenarios([]);
      message.error(e instanceof Error ? e.message : '场景集加载失败');
    } finally {
      setLoading(false);
    }
  }, [message, setId]);

  useEffect(() => {
    if (!validParams) return;
    void loadSet();
  }, [validParams, loadSet]);

  useEffect(() => {
    void Promise.all([
      fetchEnabledDictItems('bag_tag'),
      fetchEnabledDictItems('bag_function'),
    ])
      .then(([tags, functions]) => {
        setTagOptions(tags.map((item) => ({ value: item.itemCode, label: item.label })));
        setFunctionOptions(
          functions
            .filter((item): item is typeof item & { itemCode: BagFunction } =>
              item.itemCode === 'pnc' || item.itemCode === 'alg',
            )
            .map((item) => ({
              value: item.itemCode,
              label: item.label || FUNCTION_LABEL[item.itemCode],
            })),
        );
      })
      .catch(() => {
        setTagOptions([
          { value: 'bag', label: 'bag' },
          { value: 'ebag', label: 'ebag' },
          { value: 'pnc', label: 'pnc' },
          { value: 'alg', label: 'alg' },
        ]);
        setFunctionOptions([
          { value: 'pnc', label: FUNCTION_LABEL.pnc },
          { value: 'alg', label: FUNCTION_LABEL.alg },
        ]);
      });
  }, []);

  const filteredScenarios = useMemo(() => {
    const name = filters.name?.trim() ?? '';
    const func = filters.func;
    const tag = filters.tag?.trim() ?? '';
    return setScenarios.filter((item) => {
      if (name) {
        const hit =
          includesIgnoreCase(item.name, name) ||
          includesIgnoreCase(item.dataId, name) ||
          includesIgnoreCase(item.pingcodeNumber, name);
        if (!hit) return false;
      }
      if (func && resolveBagFunction(item) !== func) return false;
      if (tag) {
        const hitTag = (item.tags ?? []).some((itemTag) => includesIgnoreCase(itemTag, tag));
        if (!hitTag) return false;
      }
      return true;
    });
  }, [filters, setScenarios]);

  const loadLibraries = async () => {
    const res = await fetchScenarioLibraries({ page: 1, pageSize: 200 });
    setLibraries(res.records.filter((item) => item.sceneCount > 0));
  };

  if (!validParams) {
    return <Navigate to="/sim" replace />;
  }

  if (!projectIdParam || !setId) {
    return <Navigate to={buildSimProjectsPath(taskType)} replace />;
  }

  const resolvedProjectId =
    currentSet?.projectKey || projectIdParam || DEFAULT_PROJECT_ID;
  const listPath = buildSimProjectWorkspacePath(taskType, resolvedProjectId, 'sets');

  const applyFilters = (values: BagFilterValues) => {
    setPage(1);
    setFilters({
      name: values.name?.trim() || undefined,
      func: values.func,
      tag: values.tag?.trim() || undefined,
    });
  };

  const resetFilters = () => {
    filterForm.resetFields();
    setPage(1);
    setFilters({});
  };

  const goCreateJob = () => {
    if (!currentSet) return;
    setCreateJobOpen(true);
  };

  const openEdit = () => {
    if (!currentSet) return;
    editForm.setFieldsValue({
      name: currentSet.name,
      description: currentSet.description ?? '',
    });
    setEditOpen(true);
  };

  const handleEdit = async () => {
    if (!currentSet) return;
    const values = await editForm.validateFields();
    setSaving(true);
    try {
      await updateScenarioSet(currentSet.id, {
        taskType: currentSet.taskType,
        sceneName: values.name.trim(),
        description: values.description?.trim(),
        bagIds: currentSet.scenarioIds,
      });
      message.success('场景集已更新');
      setEditOpen(false);
      await loadSet();
    } finally {
      setSaving(false);
    }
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
        navigate(listPath);
      },
    });
  };

  const openAddBag = async () => {
    setSaving(true);
    try {
      await loadLibraries();
      addForm.resetFields();
      setAddOpen(true);
    } catch (e) {
      message.error(e instanceof Error ? e.message : '加载场景库失败');
    } finally {
      setSaving(false);
    }
  };

  const handleAddBag = async () => {
    if (!currentSet) return;
    const values = await addForm.validateFields();
    const libraryIds = (values.libraryIds as string[]) ?? [];
    if (!libraryIds.length) {
      message.error('请至少选择一个场景库');
      return;
    }
    const selected = libraries.filter((lib) => libraryIds.includes(lib.id));
    const existingNames = new Set(
      setScenarios.map((item) => item.dataId?.trim()).filter(Boolean) as string[],
    );
    const scenarioIds = Array.from(new Set(selected.flatMap((lib) => lib.bagIds)));
    if (!scenarioIds.length) {
      message.warning('所选场景库没有可导入的 bag');
      return;
    }
    setSaving(true);
    try {
      await batchAddScenariosToSet(currentSet.id, scenarioIds);
      const libNames = selected.map((lib) => `「${lib.name}」`).join('、');
      message.success(
        `已从${libNames}导入 ${scenarioIds.length} 个 bag` +
          (existingNames.size > 0 ? '（已存在的会自动跳过/去重）' : ''),
      );
      setAddOpen(false);
      await loadSet();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '添加失败');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyBos = async (record: ScenarioRecord) => {
    const location = bagBosLocation(record);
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

  const handleRemoveBag = (record: ScenarioRecord) => {
    if (!currentSet) return;
    Modal.confirm({
      title: '移出场景',
      content: `确认从场景集移出「${record.name}」？仅解除关联，不会删除 bag 本身。`,
      okType: 'danger',
      onOk: async () => {
        await removeBagFromScenarioSet(currentSet.id, record.id);
        message.success('已从场景集移出');
        setSelectedKeys((keys) => keys.filter((key) => key !== record.id));
        await loadSet();
      },
    });
  };

  const handleBatchRemove = () => {
    if (!currentSet || selectedKeys.length === 0) return;
    Modal.confirm({
      title: '批量移出',
      content: `确认从场景集移出已选的 ${selectedKeys.length} 个 bag？仅解除关联，不会删除场景库中的数据。`,
      okType: 'danger',
      okText: '移出',
      onOk: async () => {
        await removeBagsFromScenarioSet(currentSet.id, selectedKeys);
        message.success(`已移出 ${selectedKeys.length} 个 bag`);
        setSelectedKeys([]);
        await loadSet();
      },
    });
  };

  const rowSelection: TableProps<ScenarioRecord>['rowSelection'] = {
    selectedRowKeys: selectedKeys,
    preserveSelectedRowKeys: true,
    onChange: (keys) => setSelectedKeys(keys.map(String)),
  };

  const columns: ColumnsType<ScenarioRecord> = [
    {
      title: 'ID',
      dataIndex: 'id',
      width: 72,
      align: 'center',
    },
    {
      title: '数据编号',
      dataIndex: 'dataId',
      width: 200,
      ellipsis: true,
      render: (value: string) => <TableEllipsisCell text={value} />,
    },
    {
      title: '场景名称',
      dataIndex: 'name',
      width: 240,
      ellipsis: true,
      render: (value: string) => <TableEllipsisCell text={value} />,
    },
    {
      title: '功能',
      width: 110,
      render: (_, record) => {
        const func = resolveBagFunction(record);
        return func ? FUNCTION_LABEL[func] : '-';
      },
    },
    {
      title: 'PingCode ID',
      dataIndex: 'pingcodeNumber',
      width: 140,
      render: (value?: string) => <PingCodeLink issueId={value} />,
    },
    {
      title: '标签',
      dataIndex: 'tags',
      width: 180,
      render: (tags: string[]) =>
        tags?.length ? tags.map((tag) => <Tag key={tag}>{tag}</Tag>) : '-',
    },
    {
      title: '来源',
      width: 280,
      ellipsis: true,
      render: (_: unknown, record: ScenarioRecord) => {
        const location = bagBosLocation(record);
        if (!location) return '-';
        return (
          <div className="onnx-bag-bos-cell">
            <TableEllipsisCell text={location} />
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
    { title: '车辆 ID', dataIndex: 'carId', width: 120, ellipsis: true },
    {
      title: '操作',
      width: 80,
      fixed: 'right',
      render: (_: unknown, record: ScenarioRecord) => (
        <span className="op-link danger" onClick={() => handleRemoveBag(record)}>
          移出
        </span>
      ),
    },
  ];

  const filterActive = filteredScenarios.length !== setScenarios.length;
  const tableTitle = selectedKeys.length
    ? filterActive
      ? `共 ${setScenarios.length} 个 bag · 筛选后 ${filteredScenarios.length} · 已选 ${selectedKeys.length}`
      : `共 ${setScenarios.length} 个 bag · 已选 ${selectedKeys.length}`
    : filterActive
      ? `共 ${setScenarios.length} 个 bag · 筛选后 ${filteredScenarios.length}`
      : `共 ${setScenarios.length} 个 bag`;

  return (
    <div className="page-stack">
      <PageBreadcrumb
        items={[
          ...getSimBreadcrumbItems(taskType, resolvedProjectId, '场景集').slice(0, -1),
          { title: '场景集', path: listPath },
          { title: currentSet?.name ?? setId },
        ]}
      />
      <div className="page-header">
        <Space wrap>
          <Button type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate(listPath)}>
            返回场景集
          </Button>
          <div className="page-title" style={{ marginBottom: 0 }}>
            {currentSet?.name ?? '加载中...'}
          </div>
          <TaskTypeTag taskType={currentSet?.taskType ?? taskType} />
        </Space>
        <Space wrap>
          <Button icon={<EditOutlined />} onClick={openEdit}>
            编辑
          </Button>
          <Button icon={<PlusOutlined />} onClick={() => void openAddBag()}>
            从场景库导入
          </Button>
          <Button
            danger
            icon={<DeleteOutlined />}
            disabled={selectedKeys.length === 0}
            onClick={handleBatchRemove}
          >
            批量移出{selectedKeys.length > 0 ? ` (${selectedKeys.length})` : ''}
          </Button>
          <Button danger onClick={handleDeleteSet}>
            删除场景集
          </Button>
          {currentSet && (
            <Button type="primary" onClick={goCreateJob}>
              从此集创建任务
            </Button>
          )}
        </Space>
      </div>

      {currentSet?.description && (
        <Card className="filter-card" styles={{ body: { padding: '12px 20px' } }}>
          <span style={{ color: '#4e5969' }}>{currentSet.description}</span>
        </Card>
      )}

      <Card className="filter-card">
        <Form form={filterForm} layout="inline" onFinish={applyFilters}>
          <Form.Item label="名称" name="name">
            <Input allowClear placeholder="场景名 / 数据编号 / PingCode" style={{ width: 240 }} />
          </Form.Item>
          <Form.Item label="功能" name="func">
            <Select
              allowClear
              placeholder="规控 / 感知"
              options={functionOptions}
              style={{ width: 160 }}
            />
          </Form.Item>
          <Form.Item label="标签" name="tag">
            <Select
              allowClear
              showSearch
              placeholder="bag / ebag / pnc…"
              options={tagOptions}
              style={{ width: 180 }}
              optionFilterProp="label"
            />
          </Form.Item>
          <Form.Item>
            <Space>
              <Button type="primary" htmlType="submit">
                筛选
              </Button>
              <Button onClick={resetFilters}>重置</Button>
            </Space>
          </Form.Item>
        </Form>
      </Card>

      <Card className="table-card" title={tableTitle}>
        <Table<ScenarioRecord>
          className="scrollable-data-table"
          rowKey="id"
          loading={loading}
          dataSource={filteredScenarios}
          columns={columns}
          rowSelection={rowSelection}
          scroll={{ x: 1480 }}
          pagination={{
            current: page,
            pageSize,
            total: filteredScenarios.length,
            showSizeChanger: true,
            pageSizeOptions: PAGE_SIZE_OPTIONS,
            showTotal: (count) => `共 ${count} 条`,
            onChange: (nextPage, nextPageSize) => {
              setPage(nextPage);
              setPageSize(nextPageSize);
            },
          }}
          locale={{ emptyText: setScenarios.length ? '无匹配的 bag，请调整筛选条件' : '暂无 bag' }}
        />
      </Card>

      <Modal
        title="编辑场景集"
        open={editOpen}
        onOk={() => void handleEdit()}
        confirmLoading={saving}
        onCancel={() => setEditOpen(false)}
        okText="保存"
        cancelText="取消"
      >
        <Form form={editForm} layout="vertical">
          <Form.Item name="name" label="场景集名称" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea rows={3} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="从场景库导入"
        open={addOpen}
        onOk={() => void handleAddBag()}
        confirmLoading={saving}
        onCancel={() => setAddOpen(false)}
        okText="导入"
        cancelText="取消"
        width={640}
        destroyOnHidden
      >
        <Form form={addForm} layout="vertical" preserve={false}>
          <Form.Item
            name="libraryIds"
            label="选择场景库"
            rules={[{ required: true, type: 'array', min: 1, message: '请至少选择一个场景库' }]}
            extra="选择数据资产 → 场景库中的集合，将其全部 bag 同步到本仿真场景集"
          >
            <Select
              mode="multiple"
              allowClear
              showSearch
              maxTagCount="responsive"
              placeholder="选择场景库，可多选"
              optionFilterProp="label"
              options={libraries.map((lib) => ({
                value: lib.id,
                label: `${lib.name}（${lib.sceneCount} 个 bag）`,
              }))}
              notFoundContent="暂无场景库，请先到「数据资产 → 场景库」创建并收录 bag"
            />
          </Form.Item>
        </Form>
      </Modal>

      {currentSet && (
        <CreateSimJobModal
          open={createJobOpen}
          taskType={currentSet.taskType}
          projectId={resolvedProjectId}
          setOptions={[{ value: currentSet.id, label: currentSet.name }]}
          initialSetIds={[currentSet.id]}
          onCancel={() => setCreateJobOpen(false)}
        />
      )}
    </div>
  );
}
