import { PlusOutlined } from '@ant-design/icons';
import {
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Modal,
  Space,
  Switch,
  Table,
  Tag,
  message,
} from 'antd';
import { useCallback, useState } from 'react';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import {
  createRecordType,
  deleteRecordType,
  fetchRecordTypes,
  updateRecordType,
} from '../../api/recordType';
import { usePageQuery } from '../../hooks/usePageQuery';
import type { RecordTypeConfig } from '../../types';

interface RecordTypeFormValues {
  typeCode: string;
  label: string;
  description?: string;
  enabled: boolean;
  sortOrder: number;
}

export default function RecordTypesPage() {
  const [form] = Form.useForm<RecordTypeFormValues>();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loader = useCallback(
    (page: number, pageSize: number) => fetchRecordTypes({ page, pageSize }),
    [],
  );
  const { records, total, page, pageSize, loading, setPage, setPageSize, reload } =
    usePageQuery<RecordTypeConfig>(loader, []);

  const openCreate = () => {
    setEditingId(null);
    form.resetFields();
    form.setFieldsValue({ enabled: true, sortOrder: 0 });
    setModalOpen(true);
  };

  const openEdit = (record: RecordTypeConfig) => {
    setEditingId(record.id);
    form.setFieldsValue({
      typeCode: record.typeCode,
      label: record.label,
      description: record.description,
      enabled: record.enabled,
      sortOrder: record.sortOrder,
    });
    setModalOpen(true);
  };

  const handleSave = async () => {
    const values = await form.validateFields();
    setSaving(true);
    try {
      if (editingId) {
        await updateRecordType(editingId, values);
        message.success('录制类型已更新');
      } else {
        await createRecordType(values);
        message.success('录制类型已创建');
      }
      setModalOpen(false);
      reload();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (record: RecordTypeConfig) => {
    Modal.confirm({
      title: '删除录制类型',
      content: `确认删除「${record.label}」？`,
      okType: 'danger',
      onOk: async () => {
        await deleteRecordType(record.id);
        message.success('录制类型已删除');
        reload();
      },
    });
  };

  return (
    <div className="page-stack">
      <PageBreadcrumb items={[{ title: '平台配置' }, { title: '录制类型' }]} />

      <div className="page-header">
        <div>
          <div className="page-title" style={{ marginBottom: 4 }}>录制类型</div>
          <span style={{ color: '#86909c', fontSize: 14 }}>
            维护仿真任务录制 topic 类型，创建任务时以中文名称展示
          </span>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
          新建录制类型
        </Button>
      </div>


      <Card className="table-card" title={<span>共 {total} 个录制类型</span>}>
        <Table<RecordTypeConfig>
          rowKey="id"
          size="small"
          loading={loading}
          dataSource={records}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            pageSizeOptions: [10, 20, 50],
            showTotal: (t) => `共 ${t} 条`,
            onChange: (p, ps) => {
              setPage(p);
              setPageSize(ps);
            },
          }}
          columns={[
            { title: '类型编码', dataIndex: 'typeCode', width: 140 },
            { title: '中文名称', dataIndex: 'label', width: 160 },
            { title: '说明', dataIndex: 'description', ellipsis: true },
            { title: '排序', dataIndex: 'sortOrder', width: 80, align: 'center' },
            {
              title: '状态',
              dataIndex: 'enabled',
              width: 90,
              render: (enabled: boolean) => (
                <Tag color={enabled ? 'success' : 'default'} bordered={false}>
                  {enabled ? '启用' : '停用'}
                </Tag>
              ),
            },
            {
              title: '操作',
              width: 140,
              render: (_, record) => (
                <Space size={0}>
                  <span className="op-link" onClick={() => openEdit(record)}>编辑</span>
                  <span className="op-link danger" onClick={() => handleDelete(record)}>删除</span>
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        title={editingId ? '编辑录制类型' : '新建录制类型'}
        open={modalOpen}
        onOk={handleSave}
        confirmLoading={saving}
        onCancel={() => setModalOpen(false)}
        okText="保存"
      >
        <Form form={form} layout="vertical">
          <Form.Item
            name="typeCode"
            label="类型编码"
            rules={[{ required: true, message: '请输入类型编码' }]}
            extra="提交任务时使用，如 pnc_topic"
          >
            <Input placeholder="pnc_topic" disabled={Boolean(editingId)} />
          </Form.Item>
          <Form.Item
            name="label"
            label="中文名称"
            rules={[{ required: true, message: '请输入中文名称' }]}
          >
            <Input placeholder="规控 Topic" />
          </Form.Item>
          <Form.Item name="description" label="说明">
            <Input.TextArea rows={2} placeholder="可选说明" />
          </Form.Item>
          <Form.Item name="sortOrder" label="排序">
            <InputNumber min={0} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="enabled" label="启用" valuePropName="checked">
            <Switch />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
