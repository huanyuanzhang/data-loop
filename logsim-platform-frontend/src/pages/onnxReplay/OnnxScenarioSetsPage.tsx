import {
  CloudDownloadOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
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
  Table,
  Tooltip,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useCallback, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { parsePingCodeNos } from '../../api/scenario';
import {
  createScenarioSet,
  deleteScenarioSet,
  fetchScenarioSets,
  importPingCodeBagsIntoScenarioSet,
} from '../../api/scenarioSet';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import ReplayPageHeader from '../../components/ReplayPageHeader';
import TableEllipsisCell, { formatDatetime } from '../../components/TableEllipsisCell';
import {
  ONNX_TASK_TYPE,
  buildOnnxSetDetailPath,
} from '../../constants/simulation';
import { usePageQuery } from '../../hooks/usePageQuery';
import type { ScenarioSet } from '../../types';

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

interface PingCodeImportFormValues {
  pingCodeNos: string;
  targetMode: 'existing' | 'new';
  sceneSetId?: string;
  sceneSetName?: string;
  description?: string;
}

export default function OnnxScenarioSetsPage() {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [createForm] = Form.useForm();
  const [pingCodeForm] = Form.useForm<PingCodeImportFormValues>();
  const [createOpen, setCreateOpen] = useState(false);
  const [pingCodeOpen, setPingCodeOpen] = useState(false);
  const [nameFilter, setNameFilter] = useState('');
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const targetMode = Form.useWatch('targetMode', pingCodeForm);

  const loader = useCallback(
    (page: number, pageSize: number) =>
      fetchScenarioSets({ page, pageSize, taskType: ONNX_TASK_TYPE }),
    [],
  );
  const { records, total, page, pageSize, loading, setPage, setPageSize, reload } =
    usePageQuery<ScenarioSet>(loader, []);

  const normalizedNameFilter = nameFilter.trim().toLowerCase();
  const filteredSets = records.filter(
    (set) => !normalizedNameFilter || set.name.toLowerCase().includes(normalizedNameFilter),
  );

  const handleCreateSet = async () => {
    const values = await createForm.validateFields();
    setCreating(true);
    try {
      const created = await createScenarioSet({
        taskType: ONNX_TASK_TYPE,
        sceneName: values.name,
        description: values.description,
      });
      message.success('场景集已创建，请继续添加 bag');
      setCreateOpen(false);
      createForm.resetFields();
      navigate(buildOnnxSetDetailPath(created.id));
    } catch (requestError) {
      message.error(requestError instanceof Error ? requestError.message : '创建失败');
    } finally {
      setCreating(false);
    }
  };

  const openPingCodeImport = () => {
    const firstSelected = selectedRowKeys[0];
    pingCodeForm.setFieldsValue({
      pingCodeNos: undefined,
      targetMode: firstSelected ? 'existing' : 'new',
      sceneSetId: firstSelected,
      sceneSetName: undefined,
      description: undefined,
    });
    setPingCodeOpen(true);
  };

  const handlePingCodeImport = async () => {
    const values = await pingCodeForm.validateFields();
    const pingCodeNos = parsePingCodeNos(values.pingCodeNos);
    if (!pingCodeNos.length) {
      message.error('请输入至少一个 PingCode 工单号');
      return;
    }

    setImporting(true);
    try {
      let sceneSetId = values.sceneSetId;
      if (values.targetMode === 'new') {
        const created = await createScenarioSet({
          taskType: ONNX_TASK_TYPE,
          sceneName: (values.sceneSetName || pingCodeNos[0]).trim(),
          description: values.description?.trim() || `从 PingCode 导入：${pingCodeNos.join(', ')}`,
        });
        sceneSetId = created.id;
      }
      if (!sceneSetId) {
        message.error('请选择目标场景集');
        return;
      }

      const result = await importPingCodeBagsIntoScenarioSet(sceneSetId, pingCodeNos);
      const summary = `切片 ${result.sliceCount} · 新建 ${result.created} · 更新 ${result.updated} · 跳过 ${result.skipped} · 加入场景集 ${result.linkedToSceneSet}`;
      if (result.failures?.length) {
        message.warning(`${summary}；部分失败：${result.failures.slice(0, 3).join('；')}`);
      } else {
        message.success(summary);
      }
      setPingCodeOpen(false);
      pingCodeForm.resetFields();
      await reload();
      navigate(buildOnnxSetDetailPath(sceneSetId));
    } catch (requestError) {
      message.error(requestError instanceof Error ? requestError.message : '导入失败');
    } finally {
      setImporting(false);
    }
  };

  const handleDeleteSet = (set: ScenarioSet) => {
    Modal.confirm({
      title: '删除场景集',
      content: `确认删除「${set.name}」？仅删除场景集关联，不会删除场景库中的 bag。`,
      okType: 'danger',
      onOk: async () => {
        await deleteScenarioSet(set.id);
        message.success('场景集已删除');
        setSelectedRowKeys((keys) => keys.filter((key) => key !== set.id));
        await reload();
      },
    });
  };

  const columns: ColumnsType<ScenarioSet> = [
    {
      title: '场景集名称',
      dataIndex: 'name',
      ellipsis: true,
      render: (value: string, record) => (
        <Tooltip title={value} placement="topLeft">
          <Link to={buildOnnxSetDetailPath(record.id)} className="table-ellipsis-cell">
            {value}
          </Link>
        </Tooltip>
      ),
    },
    {
      title: 'Bag 数',
      dataIndex: 'sceneCount',
      width: 100,
    },
    {
      title: '描述',
      dataIndex: 'description',
      ellipsis: true,
      render: (value?: string) => <TableEllipsisCell text={value} />,
    },
    {
      title: '更新时间',
      dataIndex: 'updatedAt',
      width: 170,
      render: (value?: string) => formatDatetime(value),
    },
    {
      title: '操作',
      width: 220,
      render: (_, record) => (
        <Space size={0}>
          <span
            className="op-link"
            onClick={() =>
              navigate(`/sim/onnx-replay/tasks?setId=${encodeURIComponent(record.id)}`)
            }
          >
            创建任务
          </span>
          <span className="op-link" onClick={() => navigate(buildOnnxSetDetailPath(record.id))}>
            管理
          </span>
          <span className="op-link danger" onClick={() => handleDeleteSet(record)}>
            删除
          </span>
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
          { title: '场景集' },
        ]}
      />
      <div className="onnx-model-vault onnx-replay-unified-section">
        <ReplayPageHeader
          eyebrow="Scenario Sets"
          title="回灌场景集"
          description="先维护场景集（选择 bag），再基于场景集创建回灌任务。"
        />

      <div className="onnx-model-vault__toolbar">
        <Space size={8} wrap>
          <span className="onnx-model-vault__meta">场景集名称</span>
          <Input.Search
            allowClear
            value={nameFilter}
            placeholder="搜索场景集名称"
            style={{ width: 260 }}
            onChange={(event) => {
              setNameFilter(event.target.value);
              setPage(1);
            }}
          />
        </Space>
        <Space wrap>
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void reload()}>
            刷新
          </Button>
          <Button
            type="primary"
            icon={<PlayCircleOutlined />}
            disabled={selectedRowKeys.length === 0}
            onClick={() =>
              navigate(
                `/sim/onnx-replay/tasks?setId=${encodeURIComponent(selectedRowKeys.join(','))}`,
              )
            }
          >
            创建任务{selectedRowKeys.length > 0 ? ` (${selectedRowKeys.length})` : ''}
          </Button>
          <Button type="primary" icon={<CloudDownloadOutlined />} onClick={openPingCodeImport}>
            从 PingCode 导入
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
            新建场景集
          </Button>
        </Space>
      </div>

      <Card className="table-card">
        <Table<ScenarioSet>
          rowKey="id"
          size="middle"
          loading={loading}
          columns={columns}
          dataSource={filteredSets}
          rowSelection={{
            selectedRowKeys,
            onChange: (keys) => setSelectedRowKeys(keys.map(String)),
          }}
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
      </div>

      <Modal
        title="新建场景集"
        open={createOpen}
        confirmLoading={creating}
        okText="创建"
        destroyOnHidden
        onOk={() => void handleCreateSet()}
        onCancel={() => setCreateOpen(false)}
      >
        <Form form={createForm} layout="vertical" preserve={false}>
          <Form.Item name="name" label="场景集名称" rules={[{ required: true, whitespace: true }]}>
            <Input placeholder="如 ONNX 感知问题回归" />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea rows={3} maxLength={500} showCount />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="从 PingCode 导入"
        open={pingCodeOpen}
        confirmLoading={importing}
        okText="导入"
        destroyOnHidden
        width={640}
        onOk={() => void handlePingCodeImport()}
        onCancel={() => setPingCodeOpen(false)}
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="按工单号拉取关联 bag 切片，写入场景库并加入目标场景集"
        />
        <Form
          form={pingCodeForm}
          layout="vertical"
          preserve={false}
          initialValues={{ targetMode: 'new' }}
        >
          <Form.Item
            name="pingCodeNos"
            label="PingCode 工单号"
            rules={[{ required: true, whitespace: true, message: '请输入工单号' }]}
            extra="支持多个，逗号或换行分隔，例如 DEBUGBUG-L4-DEV-354"
          >
            <Input.TextArea
              rows={4}
              placeholder={'DEBUGBUG-L4-DEV-354\nDEBUGBUG-L4-DEV-355'}
            />
          </Form.Item>
          <Form.Item name="targetMode" label="目标场景集" rules={[{ required: true }]}>
            <Radio.Group>
              <Radio value="new">新建场景集</Radio>
              <Radio value="existing">加入已有场景集</Radio>
            </Radio.Group>
          </Form.Item>
          {targetMode === 'existing' ? (
            <Form.Item
              name="sceneSetId"
              label="选择场景集"
              rules={[{ required: true, message: '请选择场景集' }]}
            >
              <Select
                showSearch
                optionFilterProp="label"
                placeholder="选择要加入的场景集"
                options={records.map((set) => ({
                  value: set.id,
                  label: `${set.name}（${set.sceneCount} 个 bag）`,
                }))}
              />
            </Form.Item>
          ) : (
            <>
              <Form.Item
                name="sceneSetName"
                label="新场景集名称"
                extra="留空则使用第一个工单号作为名称"
              >
                <Input placeholder="如 #L4-20893 感知回归" />
              </Form.Item>
              <Form.Item name="description" label="描述">
                <Input.TextArea rows={2} maxLength={500} showCount />
              </Form.Item>
            </>
          )}
        </Form>
      </Modal>
    </div>
  );
}
