import { RedoOutlined, ReloadOutlined } from '@ant-design/icons';
import {
  App,
  Button,
  Card,
  Form,
  Input,
  Modal,
  Progress,
  Select,
  Space,
  Spin,
  Switch,
  Table,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { fetchHbmModels } from '../../api/onnxReplay';
import {
  createHbmReplayTask,
  fetchHbmReplayTasks,
  retryHbmReplayTask,
} from '../../api/hbmReplay';
import { fetchScenarioSetBags, fetchScenarioSets } from '../../api/scenarioSet';
import OnnxStatusBadge from '../../components/OnnxStatusBadge';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import TableEllipsisCell, { formatDatetime } from '../../components/TableEllipsisCell';
import {
  ONNX_REPLAY_PATH,
  ONNX_TASK_TYPE,
  buildHbmTaskDetailPath,
  buildOnnxSetsPath,
} from '../../constants/simulation';
import { usePageQuery } from '../../hooks/usePageQuery';
import type { ScenarioRecord, ScenarioSet } from '../../types';
import type { CreateHbmTaskRequest, HbmModel, ReplayTask, TaskStatus } from '../../types/onnxReplay';
import { ONNX_TASK_STATUS_META } from '../../utils/onnxReplayDisplay';

const { Text } = Typography;
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

interface CreateFormValues {
  name?: string;
  sceneSetId?: string;
  bagIds?: number[];
  hbmModelId?: string;
  clearBoardUdfCache?: boolean;
}

function deriveHbmCounts(task: ReplayTask) {
  const cases = task.cases ?? [];
  let succeeded = 0;
  let failed = 0;
  let cancelled = 0;
  for (const item of cases) {
    if (item.hbmStatus === 'READY' || item.status === 'SUCCEEDED') succeeded += 1;
    else if (item.hbmStatus === 'FAILED' || item.status === 'FAILED') failed += 1;
    else if (item.hbmStatus === 'CANCELLED' || item.status === 'CANCELLED') cancelled += 1;
  }
  return { total: cases.length, succeeded, failed, cancelled };
}

export default function HbmReplayTasksPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { message, modal } = App.useApp();
  const [form] = Form.useForm<CreateFormValues>();
  const [keywordInput, setKeywordInput] = useState('');
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState<TaskStatus | undefined>();
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [retryingTaskId, setRetryingTaskId] = useState<string>();
  const [hbmModels, setHbmModels] = useState<HbmModel[]>([]);
  const [hbmLoading, setHbmLoading] = useState(false);
  const [scenarioSets, setScenarioSets] = useState<ScenarioSet[]>([]);
  const [setsLoading, setSetsLoading] = useState(false);
  const [bags, setBags] = useState<ScenarioRecord[]>([]);
  const [bagsLoading, setBagsLoading] = useState(false);

  const loader = useCallback(
    (page: number, pageSize: number) =>
      fetchHbmReplayTasks({
        page,
        pageSize,
        keyword: keyword || undefined,
        status,
      }),
    [keyword, status],
  );
  const { records, total, page, pageSize, loading, setPage, setPageSize, reload } =
    usePageQuery<ReplayTask>(loader, [keyword, status]);

  const loadHbmModels = useCallback(async () => {
    setHbmLoading(true);
    try {
      const result = await fetchHbmModels({ page: 1, pageSize: 100 });
      const ready = result.records.filter(
        (item) => item.modelUri && item.configUri && item.lodAppUri && item.bundleSha256,
      );
      setHbmModels(ready);
      if (ready.length === 1) {
        form.setFieldsValue({ hbmModelId: ready[0].id });
      }
    } catch {
      setHbmModels([]);
    } finally {
      setHbmLoading(false);
    }
  }, [form]);

  const loadSets = useCallback(async () => {
    setSetsLoading(true);
    try {
      const result = await fetchScenarioSets({ page: 1, pageSize: 100, taskType: ONNX_TASK_TYPE });
      setScenarioSets(result.records);
    } catch {
      setScenarioSets([]);
    } finally {
      setSetsLoading(false);
    }
  }, []);

  const loadBags = useCallback(async (setId?: string, presetBagIds?: number[]) => {
    if (!setId) {
      setBags([]);
      form.setFieldsValue({ bagIds: undefined });
      return;
    }
    setBagsLoading(true);
    try {
      const rows = await fetchScenarioSetBags(setId);
      setBags(rows);
      const allIds = rows.map((item) => Number(item.id)).filter((id) => Number.isFinite(id));
      const next = presetBagIds?.length
        ? presetBagIds.filter((id) => allIds.includes(id))
        : allIds;
      form.setFieldsValue({ bagIds: next });
    } catch {
      setBags([]);
    } finally {
      setBagsLoading(false);
    }
  }, [form]);

  const openCreate = useCallback(
    async (preset?: { setId?: string; bagIds?: number[] }) => {
      setModalOpen(true);
      await Promise.all([loadHbmModels(), loadSets()]);
      if (preset?.setId) {
        form.setFieldsValue({ sceneSetId: preset.setId });
        await loadBags(preset.setId, preset.bagIds);
      }
    },
    [form, loadBags, loadHbmModels, loadSets],
  );

  useEffect(() => {
    const setId = searchParams.get('setId');
    const bagIds = searchParams.get('bagIds');
    if (!setId) return;
    const next = new URLSearchParams(searchParams);
    next.delete('setId');
    next.delete('bagIds');
    setSearchParams(next, { replace: true });
    void openCreate({
      setId,
      bagIds: bagIds
        ? bagIds.split(',').map((item) => Number(item.trim())).filter((id) => Number.isFinite(id))
        : undefined,
    });
  }, [openCreate, searchParams, setSearchParams]);

  const submit = async () => {
    const values = await form.validateFields();
    if (!values.name?.trim() || !values.sceneSetId || !values.hbmModelId) {
      return;
    }
    const body: CreateHbmTaskRequest = {
      name: values.name.trim(),
      sceneSetId: Number(values.sceneSetId),
      bagIds: values.bagIds?.length ? values.bagIds : undefined,
      hbmModelId: values.hbmModelId,
      clearBoardUdfCache: values.clearBoardUdfCache === true,
    };
    setSubmitting(true);
    try {
      const task = await createHbmReplayTask(body);
      message.success('HBM 回灌任务已创建，板卡 lod_app 将在后台调度');
      setModalOpen(false);
      form.resetFields();
      navigate(buildHbmTaskDetailPath(task.id));
    } catch (requestError) {
      message.error(requestError instanceof Error ? requestError.message : '任务创建失败');
    } finally {
      setSubmitting(false);
    }
  };

  const columns: ColumnsType<ReplayTask> = [
    {
      title: '任务名称',
      dataIndex: 'name',
      width: 220,
      render: (value: string, record) => (
        <Link to={buildHbmTaskDetailPath(record.id)}>{value}</Link>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 140,
      render: (value: TaskStatus) => (
        <OnnxStatusBadge
          text={ONNX_TASK_STATUS_META[value].text}
          tone={ONNX_TASK_STATUS_META[value].tone}
          pulse={value === 'RUNNING' || value === 'QUEUED'}
        />
      ),
    },
    {
      title: 'HBM 进度',
      width: 200,
      render: (_, record) => {
        const counts = deriveHbmCounts(record);
        const percent = counts.total === 0 ? 0 : Math.round((counts.succeeded / counts.total) * 100);
        return (
          <span title={`就绪 ${counts.succeeded} · 失败 ${counts.failed} · 共 ${counts.total}`}>
            <Progress
              percent={percent}
              size="small"
              status={counts.failed > 0 ? 'exception' : record.status === 'RUNNING' ? 'active' : undefined}
              format={() => `${counts.succeeded}/${counts.total}`}
            />
          </span>
        );
      },
    },
    {
      title: 'HBM 模型',
      width: 220,
      render: (_, record) => (
        <TableEllipsisCell text={record.modelName || record.hbmModelId || '-'} maxWidth={200} />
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
      width: 100,
      render: (_, record) =>
        record.status === 'FAILED' ? (
          <Button
            type="link"
            size="small"
            icon={<RedoOutlined />}
            loading={retryingTaskId === record.id}
            onClick={() => {
              modal.confirm({
                title: `重试失败任务「${record.name}」？`,
                content: '将重置失败的 HBM case 并重新调度板卡 lod_app，不跑 ONNX。',
                onOk: async () => {
                  setRetryingTaskId(record.id);
                  try {
                    await retryHbmReplayTask(record.id);
                    message.success('已重新调度 lod_app');
                    await reload();
                  } finally {
                    setRetryingTaskId(undefined);
                  }
                },
              });
            }}
          >
            重试
          </Button>
        ) : (
          <Text type="secondary">-</Text>
        ),
    },
  ];

  return (
    <div className="page-stack onnx-replay-page">
      <PageBreadcrumb
        items={[
          { title: '模型回灌与评测', path: ONNX_REPLAY_PATH },
          { title: 'HBM 回灌任务' },
        ]}
      />
      <div className="page-header">
        <div>
          <div className="page-title onnx-replay-page-title">HBM 回灌任务</div>
          <Text type="secondary">只选场景集 / bag 和 HBM 模型，走板卡 lod_app，不跑 ONNX</Text>
        </div>
        <Space>
          <Button onClick={() => navigate(buildOnnxSetsPath())}>管理场景集</Button>
          <Button icon={<ReloadOutlined />} onClick={() => reload()}>
            刷新
          </Button>
          <Button type="primary" onClick={() => void openCreate()}>
            创建任务
          </Button>
        </Space>
      </div>

      <Card className="table-card">
        <div className="onnx-replay-toolbar" style={{ marginBottom: 12 }}>
          <Space wrap>
            <Input.Search
              allowClear
              placeholder="搜索任务名称"
              value={keywordInput}
              onChange={(event) => setKeywordInput(event.target.value)}
              onSearch={(value) => {
                setPage(1);
                setKeyword(value.trim());
              }}
              style={{ width: 240 }}
            />
            <Select
              allowClear
              placeholder="状态"
              style={{ width: 140 }}
              value={status}
              onChange={(value) => {
                setPage(1);
                setStatus(value);
              }}
              options={[
                { value: 'QUEUED', label: '排队中' },
                { value: 'RUNNING', label: '运行中' },
                { value: 'SUCCEEDED', label: '成功' },
                { value: 'FAILED', label: '失败' },
                { value: 'CANCELLED', label: '已取消' },
              ]}
            />
          </Space>
        </div>
        <Table<ReplayTask>
          className="scrollable-data-table"
          rowKey="id"
          loading={loading}
          columns={columns}
          dataSource={records}
          scroll={{ x: 960 }}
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
      </Card>

      <Modal
        title="创建 HBM 回灌任务"
        width={640}
        open={modalOpen}
        confirmLoading={submitting}
        okText="创建并调度"
        destroyOnHidden
        onOk={() => void submit()}
        onCancel={() => setModalOpen(false)}
      >
        <Form form={form} layout="vertical" preserve={false} initialValues={{ clearBoardUdfCache: false }}>
          <Form.Item name="name" label="任务名称" rules={[{ required: true, whitespace: true }]}>
            <Input placeholder="HBM lod_app 回灌" />
          </Form.Item>
          <Form.Item
            name="sceneSetId"
            label="场景集"
            rules={[{ required: true, message: '请选择场景集' }]}
          >
            <Select
              showSearch
              loading={setsLoading}
              placeholder="选择 ONNX 场景集"
              optionFilterProp="label"
              options={scenarioSets.map((set) => ({
                value: set.id,
                label: `${set.name}（${set.sceneCount} bags）`,
                disabled: set.sceneCount === 0,
              }))}
              onChange={(value: string) => void loadBags(value)}
              notFoundContent={setsLoading ? <Spin size="small" /> : '暂无场景集'}
            />
          </Form.Item>
          <Form.Item
            name="bagIds"
            label="Bag"
            extra="默认全选场景集内 bag，可按需减少"
          >
            <Select
              mode="multiple"
              showSearch
              loading={bagsLoading}
              placeholder="选择 bag"
              optionFilterProp="label"
              options={bags.map((bag) => ({
                value: Number(bag.id),
                label: bag.name || bag.dataId || bag.id,
              }))}
              notFoundContent={bagsLoading ? <Spin size="small" /> : '请先选择场景集'}
            />
          </Form.Item>
          <Form.Item
            name="hbmModelId"
            label="HBM 模型"
            rules={[{ required: true, message: '请选择完整 HBM bundle' }]}
            extra="仅显示已上传完整包（模型 + 配置 + lod_app）的模型"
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
                hbmLoading ? (
                  <Spin size="small" />
                ) : (
                  <span>
                    暂无完整 HBM，请先到
                    <a onClick={() => navigate('/sim/onnx-replay/models?type=hbm')}> 模型管理 · HBM </a>
                    上传
                  </span>
                )
              }
            />
          </Form.Item>
          <Form.Item
            name="clearBoardUdfCache"
            label="清理板卡 UDF 缓存"
            valuePropName="checked"
            extra="默认不清理：板上已有该 bag 的 UDF 则直接复用。勾选后先删掉板卡目录再下发本次切包。"
          >
            <Switch checkedChildren="清理" unCheckedChildren="复用" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
