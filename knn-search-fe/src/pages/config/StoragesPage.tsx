import { DeleteOutlined, EditOutlined, PlusOutlined, ReloadOutlined, ThunderboltOutlined } from '@ant-design/icons'
import {
  Button,
  Card,
  Form,
  Input,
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
import type { ObjectStorageView } from '../../types'

export function StoragesPage() {
  const [rows, setRows] = useState<ObjectStorageView[]>([])
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<ObjectStorageView | null>(null)
  const [testingId, setTestingId] = useState<number | null>(null)
  const [form] = Form.useForm()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setRows(await configApi.listStorages())
    } catch (e) {
      message.error(getErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const handleSave = async () => {
    try {
      const vals = await form.validateFields()
      if (editing) {
        await configApi.updateStorage(editing.id, vals)
        message.success('对象存储已更新')
      } else {
        await configApi.createStorage(vals)
        message.success('对象存储已创建')
      }
      setOpen(false)
      load()
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return
      message.error(getErrorMessage(e))
    }
  }

  const handleTest = async (row: ObjectStorageView) => {
    setTestingId(row.id)
    try {
      const res = await configApi.testStorage(row.id)
      if (res.ok) message.success(`${res.message}（${res.latencyMs}ms）`)
      else message.error(res.message)
    } catch (e) {
      message.error(getErrorMessage(e))
    } finally {
      setTestingId(null)
    }
  }

  return (
    <div>
      <div className="page-header-bar">
        <div>
          <h2 className="page-title">对象存储</h2>
          <p className="page-subtitle">配置百度云 BOS（支持 data.tar + index.parquet 字节范围读）与阿里云 OSS，用于帧图预览代理与以图搜图</p>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={load}>刷新</Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setEditing(null)
              form.resetFields()
              form.setFieldsValue({ storageType: 'BOS', endpoint: 'bj.bcebos.com', enabled: true })
              setOpen(true)
            }}
          >
            新增对象存储
          </Button>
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
            { title: '类型', dataIndex: 'storageType', render: (v: string) => <Tag color={v === 'BOS' ? 'blue' : 'orange'}>{v}</Tag> },
            { title: 'Endpoint', dataIndex: 'endpoint' },
            { title: '默认 Bucket', dataIndex: 'defaultBucket' },
            { title: 'SecretKey', render: (_, r) => (r.hasSecretKey ? <Tag color="green">已加密存储</Tag> : <Tag>未设置</Tag>) },
            {
              title: '操作',
              width: 200,
              render: (_, r) => (
                <Space size="small">
                  <Button size="small" icon={<ThunderboltOutlined />} loading={testingId === r.id} onClick={() => handleTest(r)}>测试</Button>
                  <Button size="small" icon={<EditOutlined />} onClick={() => { setEditing(r); form.setFieldsValue({ ...r, secretKey: '' }); setOpen(true) }} />
                  <Popconfirm title="确认删除？" onConfirm={async () => { await configApi.deleteStorage(r.id); message.success('已删除'); load() }}>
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
        title={editing ? `编辑对象存储：${editing.code}` : '新增对象存储'}
        open={open}
        onCancel={() => setOpen(false)}
        onOk={handleSave}
        width={600}
      >
        <Form form={form} layout="vertical">
          <Space style={{ display: 'flex' }}>
            <Form.Item name="code" label="唯一编码" rules={[{ required: true }]} style={{ width: 250 }}>
              <Input disabled={Boolean(editing)} placeholder="如 bos-prod" />
            </Form.Item>
            <Form.Item name="name" label="展示名称" rules={[{ required: true }]} style={{ width: 280 }}>
              <Input placeholder="如 百度云 BOS 路采生产桶" />
            </Form.Item>
          </Space>
          <Space style={{ display: 'flex' }}>
            <Form.Item name="storageType" label="类型" rules={[{ required: true }]} style={{ width: 150 }}>
              <Select options={[{ value: 'BOS' }, { value: 'OSS' }]} />
            </Form.Item>
            <Form.Item name="endpoint" label="Endpoint" rules={[{ required: true }]} style={{ width: 220 }}>
              <Input placeholder="bj.bcebos.com" />
            </Form.Item>
            <Form.Item name="defaultBucket" label="默认 Bucket" style={{ width: 160 }}>
              <Input placeholder="adc-data-process-prod" />
            </Form.Item>
          </Space>
          <Form.Item name="accessKey" label="Access Key ID" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="secretKey" label={editing?.hasSecretKey ? 'Secret Access Key（留空不变）' : 'Secret Access Key'}>
            <Input.Password />
          </Form.Item>
          <Form.Item name="enabled" label="启用" valuePropName="checked"><Switch /></Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
