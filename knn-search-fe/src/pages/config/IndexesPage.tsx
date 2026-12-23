import { DeleteOutlined, EditOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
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
import type {
  EmbeddingModelView,
  ObjectStorageView,
  RetrievalIndexConfig,
  VectorDatasourceView,
} from '../../types'

export function IndexesPage() {
  const [rows, setRows] = useState<RetrievalIndexConfig[]>([])
  const [datasources, setDatasources] = useState<VectorDatasourceView[]>([])
  const [models, setModels] = useState<EmbeddingModelView[]>([])
  const [storages, setStorages] = useState<ObjectStorageView[]>([])
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<RetrievalIndexConfig | null>(null)
  const [form] = Form.useForm()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [idxs, dss, ms, sts] = await Promise.all([
        configApi.listIndexes(),
        configApi.listDatasources(),
        configApi.listEmbeddingModels(),
        configApi.listStorages(),
      ])
      setRows(idxs)
      setDatasources(dss)
      setModels(ms)
      setStorages(sts)
    } catch (e) {
      message.error(getErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const dsMap = new Map(datasources.map((d) => [d.id, d]))
  const modelMap = new Map(models.map((m) => [m.id, m]))
  const storageMap = new Map(storages.map((s) => [s.id, s]))

  const handleSave = async () => {
    try {
      const vals = await form.validateFields()
      if (editing) {
        await configApi.updateIndex(editing.id, vals)
        message.success('检索索引已更新')
      } else {
        await configApi.createIndex(vals)
        message.success('检索索引已创建')
      }
      setOpen(false)
      load()
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return
      message.error(getErrorMessage(e))
    }
  }

  return (
    <div>
      <div className="page-header-bar">
        <div>
          <h2 className="page-title">检索索引绑定</h2>
          <p className="page-subtitle">将「向量数据源 + 表/集合 + Embedding 模型 + embedding_ver + 对象存储」绑定为可检索视图，支持多模型并行对比</p>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={load}>刷新</Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setEditing(null)
              form.resetFields()
              form.setFieldsValue({ enabled: true, fieldMappingJson: '{}' })
              setOpen(true)
            }}
          >
            新建检索索引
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
            {
              title: '数据源 & 表/集合',
              render: (_, r) => {
                const ds = dsMap.get(r.datasourceId)
                return (
                  <Space direction="vertical" size={2}>
                    <Space size={4}>
                      <Tag color={ds?.engineType === 'SELECTDB' ? 'blue' : 'purple'}>{ds?.engineType ?? '-'}</Tag>
                      <span>{ds?.name ?? r.datasourceId}</span>
                    </Space>
                    <span style={{ fontFamily: 'monospace', fontSize: 12, color: '#4e5969' }}>
                      {r.collectionOrTable}
                      {r.embeddingVerFilter ? ` [ver=${r.embeddingVerFilter}]` : ''}
                    </span>
                  </Space>
                )
              },
            },
            {
              title: '绑定 Embedding 模型',
              render: (_, r) => {
                const imgM = modelMap.get(r.imageEmbeddingModelId)
                const txtM = r.textEmbeddingModelId ? modelMap.get(r.textEmbeddingModelId) : null
                return (
                  <Space direction="vertical" size={2}>
                    <span>图侧：{imgM ? `${imgM.name} (${imgM.dimension}d)` : r.imageEmbeddingModelId}</span>
                    <span style={{ fontSize: 12, color: '#86909c' }}>
                      文侧：{txtM ? `${txtM.name} (${txtM.dimension}d)` : '复用图侧多模态模型'}
                    </span>
                  </Space>
                )
              },
            },
            {
              title: '帧图存储',
              render: (_, r) => (r.storageId ? storageMap.get(r.storageId)?.name ?? r.storageId : <Tag>未绑定</Tag>),
            },
            {
              title: '操作',
              width: 140,
              render: (_, r) => (
                <Space size="small">
                  <Button
                    size="small"
                    icon={<EditOutlined />}
                    onClick={() => {
                      setEditing(r)
                      form.setFieldsValue(r)
                      setOpen(true)
                    }}
                  />
                  <Popconfirm title="确认删除该检索索引？" onConfirm={async () => { await configApi.deleteIndex(r.id); message.success('已删除'); load() }}>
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
        title={editing ? `编辑检索索引：${editing.code}` : '新建检索索引绑定'}
        open={open}
        onCancel={() => setOpen(false)}
        onOk={handleSave}
        width={680}
      >
        <Form form={form} layout="vertical">
          <Space style={{ display: 'flex' }}>
            <Form.Item name="code" label="索引编码" rules={[{ required: true }]} style={{ width: 280 }}>
              <Input disabled={Boolean(editing)} placeholder="如 selectdb-front-wide-qwen3" />
            </Form.Item>
            <Form.Item name="name" label="展示名称" rules={[{ required: true }]} style={{ width: 330 }}>
              <Input placeholder="如 前广主摄 · Qwen3-VL-8B (1024d)" />
            </Form.Item>
          </Space>
          <Space style={{ display: 'flex' }}>
            <Form.Item name="datasourceId" label="向量数据源" rules={[{ required: true }]} style={{ width: 280 }}>
              <Select
                options={datasources.map((d) => ({ value: d.id, label: `${d.name} (${d.engineType})` }))}
              />
            </Form.Item>
            <Form.Item name="collectionOrTable" label="表名 / 集合名" rules={[{ required: true }]} style={{ width: 330 }}>
              <Input placeholder="如 dwd_mining_clip_frame_di 或 ad_mining_poc" />
            </Form.Item>
          </Space>
          <Space style={{ display: 'flex' }}>
            <Form.Item name="imageEmbeddingModelId" label="图像侧 Embedding 模型" rules={[{ required: true }]} style={{ width: 300 }}>
              <Select
                options={models.map((m) => ({ value: m.id, label: `${m.name} (${m.dimension}d)` }))}
              />
            </Form.Item>
            <Form.Item name="textEmbeddingModelId" label="文本侧 Embedding 模型（留空复用图侧）" style={{ width: 310 }}>
              <Select
                allowClear
                options={models.map((m) => ({ value: m.id, label: `${m.name} (${m.dimension}d)` }))}
              />
            </Form.Item>
          </Space>
          <Space style={{ display: 'flex' }}>
            <Form.Item name="embeddingVerFilter" label="embedding_ver 过滤值（同表多模型隔离，可选）" style={{ width: 300 }}>
              <Input placeholder="如 qwen3-vl-emb-8b-1024d" />
            </Form.Item>
            <Form.Item name="storageId" label="对象存储（用于 BOS/OSS 帧图预览）" style={{ width: 310 }}>
              <Select
                allowClear
                options={storages.map((s) => ({ value: s.id, label: `${s.name} (${s.storageType})` }))}
              />
            </Form.Item>
          </Space>
          <Form.Item name="fieldMappingJson" label="字段映射 JSON（留 {} 自动按 SelectDB / Milvus 默认表结构映射）">
            <Input.TextArea rows={3} style={{ fontFamily: 'monospace', fontSize: 12 }} />
          </Form.Item>
          <Form.Item name="enabled" label="启用" valuePropName="checked"><Switch /></Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
