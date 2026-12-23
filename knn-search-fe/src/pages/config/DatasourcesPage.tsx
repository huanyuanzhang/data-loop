import {
  CheckCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ReloadOutlined,
  TableOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons'
import {
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  List,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  message,
} from 'antd'
import { useCallback, useEffect, useState } from 'react'
import { configApi } from '../../api/config'
import { getErrorMessage } from '../../api/http'
import { getModalContainer } from '../../runtime'
import type { VectorDatasourceView } from '../../types'

export function DatasourcesPage() {
  const [rows, setRows] = useState<VectorDatasourceView[]>([])
  const [loading, setLoading] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<VectorDatasourceView | null>(null)
  const [saving, setSaving] = useState(false)
  const [testingId, setTestingId] = useState<number | null>(null)
  const [collectionsModal, setCollectionsModal] = useState<{ title: string; items: string[] } | null>(null)
  const [form] = Form.useForm()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setRows(await configApi.listDatasources())
    } catch (e) {
      message.error(getErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const openCreate = () => {
    setEditing(null)
    form.resetFields()
    form.setFieldsValue({ engineType: 'SELECTDB', port: 9030, enabled: true, extraConfigJson: '{}' })
    setModalOpen(true)
  }

  const openEdit = (row: VectorDatasourceView) => {
    setEditing(row)
    form.setFieldsValue({ ...row, password: '' })
    setModalOpen(true)
  }

  const handleSave = async () => {
    try {
      const vals = await form.validateFields()
      setSaving(true)
      if (editing) {
        await configApi.updateDatasource(editing.id, vals)
        message.success('数据源已更新')
      } else {
        await configApi.createDatasource(vals)
        message.success('数据源已创建')
      }
      setModalOpen(false)
      load()
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return
      message.error(getErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  const handleTest = async (row: VectorDatasourceView) => {
    setTestingId(row.id)
    try {
      const res = await configApi.testDatasource(row.id)
      if (res.ok) {
        message.success(`${res.message}（${res.latencyMs}ms）`)
      } else {
        message.error(res.message)
      }
      load()
    } catch (e) {
      message.error(getErrorMessage(e))
    } finally {
      setTestingId(null)
    }
  }

  const handleBrowseCollections = async (row: VectorDatasourceView) => {
    try {
      const items = await configApi.listCollections(row.id)
      setCollectionsModal({ title: `${row.name}（${row.engineType}）表 / 集合列表`, items })
    } catch (e) {
      message.error(getErrorMessage(e))
    }
  }

  return (
    <div>
      <div className="page-header-bar">
        <div>
          <h2 className="page-title">向量数据源</h2>
          <p className="page-subtitle">统一纳管 SelectDB / Milvus 等多向量引擎，支持一键探活与表/集合探测</p>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={load}>刷新</Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>新增数据源</Button>
        </Space>
      </div>

      <Card>
        <Table
          rowKey="id"
          loading={loading}
          dataSource={rows}
          pagination={false}
          columns={[
            {
              title: '编码 / 名称',
              render: (_, r) => (
                <div>
                  <div style={{ fontWeight: 500 }}>{r.name}</div>
                  <div style={{ fontSize: 12, color: '#86909c' }}>{r.code}</div>
                </div>
              ),
            },
            {
              title: '向量引擎',
              dataIndex: 'engineType',
              render: (v: string) => <Tag color={v === 'SELECTDB' ? 'blue' : 'purple'}>{v}</Tag>,
            },
            {
              title: '地址与库名',
              render: (_, r) => (
                <span style={{ fontFamily: 'monospace', fontSize: 12 }}>
                  {r.host}:{r.port}{r.databaseName ? `/${r.databaseName}` : ''}
                </span>
              ),
            },
            {
              title: '最近探活',
              render: (_, r) => (
                <Space direction="vertical" size={2}>
                  <Tag color={r.lastCheckStatus === 'HEALTHY' ? 'green' : r.lastCheckStatus === 'UNHEALTHY' ? 'red' : 'default'}>
                    {r.lastCheckStatus || 'UNKNOWN'}
                  </Tag>
                  {r.lastCheckMessage && <span style={{ fontSize: 11, color: '#86909c' }}>{r.lastCheckMessage}</span>}
                </Space>
              ),
            },
            {
              title: '状态',
              dataIndex: 'enabled',
              render: (v: boolean) => (v ? <Tag icon={<CheckCircleOutlined />} color="success">启用</Tag> : <Tag>停用</Tag>),
            },
            {
              title: '操作',
              width: 260,
              render: (_, r) => (
                <Space size="small">
                  <Button size="small" icon={<ThunderboltOutlined />} loading={testingId === r.id} onClick={() => handleTest(r)}>
                    测试
                  </Button>
                  <Button size="small" icon={<TableOutlined />} onClick={() => handleBrowseCollections(r)}>
                    表/集合
                  </Button>
                  <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(r)} />
                  <Popconfirm title="确认删除该数据源？" onConfirm={async () => { await configApi.deleteDatasource(r.id); message.success('已删除'); load() }}>
                    <Button size="small" danger icon={<DeleteOutlined />} />
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        getContainer={getModalContainer}
        title={editing ? `编辑数据源：${editing.code}` : '新增向量数据源'}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={handleSave}
        confirmLoading={saving}
        width={620}
      >
        <Form form={form} layout="vertical">
          <Space style={{ display: 'flex' }} align="start">
            <Form.Item name="code" label="唯一编码" rules={[{ required: true }]} style={{ width: 260 }}>
              <Input disabled={Boolean(editing)} placeholder="如 selectdb-prod / milvus-local" />
            </Form.Item>
            <Form.Item name="name" label="展示名称" rules={[{ required: true }]} style={{ width: 290 }}>
              <Input placeholder="如 SelectDB 智驾挖掘库" />
            </Form.Item>
          </Space>
          <Form.Item name="engineType" label="引擎类型" rules={[{ required: true }]}>
            <Select
              options={[
                { value: 'SELECTDB', label: 'SelectDB / Apache Doris 4.x（MySQL JDBC）' },
                { value: 'MILVUS', label: 'Milvus 2.5+/2.6（REST API v2）' },
              ]}
              onChange={(val) => form.setFieldValue('port', val === 'MILVUS' ? 19530 : 9030)}
            />
          </Form.Item>
          <Space style={{ display: 'flex' }} align="start">
            <Form.Item name="host" label="主机地址" rules={[{ required: true }]} style={{ width: 340 }}>
              <Input placeholder="IP 或域名（Milvus 也可写 http://127.0.0.1:19530）" />
            </Form.Item>
            <Form.Item name="port" label="端口" rules={[{ required: true }]} style={{ width: 100 }}>
              <InputNumber min={1} max={65535} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="databaseName" label="库名" style={{ width: 110 }}>
              <Input placeholder="test / default" />
            </Form.Item>
          </Space>
          <Space style={{ display: 'flex' }} align="start">
            <Form.Item name="username" label="用户名" style={{ width: 260 }}>
              <Input placeholder="SelectDB 用户名或 Milvus 用户" />
            </Form.Item>
            <Form.Item name="password" label={editing?.hasPassword ? '密码 / Token（留空保持不变）' : '密码 / Token'} style={{ width: 290 }}>
              <Input.Password placeholder="加密落库，不在接口回传" />
            </Form.Item>
          </Space>
          <Form.Item name="description" label="备注说明">
            <Input.TextArea rows={2} />
          </Form.Item>
          <Form.Item name="enabled" label="启用" valuePropName="checked">
            <Switch />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        getContainer={getModalContainer}
        title={collectionsModal?.title}
        open={Boolean(collectionsModal)}
        footer={null}
        onCancel={() => setCollectionsModal(null)}
      >
        <List
          size="small"
          bordered
          dataSource={collectionsModal?.items ?? []}
          locale={{ emptyText: '未发现表或集合' }}
          renderItem={(item) => <List.Item style={{ fontFamily: 'monospace' }}>{item}</List.Item>}
        />
      </Modal>
    </div>
  )
}
