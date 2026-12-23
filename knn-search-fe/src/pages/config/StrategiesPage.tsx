import { DeleteOutlined, EditOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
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
  Tag,
  message,
} from 'antd'
import { useCallback, useEffect, useState } from 'react'
import { configApi } from '../../api/config'
import { getErrorMessage } from '../../api/http'
import { getModalContainer } from '../../runtime'
import type { RerankerModelView, SearchStrategyConfig } from '../../types'

export function StrategiesPage() {
  const [rows, setRows] = useState<SearchStrategyConfig[]>([])
  const [rerankers, setRerankers] = useState<RerankerModelView[]>([])
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<SearchStrategyConfig | null>(null)
  const [form] = Form.useForm()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [s, r] = await Promise.all([configApi.listStrategies(), configApi.listRerankerModels()])
      setRows(s)
      setRerankers(r)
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
        await configApi.updateStrategy(editing.id, vals)
        message.success('检索策略已更新')
      } else {
        await configApi.createStrategy(vals)
        message.success('检索策略已创建')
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
          <h2 className="page-title">检索与融合策略</h2>
          <p className="page-subtitle">配置图向量 / 文本向量 / 中文分词多路开关、权重、RRF/归一化融合与 Reranker 精排模板</p>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={load}>刷新</Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setEditing(null)
              form.resetFields()
              form.setFieldsValue({
                enableImageVec: true,
                enableTextVec: true,
                enableFulltext: true,
                fulltextFields: 'caption_zh',
                fulltextMatchMode: 'MATCH_ANY',
                recallTopK: 100,
                fusionMethod: 'WEIGHTED_RRF',
                rrfK: 60,
                weightImageVec: 0.5,
                weightTextVec: 0.3,
                weightFulltext: 0.2,
                rerankEnabled: false,
                rerankTopK: 30,
                rerankFailOpen: true,
                isDefault: false,
              })
              setOpen(true)
            }}
          >
            新增策略模板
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
                  <Space size={6}>
                    <span style={{ fontWeight: 500 }}>{r.name}</span>
                    {r.isDefault && <Tag color="blue">默认</Tag>}
                  </Space>
                  <div style={{ fontSize: 12, color: '#86909c' }}>{r.code}</div>
                </div>
              ),
            },
            {
              title: '启用通道与权重',
              render: (_, r) => (
                <Space size={4} wrap>
                  {r.enableImageVec && <Tag color="cyan">图向量 {r.weightImageVec}</Tag>}
                  {r.enableTextVec && <Tag color="geekblue">文向量 {r.weightTextVec}</Tag>}
                  {r.enableFulltext && <Tag color="orange">分词({r.fulltextMatchMode}) {r.weightFulltext}</Tag>}
                </Space>
              ),
            },
            {
              title: '融合算法',
              render: (_, r) => (
                <span>
                  <Tag>{r.fusionMethod}</Tag>
                  {r.fusionMethod === 'WEIGHTED_RRF' && <span style={{ fontSize: 12, color: '#86909c' }}>k={r.rrfK}</span>}
                </span>
              ),
            },
            {
              title: '模型精排',
              render: (_, r) => (r.rerankEnabled ? <Tag color="green">开启 Top-{r.rerankTopK}</Tag> : <Tag>关闭</Tag>),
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
                  <Popconfirm title="确认删除该策略？" onConfirm={async () => { await configApi.deleteStrategy(r.id); message.success('已删除'); load() }}>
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
        title={editing ? `编辑策略：${editing.code}` : '新增检索与融合策略'}
        open={open}
        onCancel={() => setOpen(false)}
        onOk={handleSave}
        width={680}
      >
        <Form form={form} layout="vertical">
          <Space style={{ display: 'flex' }}>
            <Form.Item name="code" label="策略编码" rules={[{ required: true }]} style={{ width: 260 }}>
              <Input disabled={Boolean(editing)} placeholder="如 hybrid-rrf-v2" />
            </Form.Item>
            <Form.Item name="name" label="策略名称" rules={[{ required: true }]} style={{ width: 350 }}>
              <Input placeholder="如 三路加权 RRF + 精排" />
            </Form.Item>
          </Space>
          <Space size="large">
            <Form.Item name="enableImageVec" label="启用图向量" valuePropName="checked"><Switch /></Form.Item>
            <Form.Item name="enableTextVec" label="启用文向量" valuePropName="checked"><Switch /></Form.Item>
            <Form.Item name="enableFulltext" label="启用中文分词" valuePropName="checked"><Switch /></Form.Item>
            <Form.Item name="isDefault" label="设为默认" valuePropName="checked"><Switch /></Form.Item>
          </Space>
          <Space style={{ display: 'flex' }}>
            <Form.Item name="weightImageVec" label="图向量权重" style={{ width: 140 }}><InputNumber min={0} max={10} step={0.1} style={{ width: '100%' }} /></Form.Item>
            <Form.Item name="weightTextVec" label="文向量权重" style={{ width: 140 }}><InputNumber min={0} max={10} step={0.1} style={{ width: '100%' }} /></Form.Item>
            <Form.Item name="weightFulltext" label="分词权重" style={{ width: 140 }}><InputNumber min={0} max={10} step={0.1} style={{ width: '100%' }} /></Form.Item>
            <Form.Item name="recallTopK" label="单路召回 TopK" style={{ width: 160 }}><InputNumber min={1} max={2000} style={{ width: '100%' }} /></Form.Item>
          </Space>
          <Space style={{ display: 'flex' }}>
            <Form.Item name="fusionMethod" label="融合算法" style={{ width: 240 }}>
              <Select
                options={[
                  { value: 'WEIGHTED_RRF', label: 'WEIGHTED_RRF（加权倒数排名融合）' },
                  { value: 'MINMAX_WEIGHTED', label: 'MINMAX_WEIGHTED（归一化线性加权）' },
                ]}
              />
            </Form.Item>
            <Form.Item name="rrfK" label="RRF 常数 k" style={{ width: 110 }}><InputNumber min={1} max={1000} style={{ width: '100%' }} /></Form.Item>
            <Form.Item name="fulltextMatchMode" label="分词匹配模式" style={{ width: 140 }}>
              <Select options={[{ value: 'MATCH_ANY' }, { value: 'MATCH_ALL' }, { value: 'MATCH_PHRASE' }]} />
            </Form.Item>
            <Form.Item name="fulltextFields" label="分词列" style={{ width: 130 }}><Input placeholder="caption_zh" /></Form.Item>
          </Space>
          <Space style={{ display: 'flex' }} align="start">
            <Form.Item name="rerankEnabled" label="启用模型精排" valuePropName="checked"><Switch /></Form.Item>
            <Form.Item name="rerankerModelId" label="绑定 Reranker 模型" style={{ width: 240 }}>
              <Select allowClear options={rerankers.map((r) => ({ value: r.id, label: r.name }))} />
            </Form.Item>
            <Form.Item name="rerankTopK" label="精排候选数" style={{ width: 110 }}><InputNumber min={5} max={500} style={{ width: '100%' }} /></Form.Item>
            <Form.Item name="rerankFailOpen" label="失败降级" valuePropName="checked"><Switch /></Form.Item>
          </Space>
          <Form.Item name="description" label="策略说明"><Input.TextArea rows={2} /></Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
