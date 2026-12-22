import { PlusOutlined } from '@ant-design/icons';
import { Alert, App, Button, Card, Form, Input, Modal, Select, Space, Table, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { fetchDataLogs } from '../../api/dataLog';
import { batchDeleteScenarios, createScenario, deleteScenario } from '../../api/scenario';
import {
  addBagToScenarioLibrary,
  createScenarioLibrary,
  fetchScenarioLibraries,
  type ScenarioLibrarySet,
} from '../../api/scenarioLibrary';
import BagEvalConfigModal from '../../components/eval/BagEvalConfigModal';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import PingCodeLink from '../../components/PingCodeLink';
import TableEllipsisCell, { formatDatetime } from '../../components/TableEllipsisCell';
import { renderIngestStatus } from '../../components/StatusTag';
import { SCENARIO_LIBRARY_PATH } from '../../constants/dataAssets';
import { usePageQuery } from '../../hooks/usePageQuery';
import type { LogRecord } from '../../types';

interface ManualBagFormValues {
  bagName: string;
  sceneDisplayName?: string;
  bosUrl: string;
  carId?: string;
  label?: string;
  scene?: string;
  libraryIds: string[];
}

export default function LogManagePage() {
  const { message } = App.useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const [form] = Form.useForm();
  const [manualForm] = Form.useForm<ManualBagFormValues>();
  const scenarioIdParam = searchParams.get('scenarioId') ?? '';
  const nameParam = searchParams.get('name') ?? '';

  const [filters, setFilters] = useState({
    name: nameParam,
    sensor: '',
    scenarioId: scenarioIdParam,
  });
  const [manualOpen, setManualOpen] = useState(false);
  const [createLibOpen, setCreateLibOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [libraries, setLibraries] = useState<ScenarioLibrarySet[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [createLibForm] = Form.useForm<{ name: string; description?: string }>();
  const [evalBag, setEvalBag] = useState<LogRecord | null>(null);

  useEffect(() => {
    setFilters({
      name: nameParam,
      sensor: '',
      scenarioId: scenarioIdParam,
    });
    form.setFieldsValue({
      name: nameParam || undefined,
      sensor: undefined,
    });
  }, [scenarioIdParam, nameParam, form]);

  const loader = useCallback(
    (page: number, pageSize: number) =>
      fetchDataLogs({
        page,
        pageSize,
        // 从场景库跳转时以 scenarioId 精确定位；name 仅作展示，避免与 bag_name 不一致导致 0 条
        name: filters.scenarioId ? undefined : filters.name || undefined,
        sensor: filters.sensor || undefined,
        scenarioId: filters.scenarioId || undefined,
      }),
    [filters],
  );
  const { records, total, page, pageSize, loading, setPage, setPageSize, reload } =
    usePageQuery<LogRecord>(loader, [filters]);

  useEffect(() => {
    setSelectedKeys([]);
  }, [filters]);

  const handleDelete = (record: LogRecord) => {
    Modal.confirm({
      title: '删除数据',
      content: `确认删除「${record.name}」？将从数据资产移除，并同步从已关联场景库中移出。BOS 文件不会删除。`,
      okType: 'danger',
      okText: '删除',
      onOk: async () => {
        await deleteScenario(record.id);
        message.success('已删除');
        setSelectedKeys((keys) => keys.filter((key) => key !== record.id));
        await reload();
      },
    });
  };

  const handleBatchDelete = () => {
    if (selectedKeys.length === 0) return;
    Modal.confirm({
      title: '批量删除',
      content: `确认删除已选的 ${selectedKeys.length} 条数据？将从数据资产移除，并同步从已关联场景库中移出。BOS 文件不会删除。`,
      okType: 'danger',
      okText: '删除',
      onOk: async () => {
        const result = await batchDeleteScenarios(selectedKeys);
        message.success(`已删除 ${result.deleted} 条`);
        setSelectedKeys([]);
        await reload();
      },
    });
  };

  const onFilter = (values: { name?: string; sensor?: string }) => {
    const next = {
      name: values.name ?? '',
      sensor: values.sensor ?? '',
      scenarioId: '',
    };
    setFilters(next);
    const params = new URLSearchParams();
    if (next.name) params.set('name', next.name);
    if (next.sensor) params.set('sensor', next.sensor);
    setSearchParams(params);
    setPage(1);
  };

  const clearScenarioFilter = () => {
    setFilters({ name: '', sensor: '', scenarioId: '' });
    form.resetFields();
    setSearchParams({});
    setPage(1);
  };

  const reloadLibraries = async () => {
    const res = await fetchScenarioLibraries({ page: 1, pageSize: 200 });
    setLibraries(res.records);
    return res.records;
  };

  const openManualCreate = async () => {
    setSaving(true);
    try {
      await reloadLibraries();
      manualForm.resetFields();
      manualForm.setFieldsValue({ scene: 'l4' });
      setManualOpen(true);
    } catch (e) {
      message.error(e instanceof Error ? e.message : '加载场景库失败');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateLibraryInline = async () => {
    const values = await createLibForm.validateFields();
    setSaving(true);
    try {
      const created = await createScenarioLibrary({
        name: values.name.trim(),
        description: values.description?.trim(),
      });
      const list = await reloadLibraries();
      const selected = (manualForm.getFieldValue('libraryIds') as string[] | undefined) ?? [];
      manualForm.setFieldsValue({ libraryIds: [...selected, created.id] });
      // ensure options include new id even if list fetch races
      if (!list.some((lib) => lib.id === created.id)) {
        setLibraries((prev) => [created, ...prev]);
      }
      message.success(`场景库「${created.name}」已创建`);
      setCreateLibOpen(false);
      createLibForm.resetFields();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '创建场景库失败');
    } finally {
      setSaving(false);
    }
  };

  const handleManualCreate = async () => {
    const values = await manualForm.validateFields();
    const libraryIds = values.libraryIds ?? [];
    if (!libraryIds.length) {
      message.error('请至少选择一个场景库');
      return;
    }
    setSaving(true);
    try {
      const created = await createScenario({
        bagName: values.bagName.trim(),
        sceneDisplayName: values.sceneDisplayName?.trim() || values.bagName.trim(),
        bosUrl: values.bosUrl.trim(),
        filePath: values.bosUrl.trim(),
        carId: values.carId?.trim(),
        label: values.label?.trim(),
        scene: values.scene?.trim() || 'l4',
        ingestStatus: 'MANUAL',
      });
      await Promise.all(libraryIds.map((libId) => addBagToScenarioLibrary(libId, created.id)));
      const libNames = libraries
        .filter((lib) => libraryIds.includes(lib.id))
        .map((lib) => `「${lib.name}」`)
        .join('、');
      message.success(`已录入 bag 并关联到${libNames || '场景库'}`);
      setManualOpen(false);
      manualForm.resetFields();
      await reload();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '录入失败');
    } finally {
      setSaving(false);
    }
  };

  const fromScenario = useMemo(() => Boolean(filters.scenarioId), [filters.scenarioId]);
  const scenarioLabel = nameParam || records[0]?.name || filters.scenarioId;

  const columns: ColumnsType<LogRecord> = useMemo(
    () => [
      {
        title: 'ID',
        dataIndex: 'id',
        width: 80,
        align: 'center',
      },
      {
        title: '日志名称',
        dataIndex: 'name',
        width: 200,
        ellipsis: true,
        render: (value: string) => <TableEllipsisCell text={value} />,
      },
      {
        title: 'PingCode ID',
        dataIndex: 'pingcodeNumber',
        width: 140,
        render: (value?: string) => <PingCodeLink issueId={value} />,
      },
      { title: '大小', dataIndex: 'size', width: 88 },
      { title: '时长', dataIndex: 'duration', width: 80 },
      {
        title: '传感器',
        dataIndex: 'sensors',
        width: 168,
        ellipsis: true,
        render: (value: string) => <TableEllipsisCell text={value} />,
      },
      {
        title: '采集时间',
        dataIndex: 'collectedAt',
        width: 148,
        render: (value: string) => (
          <Tooltip title={value} placement="topLeft">
            <span className="table-ellipsis-cell">{formatDatetime(value)}</span>
          </Tooltip>
        ),
      },
      {
        title: 'Ingest 状态',
        dataIndex: 'ingestStatus',
        width: 108,
        render: renderIngestStatus,
      },
      {
        title: '关联场景',
        dataIndex: 'name',
        width: 180,
        ellipsis: true,
        render: (value: string) => (
          <Tooltip title={value} placement="topLeft">
            <Link to={SCENARIO_LIBRARY_PATH} className="table-ellipsis-cell">
              {value}
            </Link>
          </Tooltip>
        ),
      },
      {
        title: '操作',
        key: 'actions',
        width: 180,
        fixed: 'right' as const,
        render: (_, record) => (
          <Space size={12} wrap={false} className="table-actions">
            <span className="op-link" onClick={() => setEvalBag(record)}>
              评价项配置
            </span>
            <span className="op-link danger" onClick={() => handleDelete(record)}>
              删除
            </span>
          </Space>
        ),
      },
    ],
    [handleDelete],
  );

  return (
    <div className="page-stack">
      <PageBreadcrumb
        items={[
          { title: '数据资产' },
          { title: '场景库', path: SCENARIO_LIBRARY_PATH },
          { title: '数据管理' },
        ]}
      />
      <div className="page-header">
        <div className="page-title" style={{ marginBottom: 0 }}>数据管理</div>
        <Space>
          <Button danger disabled={selectedKeys.length === 0} onClick={handleBatchDelete}>
            批量删除{selectedKeys.length > 0 ? ` (${selectedKeys.length})` : ''}
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => void openManualCreate()}>
            手动添加 Bag
          </Button>
        </Space>
      </div>

      {fromScenario && (
        <Alert
          type="success"
          showIcon
          message={`来自场景库：${scenarioLabel}`}
          action={
            <Space>
              <Link to={SCENARIO_LIBRARY_PATH}>返回场景库</Link>
              <Button size="small" onClick={clearScenarioFilter}>查看全部数据</Button>
            </Space>
          }
          style={{ marginBottom: 16 }}
        />
      )}

      {!fromScenario && (
        <Alert
          type="info"
          showIcon
          message="仅展示场景库已收录的数据资产"
          description="可从数据平台同步，或使用「手动添加 Bag」录入 BOS 路径并关联到场景库。"
          style={{ marginBottom: 16 }}
        />
      )}

      <Card className="filter-card">
        <Form form={form} layout="inline" onFinish={onFilter}>
          <Form.Item label="日志名称" name="name">
            <Input placeholder="bag 名 / 场景名 / PingCode 编号" style={{ width: 360 }} allowClear />
          </Form.Item>
          <Form.Item label="传感器" name="sensor">
            <Input placeholder="LiDAR / Camera" style={{ width: 160 }} />
          </Form.Item>
          <Form.Item>
            <Space>
              <Button type="primary" htmlType="submit">筛选</Button>
              {(filters.scenarioId || filters.name || filters.sensor) && (
                <Button onClick={clearScenarioFilter}>重置</Button>
              )}
            </Space>
          </Form.Item>
        </Form>
      </Card>

      <Card className="table-card" title={<span>共 {total} 条（场景库已收录）</span>}>
        <Table<LogRecord>
          className="scrollable-data-table"
          rowKey="id"
          loading={loading}
          dataSource={records}
          size="middle"
          scroll={{ x: 1240 }}
          rowSelection={{
            selectedRowKeys: selectedKeys,
            preserveSelectedRowKeys: true,
            onChange: (keys) => setSelectedKeys(keys.map(String)),
          }}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            pageSizeOptions: [10, 20, 50, 100],
            showTotal: (t) => `共 ${t} 条`,
            onChange: (p, ps) => {
              setPage(p);
              setPageSize(ps);
            },
          }}
          columns={columns}
        />
      </Card>

      <Modal
        title="手动添加 Bag"
        open={manualOpen}
        confirmLoading={saving}
        okText="录入并关联"
        cancelText="取消"
        destroyOnHidden
        width={680}
        onOk={() => void handleManualCreate()}
        onCancel={() => setManualOpen(false)}
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="填写 bag 元数据与 BOS 路径，保存后写入数据资产并加入所选场景库"
        />
        <Form form={manualForm} layout="vertical" preserve={false}>
          <Form.Item
            name="libraryIds"
            label="关联场景库"
            rules={[{ required: true, type: 'array', min: 1, message: '请至少选择一个场景库' }]}
            extra={
              <span>
                例如选择「仿真测试」；没有合适的可{' '}
                <a
                  onClick={(e) => {
                    e.preventDefault();
                    createLibForm.resetFields();
                    setCreateLibOpen(true);
                  }}
                >
                  新建场景库
                </a>
              </span>
            }
          >
            <Select
              mode="multiple"
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="选择要关联的场景库"
              options={libraries.map((lib) => ({
                value: lib.id,
                label: `${lib.name}（${lib.sceneCount} 个 bag）`,
              }))}
              notFoundContent="暂无场景库，可点击上方「新建场景库」"
            />
          </Form.Item>
          <Form.Item
            name="bagName"
            label="Bag 名称 / 数据编号"
            rules={[{ required: true, whitespace: true, message: '请输入 bag 名称' }]}
          >
            <Input placeholder="如 SL-E2521_1042_BAG_20260717171107000_717" />
          </Form.Item>
          <Form.Item name="sceneDisplayName" label="展示名称 / 场景名">
            <Input placeholder="可选，默认与 Bag 名称相同；可为 pnc_/alg_ 场景名" />
          </Form.Item>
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
          >
            <Input.TextArea rows={3} placeholder="bos:/adc-data-raw-prod/raw_data/.../bag/" />
          </Form.Item>
          <Form.Item name="carId" label="车辆 ID">
            <Input placeholder="如 E2521_1042" />
          </Form.Item>
          <Form.Item name="label" label="标签" extra="多个标签用逗号分隔，如 bag,pnc">
            <Input placeholder="bag,pnc" />
          </Form.Item>
          <Form.Item name="scene" label="场景类型" initialValue="l4">
            <Input placeholder="l4 / urban / highway" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="新建场景库"
        open={createLibOpen}
        confirmLoading={saving}
        okText="创建"
        cancelText="取消"
        destroyOnHidden
        onOk={() => void handleCreateLibraryInline()}
        onCancel={() => setCreateLibOpen(false)}
      >
        <Form form={createLibForm} layout="vertical" preserve={false}>
          <Form.Item
            name="name"
            label="场景库名称"
            rules={[{ required: true, whitespace: true, message: '请输入场景库名称' }]}
          >
            <Input placeholder="如 仿真测试" maxLength={64} />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea rows={2} maxLength={500} showCount placeholder="可选" />
          </Form.Item>
        </Form>
      </Modal>

      <BagEvalConfigModal
        open={Boolean(evalBag)}
        bagId={evalBag?.id}
        bagTitle={evalBag?.pingcodeNumber || evalBag?.name}
        onClose={() => setEvalBag(null)}
      />
    </div>
  );
}
