import { PlusOutlined, ReloadOutlined, ThunderboltOutlined } from '@ant-design/icons';
import {
  App,
  Button,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createOnnxReplayConfig,
  deleteOnnxReplayConfig,
  fetchOnnxReplayConfigs,
  updateOnnxReplayConfig,
} from '../../api/onnxReplay';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import { MODEL_CATEGORY_OPTIONS } from '../../utils/modelCategory';
import TableEllipsisCell, { formatDatetime } from '../../components/TableEllipsisCell';
import type {
  CreateReplayConfigRequest,
  ReplayConfigConstant,
} from '../../types/onnxReplay';

const { Text } = Typography;
export default function OnnxReplayConfigsPage() {
  const { message, modal } = App.useApp();
  const [records, setRecords] = useState<ReplayConfigConstant[]>([]);
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ReplayConfigConstant>();
  const [submitting, setSubmitting] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [enabled, setEnabled] = useState<boolean>();
  const [form] = Form.useForm<CreateReplayConfigRequest>();

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const next = await fetchOnnxReplayConfigs(false);
      setRecords(Array.isArray(next) ? next : []);
    } catch (requestError) {
      message.error(requestError instanceof Error ? requestError.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [message]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const openCreate = () => {
    setEditing(undefined);
    form.setFieldsValue({
      name: undefined,
      configPath: undefined,
      description: undefined,
      enabled: true,
      sortOrder: 100,
    });
    setModalOpen(true);
  };

  const openEdit = (record: ReplayConfigConstant) => {
    setEditing(record);
    form.setFieldsValue({
      name: record.name,
      configPath: record.configPath,
      description: record.description ?? undefined,
      enabled: record.enabled,
      sortOrder: record.sortOrder,
    });
    setModalOpen(true);
  };

  const submit = async () => {
    const values = await form.validateFields();
    setSubmitting(true);
    try {
      const body: CreateReplayConfigRequest = {
        name: values.name.trim(),
        configPath: values.configPath.trim(),
        description: values.description?.trim() || undefined,
        enabled: values.enabled !== false,
        sortOrder: values.sortOrder ?? 100,
      };
      if (editing) {
        await updateOnnxReplayConfig(editing.id, body);
        message.success('YAML 配置已更新');
      } else {
        await createOnnxReplayConfig(body);
        message.success('YAML 配置已创建');
      }
      setModalOpen(false);
      form.resetFields();
      await reload();
    } catch (requestError) {
      message.error(requestError instanceof Error ? requestError.message : '保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  const columns: ColumnsType<ReplayConfigConstant> = [
    {
      title: '模型类别',
      dataIndex: 'name',
      width: 110,
      render: (value: string) => <Text strong>{value}</Text>,
    },
    {
      title: 'YAML 地址',
      dataIndex: 'configPath',
      width: 190,
      render: (value: string) => <Text code>{value}</Text>,
    },
    {
      title: '描述',
      dataIndex: 'description',
      width: 220,
      render: (value?: string) => <TableEllipsisCell text={value} fallback="-" maxWidth={190} />,
    },
    {
      title: '排序',
      dataIndex: 'sortOrder',
      width: 80,
    },
    {
      title: '状态',
      dataIndex: 'enabled',
      width: 90,
      render: (enabled: boolean) =>
        enabled ? <Tag color="success">启用</Tag> : <Tag>停用</Tag>,
    },
    {
      title: '更新时间',
      dataIndex: 'updatedAt',
      width: 200,
      render: (value?: string) => formatDatetime(value),
    },
    {
      title: '操作',
      width: 100,
      fixed: 'right',
      render: (_, record) => (
        <Space>
          <Button type="link" size="small" onClick={() => openEdit(record)}>
            编辑
          </Button>
          <Button
            type="link"
            size="small"
            danger
            onClick={() => {
              modal.confirm({
                title: `删除配置「${record.name}」？`,
                content: `将删除 ${record.configPath} 并解除模型版本和产物关联，不会删除 BOS 上的模型文件。`,
                okText: '删除',
                okButtonProps: { danger: true },
                onOk: async () => {
                  try {
                    await deleteOnnxReplayConfig(record.id);
                    message.success('已删除');
                    await reload();
                  } catch (requestError) {
                    message.error(
                      requestError instanceof Error ? requestError.message : '删除失败',
                    );
                  }
                },
              });
            }}
          >
            删除
          </Button>
        </Space>
      ),
    },
  ];

  const filteredRecords = useMemo(() => records.filter((record) => {
    const matchesKeyword = !keyword || `${record.name} ${record.configPath}`.toLowerCase().includes(keyword.toLowerCase());
    return matchesKeyword && (enabled === undefined || record.enabled === enabled);
  }), [enabled, keyword, records]);

  return (
    <div className="page-stack onnx-replay-page">
      <PageBreadcrumb
        items={[
          { title: '仿真任务' },
          { title: '模型回灌与评测', path: '/sim/onnx-replay' },
          { title: '运行配置' },
        ]}
      />
      <div className="onnx-model-vault">
        <div className="onnx-model-vault__header">
          <div>
            <div className="onnx-workbench-kicker">
              <ThunderboltOutlined />
              Configuration Library
            </div>
            <h1 className="onnx-workbench-title">回灌 YAML 配置库</h1>
            <p className="onnx-workbench-desc">
              登记流水线可使用的 YAML 配置路径；模型与 YAML 的关联在模型管理中选择。
            </p>
          </div>
        </div>
        <div className="onnx-model-vault__toolbar">
          <Space size={12} wrap style={{ flex: 1 }}>
            <Space size={8}>
              <Text type="secondary">模型类别</Text>
              <Input.Search
                allowClear
                placeholder="搜索名称或配置路径"
                onSearch={(value) => setKeyword(value.trim())}
                style={{ width: 260 }}
              />
            </Space>
            <Select
              allowClear
              placeholder="状态"
              options={[{ label: '启用', value: true }, { label: '停用', value: false }]}
              onChange={setEnabled}
              style={{ width: 120 }}
            />
          </Space>
          <Space>
            <Button icon={<ReloadOutlined />} onClick={() => void reload()} loading={loading}>
              刷新
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              新建配置
            </Button>
          </Space>
        </div>
        <Table<ReplayConfigConstant>
          className="scrollable-data-table"
          rowKey="id"
          loading={loading}
          columns={columns}
          dataSource={filteredRecords}
          pagination={false}
          tableLayout="fixed"
          scroll={{ x: 1000 }}
        />
      </div>

      <Modal
        title={editing ? '编辑配置' : '新建配置'}
        open={modalOpen}
        confirmLoading={submitting}
        okText="保存"
        destroyOnHidden
        onOk={() => void submit()}
        onCancel={() => {
          setModalOpen(false);
          setEditing(undefined);
          form.resetFields();
        }}
      >
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item
            name="name"
            label="模型类别"
            rules={[{ required: true, whitespace: true, message: '请输入模型类别' }]}
          >
            <Select showSearch placeholder="选择模型类别" options={MODEL_CATEGORY_OPTIONS.map((value) => ({ value }))} />
          </Form.Item>
          <Form.Item
            name="configPath"
            label="配置路径"
            rules={[
              { required: true, whitespace: true, message: '请输入配置路径' },
            ]}
            extra="对应流水线参数 config，文件需存在于算法镜像/组件内"
          >
            <Input placeholder="config/fu25d.yaml" maxLength={255} />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea rows={2} maxLength={500} showCount />
          </Form.Item>
          <Form.Item name="sortOrder" label="排序" extra="数值越小越靠前">
            <InputNumber min={0} max={9999} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="enabled" label="启用" valuePropName="checked">
            <Switch checkedChildren="启用" unCheckedChildren="停用" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
