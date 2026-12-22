import { PlusOutlined } from '@ant-design/icons';
import {
  Button,
  Card,
  Col,
  Form,
  Input,
  InputNumber,
  Modal,
  Row,
  Space,
  Switch,
  Table,
  Tag,
  message,
} from 'antd';
import { useCallback, useEffect, useState } from 'react';
import {
  createDictItem,
  createDictType,
  deleteDictItem,
  deleteDictType,
  fetchDictItems,
  fetchDictTypes,
  updateDictItem,
  updateDictType,
} from '../../api/dict';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import { usePageQuery } from '../../hooks/usePageQuery';
import type { DictItemConfig, DictTypeConfig } from '../../types';

interface TypeFormValues {
  typeCode: string;
  name: string;
  description?: string;
  enabled: boolean;
  sortOrder: number;
}

interface ItemFormValues {
  itemCode: string;
  label: string;
  description?: string;
  enabled: boolean;
  sortOrder: number;
}

export default function DictsPage() {
  const [typeForm] = Form.useForm<TypeFormValues>();
  const [itemForm] = Form.useForm<ItemFormValues>();
  const [types, setTypes] = useState<DictTypeConfig[]>([]);
  const [typesLoading, setTypesLoading] = useState(false);
  const [selectedType, setSelectedType] = useState<DictTypeConfig | null>(null);
  const [typeModalOpen, setTypeModalOpen] = useState(false);
  const [editingTypeId, setEditingTypeId] = useState<string | null>(null);
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [keyword, setKeyword] = useState('');

  const loadTypes = useCallback(async () => {
    setTypesLoading(true);
    try {
      const res = await fetchDictTypes({ page: 1, pageSize: 100 });
      setTypes(res.records);
      setSelectedType((prev) => {
        if (!prev) return res.records[0] ?? null;
        return res.records.find((item) => item.id === prev.id) ?? res.records[0] ?? null;
      });
    } finally {
      setTypesLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTypes();
  }, [loadTypes]);

  const loader = useCallback(
    (page: number, pageSize: number) => {
      if (!selectedType) {
        return Promise.resolve({ records: [], total: 0, page, pageSize, totalPages: 0 });
      }
      return fetchDictItems({
        typeCode: selectedType.typeCode,
        page,
        pageSize,
        keyword: keyword || undefined,
      });
    },
    [selectedType, keyword],
  );
  const { records, total, page, pageSize, loading, setPage, setPageSize, reload } =
    usePageQuery<DictItemConfig>(loader, [selectedType?.typeCode, keyword]);

  const openCreateType = () => {
    setEditingTypeId(null);
    typeForm.resetFields();
    typeForm.setFieldsValue({ enabled: true, sortOrder: types.length + 1 });
    setTypeModalOpen(true);
  };

  const openEditType = (record: DictTypeConfig) => {
    setEditingTypeId(record.id);
    typeForm.setFieldsValue({
      typeCode: record.typeCode,
      name: record.name,
      description: record.description,
      enabled: record.enabled,
      sortOrder: record.sortOrder,
    });
    setTypeModalOpen(true);
  };

  const handleSaveType = async () => {
    const values = await typeForm.validateFields();
    setSaving(true);
    try {
      if (editingTypeId) {
        await updateDictType(editingTypeId, values);
        message.success('字典已更新');
      } else {
        await createDictType(values);
        message.success('字典已创建');
      }
      setTypeModalOpen(false);
      await loadTypes();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteType = (record: DictTypeConfig) => {
    Modal.confirm({
      title: '删除字典',
      content: `确认删除「${record.name}」及其全部词条？`,
      okType: 'danger',
      onOk: async () => {
        await deleteDictType(record.id);
        message.success('字典已删除');
        await loadTypes();
      },
    });
  };

  const openCreateItem = () => {
    if (!selectedType) return;
    setEditingItemId(null);
    itemForm.resetFields();
    itemForm.setFieldsValue({ enabled: true, sortOrder: total + 1 });
    setItemModalOpen(true);
  };

  const openEditItem = (record: DictItemConfig) => {
    setEditingItemId(record.id);
    itemForm.setFieldsValue({
      itemCode: record.itemCode,
      label: record.label,
      description: record.description,
      enabled: record.enabled,
      sortOrder: record.sortOrder,
    });
    setItemModalOpen(true);
  };

  const handleSaveItem = async () => {
    if (!selectedType) return;
    const values = await itemForm.validateFields();
    setSaving(true);
    try {
      if (editingItemId) {
        await updateDictItem(editingItemId, values);
        message.success('词条已更新');
      } else {
        await createDictItem(selectedType.typeCode, values);
        message.success('词条已创建');
      }
      setItemModalOpen(false);
      reload();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteItem = (record: DictItemConfig) => {
    Modal.confirm({
      title: '删除词条',
      content: `确认删除「${record.label}」？`,
      okType: 'danger',
      onOk: async () => {
        await deleteDictItem(record.id);
        message.success('词条已删除');
        reload();
      },
    });
  };

  return (
    <div className="page-stack">
      <PageBreadcrumb items={[{ title: '平台配置' }, { title: '字典管理' }]} />
      <div className="page-header">
        <div>
          <div className="page-title" style={{ marginBottom: 4 }}>
            字典管理
          </div>
          <span style={{ color: '#86909c', fontSize: 14 }}>
            维护平台各类字典。Bag 标签只展示白名单词条，不会把测试脏数据扫进筛选。
          </span>
        </div>
      </div>

      <Row gutter={16}>
        <Col xs={24} md={8} xl={6}>
          <Card
            className="table-card"
            loading={typesLoading}
            title="字典类型"
            extra={
              <Button type="link" size="small" icon={<PlusOutlined />} onClick={openCreateType}>
                新建
              </Button>
            }
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {types.map((item) => {
                const active = selectedType?.id === item.id;
                return (
                  <div
                    key={item.id}
                    onClick={() => {
                      setSelectedType(item);
                      setKeyword('');
                      setPage(1);
                    }}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      cursor: 'pointer',
                      border: active ? '1px solid #165dff' : '1px solid #e5e6eb',
                      background: active ? '#f2f3ff' : '#fff',
                    }}
                  >
                    <div style={{ fontWeight: 600 }}>{item.name}</div>
                    <div style={{ color: '#86909c', fontSize: 12 }}>{item.typeCode}</div>
                    <Space size={8} style={{ marginTop: 8 }}>
                      <Tag color={item.enabled ? 'success' : 'default'} bordered={false}>
                        {item.enabled ? '启用' : '停用'}
                      </Tag>
                      <span className="op-link" onClick={(event) => {
                        event.stopPropagation();
                        openEditType(item);
                      }}>
                        编辑
                      </span>
                      <span
                        className="op-link danger"
                        onClick={(event) => {
                          event.stopPropagation();
                          handleDeleteType(item);
                        }}
                      >
                        删除
                      </span>
                    </Space>
                  </div>
                );
              })}
              {types.length === 0 && (
                <span style={{ color: '#86909c' }}>暂无字典，请先新建</span>
              )}
            </div>
          </Card>
        </Col>
        <Col xs={24} md={16} xl={18}>
          <Card
            className="table-card"
            title={
              selectedType
                ? `${selectedType.name} · ${selectedType.typeCode} · 共 ${total} 条`
                : '词条'
            }
            extra={
              <Button type="primary" icon={<PlusOutlined />} disabled={!selectedType} onClick={openCreateItem}>
                新建词条
              </Button>
            }
          >
            <Form
              layout="inline"
              style={{ marginBottom: 16 }}
              onFinish={(values: { keyword?: string }) => {
                setPage(1);
                setKeyword(values.keyword?.trim() ?? '');
              }}
            >
              <Form.Item name="keyword">
                <Input allowClear placeholder="编码 / 名称" style={{ width: 220 }} />
              </Form.Item>
              <Form.Item>
                <Button type="primary" htmlType="submit">
                  筛选
                </Button>
              </Form.Item>
            </Form>
            <Table<DictItemConfig>
              rowKey="id"
              size="small"
              loading={loading}
              dataSource={records}
              pagination={{
                current: page,
                pageSize,
                total,
                showSizeChanger: true,
                pageSizeOptions: [10, 20, 50, 100],
                showTotal: (count) => `共 ${count} 条`,
                onChange: (nextPage, nextPageSize) => {
                  setPage(nextPage);
                  setPageSize(nextPageSize);
                },
              }}
              columns={[
                { title: '编码', dataIndex: 'itemCode', width: 140 },
                { title: '名称', dataIndex: 'label', width: 160 },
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
                      <span className="op-link" onClick={() => openEditItem(record)}>
                        编辑
                      </span>
                      <span className="op-link danger" onClick={() => handleDeleteItem(record)}>
                        删除
                      </span>
                    </Space>
                  ),
                },
              ]}
            />
          </Card>
        </Col>
      </Row>

      <Modal
        title={editingTypeId ? '编辑字典' : '新建字典'}
        open={typeModalOpen}
        onOk={() => void handleSaveType()}
        confirmLoading={saving}
        onCancel={() => setTypeModalOpen(false)}
        okText="保存"
      >
        <Form form={typeForm} layout="vertical">
          <Form.Item
            name="typeCode"
            label="字典编码"
            rules={[
              { required: true, message: '请输入字典编码' },
              { pattern: /^[a-zA-Z][a-zA-Z0-9_]*$/, message: '以字母开头，仅字母数字下划线' },
            ]}
            extra="创建后不可改，如 bag_tag"
          >
            <Input placeholder="bag_tag" disabled={Boolean(editingTypeId)} />
          </Form.Item>
          <Form.Item name="name" label="字典名称" rules={[{ required: true, message: '请输入字典名称' }]}>
            <Input placeholder="Bag 标签" />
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

      <Modal
        title={editingItemId ? '编辑词条' : '新建词条'}
        open={itemModalOpen}
        onOk={() => void handleSaveItem()}
        confirmLoading={saving}
        onCancel={() => setItemModalOpen(false)}
        okText="保存"
      >
        <Form form={itemForm} layout="vertical">
          <Form.Item
            name="itemCode"
            label="词条编码"
            rules={[
              { required: true, message: '请输入词条编码' },
              { pattern: /^[a-zA-Z][a-zA-Z0-9_]*$/, message: '以字母开头，仅字母数字下划线' },
            ]}
          >
            <Input placeholder="pnc" />
          </Form.Item>
          <Form.Item name="label" label="展示名称" rules={[{ required: true, message: '请输入展示名称' }]}>
            <Input placeholder="规控 (pnc)" />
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
