import { DeleteOutlined, EditOutlined, PlusOutlined, ReloadOutlined, ThunderboltOutlined } from '@ant-design/icons'
import {
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Table,
  Tabs,
  Tag,
  message,
} from 'antd'
import { useCallback, useEffect, useState } from 'react'
import { configApi } from '../../api/config'
import { getErrorMessage } from '../../api/http'
import { getModalContainer } from '../../runtime'
import type { EmbeddingModelView, RerankerModelView } from '../../types'

export function ModelsPage() {
  const [embeddingRows, setEmbeddingRows] = useState<EmbeddingModelView[]>([])
  const [rerankerRows, setRerankerRows] = useState<RerankerModelView[]>([])
  const [loading, setLoading] = useState(false)
  const [testingKey, setTestingKey] = useState<string | null>(null)

  const [embOpen, setEmbOpen] = useState(false)
  const [embEditing, setEmbEditing] = useState<EmbeddingModelView | null>(null)
  const [embForm] = Form.useForm()

  const [rrOpen, setRrOpen] = useState(false)
  const [rrEditing, setRrEditing] = useState<RerankerModelView | null>(null)
  const [rrForm] = Form.useForm()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [embs, rrs] = await Promise.all([
        configApi.listEmbeddingModels(),
        configApi.listRerankerModels(),
      ])
      setEmbeddingRows(embs)
      setRerankerRows(rrs)
    } catch (e) {
      message.error(getErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const saveEmbedding = async () => {
    try {
      const vals = await embForm.validateFields()
      if (embEditing) {
        await configApi.updateEmbeddingModel(embEditing.id, vals)
        message.success('Embedding 模型已更新')
      } else {
        await configApi.createEmbeddingModel(vals)
        message.success('Embedding 模型已创建')
      }
      setEmbOpen(false)
      load()
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return
      message.error(getErrorMessage(e))
    }
  }

  const saveReranker = async () => {
    try {
      const vals = await rrForm.validateFields()
      if (rrEditing) {
        await configApi.updateRerankerModel(rrEditing.id, vals)
        message.success('Reranker 模型已更新')
      } else {
        await configApi.createRerankerModel(vals)
        message.success('Reranker 模型已创建')
      }
      setRrOpen(false)
      load()
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return
      message.error(getErrorMessage(e))
    }
  }

  const testEmb = async (row: EmbeddingModelView) => {
    setTestingKey(`emb-${row.id}`)
    try {
      const res = await configApi.testEmbeddingModel(row.id)
      if (res.ok) message.success(`${res.message}（${res.latencyMs}ms）`)
      else message.error(res.message)
    } catch (e) {
      message.error(getErrorMessage(e))
    } finally {
      setTestingKey(null)
    }
  }

  const testRr = async (row: RerankerModelView) => {
    setTestingKey(`rr-${row.id}`)
    try {
      const res = await configApi.testRerankerModel(row.id)
      if (res.ok) message.success(`${res.message}（${res.latencyMs}ms）`)
      else message.error(res.message)
    } catch (e) {
      message.error(getErrorMessage(e))
    } finally {
      setTestingKey(null)
    }
  }

  return (
    <div>
      <div className="page-header-bar">
        <div>
          <h2 className="page-title">模型配置</h2>
          <p className="page-subtitle">配置不同 Embedding 模型（Qwen3-VL / OpenAI 兼容）与可选跨模态 Reranker 精排服务</p>
        </div>
        <Button icon={<ReloadOutlined />} onClick={load}>刷新</Button>
      </div>

      <Card>
        <Tabs
          items={[
            {
              key: 'embedding',
              label: `Embedding 模型（${embeddingRows.length}）`,
              children: (
                <>
                  <div style={{ marginBottom: 12, display: 'flex', justifyContent: 'flex-end' }}>
                    <Button
                      type="primary"
                      icon={<PlusOutlined />}
                      onClick={() => {
                        setEmbEditing(null)
                        embForm.resetFields()
                        embForm.setFieldsValue({
                          providerType: 'QWEN3_VL_HTTP',
                          modalities: 'MULTIMODAL',
                          dimension: 1024,
                          normalize: true,
                          timeoutMs: 60000,
                          defaultTextInstruction: 'Retrieve driving scene frames matching this description.',
                          defaultImageInstruction: 'Represent this front wide camera frame for retrieval.',
                          enabled: true,
                        })
                        setEmbOpen(true)
                      }}
                    >
                      新增 Embedding 模型
                    </Button>
                  </div>
                  <Table
                    rowKey="id"
                    loading={loading}
                    dataSource={embeddingRows}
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
                        title: '协议 / 模态',
                        render: (_, r) => (
                          <Space size={4}>
                            <Tag color="blue">{r.providerType}</Tag>
                            <Tag>{r.modalities}</Tag>
                          </Space>
                        ),
                      },
                      {
                        title: '维度 / 归一化',
                        render: (_, r) => `${r.dimension}d / ${r.normalize ? 'L2' : 'Raw'}`,
                      },
                      {
                        title: '推理端点',
                        dataIndex: 'endpointUrl',
                        ellipsis: true,
                      },
                      {
                        title: '操作',
                        width: 200,
                        render: (_, r) => (
                          <Space size="small">
                            <Button size="small" icon={<ThunderboltOutlined />} loading={testingKey === `emb-${r.id}`} onClick={() => testEmb(r)}>
                              试跑
                            </Button>
                            <Button
                              size="small"
                              icon={<EditOutlined />}
                              onClick={() => {
                                setEmbEditing(r)
                                embForm.setFieldsValue({ ...r, apiKey: '' })
                                setEmbOpen(true)
                              }}
                            />
                            <Popconfirm title="确认删除该模型？" onConfirm={async () => { await configApi.deleteEmbeddingModel(r.id); message.success('已删除'); load() }}>
                              <Button size="small" danger icon={<DeleteOutlined />} />
                            </Popconfirm>
                          </Space>
                        ),
                      },
                    ]}
                  />
                </>
              ),
            },
            {
              key: 'reranker',
              label: `Reranker 精排模型（${rerankerRows.length}）`,
              children: (
                <>
                  <div style={{ marginBottom: 12, display: 'flex', justifyContent: 'flex-end' }}>
                    <Button
                      type="primary"
                      icon={<PlusOutlined />}
                      onClick={() => {
                        setRrEditing(null)
                        rrForm.resetFields()
                        rrForm.setFieldsValue({
                          providerType: 'QWEN3_VL_RERANKER',
                          inputMode: 'IMAGE_TEXT',
                          timeoutMs: 60000,
                          enabled: true,
                        })
                        setRrOpen(true)
                      }}
                    >
                      新增 Reranker 模型
                    </Button>
                  </div>
                  <Table
                    rowKey="id"
                    loading={loading}
                    dataSource={rerankerRows}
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
                      { title: '协议', dataIndex: 'providerType', render: (v: string) => <Tag color="geekblue">{v}</Tag> },
                      { title: '输入模态', dataIndex: 'inputMode', render: (v: string) => <Tag>{v}</Tag> },
                      { title: '端点', dataIndex: 'endpointUrl', ellipsis: true },
                      {
                        title: '操作',
                        width: 200,
                        render: (_, r) => (
                          <Space size="small">
                            <Button size="small" icon={<ThunderboltOutlined />} loading={testingKey === `rr-${r.id}`} onClick={() => testRr(r)}>
                              试跑
                            </Button>
                            <Button
                              size="small"
                              icon={<EditOutlined />}
                              onClick={() => {
                                setRrEditing(r)
                                rrForm.setFieldsValue({ ...r, apiKey: '' })
                                setRrOpen(true)
                              }}
                            />
                            <Popconfirm title="确认删除该精排模型？" onConfirm={async () => { await configApi.deleteRerankerModel(r.id); message.success('已删除'); load() }}>
                              <Button size="small" danger icon={<DeleteOutlined />} />
                            </Popconfirm>
                          </Space>
                        ),
                      },
                    ]}
                  />
                </>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        getContainer={getModalContainer}
        title={embEditing ? `编辑 Embedding 模型：${embEditing.code}` : '新增 Embedding 模型'}
        open={embOpen}
        onCancel={() => setEmbOpen(false)}
        onOk={saveEmbedding}
        width={660}
      >
        <Form form={embForm} layout="vertical">
          <Space style={{ display: 'flex' }}>
            <Form.Item name="code" label="唯一编码" rules={[{ required: true }]} style={{ width: 280 }}>
              <Input disabled={Boolean(embEditing)} placeholder="如 qwen3-vl-emb-8b-1024d" />
            </Form.Item>
            <Form.Item name="name" label="模型展示名" rules={[{ required: true }]} style={{ width: 310 }}>
              <Input placeholder="如 Qwen3-VL-Embedding-8B (1024维)" />
            </Form.Item>
          </Space>
          <Space style={{ display: 'flex' }}>
            <Form.Item name="providerType" label="协议类型" rules={[{ required: true }]} style={{ width: 260 }}>
              <Select
                options={[
                  { value: 'QWEN3_VL_HTTP', label: 'Qwen3-VL-Embedding HTTP (/embed/base64)' },
                  { value: 'OPENAI_COMPAT', label: 'OpenAI 兼容 (/v1/embeddings)' },
                ]}
              />
            </Form.Item>
            <Form.Item name="modalities" label="支持模态" style={{ width: 170 }}>
              <Select options={[{ value: 'MULTIMODAL' }, { value: 'IMAGE' }, { value: 'TEXT' }]} />
            </Form.Item>
            <Form.Item name="dimension" label="向量维度（MRL）" rules={[{ required: true }]} style={{ width: 150 }}>
              <InputNumber min={16} max={8192} style={{ width: '100%' }} />
            </Form.Item>
          </Space>
          <Form.Item name="endpointUrl" label="推理服务地址" rules={[{ required: true }]}>
            <Input placeholder="http://nlb-...:8000/qwen3-vl-embedding-8b" />
          </Form.Item>
          <Space style={{ display: 'flex' }}>
            <Form.Item name="modelName" label="上游模型名（可选）" style={{ width: 280 }}>
              <Input placeholder="qwen3-vl-embedding-8b" />
            </Form.Item>
            <Form.Item name="apiKey" label={embEditing?.hasApiKey ? 'API Key（留空不变）' : 'API Key（可选）'} style={{ width: 310 }}>
              <Input.Password placeholder="内网无鉴权可留空" />
            </Form.Item>
          </Space>
          <Form.Item name="defaultTextInstruction" label="默认文搜图 Instruction">
            <Input />
          </Form.Item>
          <Form.Item name="defaultImageInstruction" label="默认图搜图 Instruction">
            <Input />
          </Form.Item>
          <Space size="large">
            <Form.Item name="normalize" label="L2 归一化" valuePropName="checked"><Switch /></Form.Item>
            <Form.Item name="timeoutMs" label="超时 (ms)"><InputNumber min={5000} max={300000} step={5000} /></Form.Item>
            <Form.Item name="enabled" label="启用" valuePropName="checked"><Switch /></Form.Item>
          </Space>
        </Form>
      </Modal>

      <Modal
        getContainer={getModalContainer}
        title={rrEditing ? `编辑 Reranker 模型：${rrEditing.code}` : '新增 Reranker 精排模型'}
        open={rrOpen}
        onCancel={() => setRrOpen(false)}
        onOk={saveReranker}
        width={620}
      >
        <Form form={rrForm} layout="vertical">
          <Space style={{ display: 'flex' }}>
            <Form.Item name="code" label="唯一编码" rules={[{ required: true }]} style={{ width: 260 }}>
              <Input disabled={Boolean(rrEditing)} placeholder="如 qwen3-vl-reranker-2b" />
            </Form.Item>
            <Form.Item name="name" label="展示名称" rules={[{ required: true }]} style={{ width: 290 }}>
              <Input placeholder="如 Qwen3-VL-Reranker-2B" />
            </Form.Item>
          </Space>
          <Space style={{ display: 'flex' }}>
            <Form.Item name="providerType" label="协议类型" rules={[{ required: true }]} style={{ width: 280 }}>
              <Select
                options={[
                  { value: 'QWEN3_VL_RERANKER', label: 'Qwen3-VL-Reranker HTTP' },
                  { value: 'COHERE_COMPAT', label: 'Cohere / Jina 兼容 (/rerank)' },
                  { value: 'CUSTOM_HTTP', label: '自定义 JSON HTTP' },
                ]}
              />
            </Form.Item>
            <Form.Item name="inputMode" label="精排输入模态" style={{ width: 270 }}>
              <Select
                options={[
                  { value: 'IMAGE_TEXT', label: 'IMAGE_TEXT（传缩略图 + 描述）' },
                  { value: 'TEXT_ONLY', label: 'TEXT_ONLY（仅传描述文本）' },
                ]}
              />
            </Form.Item>
          </Space>
          <Form.Item name="endpointUrl" label="服务地址" rules={[{ required: true }]}>
            <Input placeholder="http://.../rerank" />
          </Form.Item>
          <Space style={{ display: 'flex' }}>
            <Form.Item name="modelName" label="模型标识（可选）" style={{ width: 260 }}><Input /></Form.Item>
            <Form.Item name="apiKey" label={rrEditing?.hasApiKey ? 'API Key（留空不变）' : 'API Key（可选）'} style={{ width: 290 }}>
              <Input.Password />
            </Form.Item>
          </Space>
          <Space size="large">
            <Form.Item name="timeoutMs" label="超时 (ms)"><InputNumber min={5000} max={300000} step={5000} /></Form.Item>
            <Form.Item name="enabled" label="启用" valuePropName="checked"><Switch /></Form.Item>
          </Space>
        </Form>
      </Modal>
    </div>
  )
}
