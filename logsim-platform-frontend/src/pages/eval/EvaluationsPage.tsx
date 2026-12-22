import { MinusCircleOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import {
  Button,
  Card,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Tooltip,
  message,
} from 'antd';
import { useCallback, useEffect, useState } from 'react';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import SceneEvalCatalogPanel from '../../components/eval/SceneEvalCatalogPanel';
import TableEllipsisCell, { formatDatetime, formatRelativeTime } from '../../components/TableEllipsisCell';
import {
  DEFAULT_DOCKER_RUN_TEMPLATE,
  createEvaluation,
  deleteEvaluation,
  fetchEvaluation,
  fetchEvaluations,
  updateEvaluation,
} from '../../api/evaluation';
import {
  fetchEvalServers,
  fetchEvaluationPullJobs,
  triggerEvaluationPull,
  type EvalImagePullJob,
  type EvalServer,
} from '../../api/evalServer';
import { PLATFORM_ALGO_TYPES, TASK_TYPE_META } from '../../constants/simulation';
import { usePageQuery } from '../../hooks/usePageQuery';
import type { EvaluationConfig, EvaluationItemInput } from '../../types';

function splitTags(raw?: string): string[] {
  if (!raw?.trim()) return [];
  return raw
    .split(/[,;\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** Mirror backend selectServers: label match, else all servers. */
function resolvePullTargets(servers: EvalServer[], label?: string): EvalServer[] {
  const wanted = new Set(splitTags(label));
  if (wanted.size === 0) return servers;
  const matched = servers.filter((s) => splitTags(s.labels).some((t) => wanted.has(t)));
  return matched.length > 0 ? matched : servers;
}

/** 平台配置工作区暂不含 ONNX（ONNX 走独立回灌入口） */
const WORKSPACE_OPTIONS = PLATFORM_ALGO_TYPES.map((key) => ({
  value: TASK_TYPE_META[key].workspace,
  label: TASK_TYPE_META[key].workspace,
}));

interface EvalFormValues {
  name: string;
  imageUrl: string;
  dockerRunTemplate: string;
  label?: string;
  creator?: string;
  workspace: string;
  items: EvaluationItemInput[];
}

function pullStatusColor(status?: string) {
  const s = (status || '').toUpperCase();
  if (s === 'SUCCEEDED') return 'success';
  if (s === 'RUNNING' || s === 'PENDING') return 'processing';
  if (s === 'FAILED') return 'error';
  return 'default';
}

export default function EvaluationsPage() {
  const [form] = Form.useForm<EvalFormValues>();
  const [filterForm] = Form.useForm<{ workspace?: string; name?: string }>();
  const [filters, setFilters] = useState<{ workspace?: string; name?: string }>({});
  const [configTab, setConfigTab] = useState<'evaluations' | 'scene-catalog'>('evaluations');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pullJobs, setPullJobs] = useState<EvalImagePullJob[]>([]);
  const [pullLoading, setPullLoading] = useState(false);
  const [savedImageUrl, setSavedImageUrl] = useState('');

  const loader = useCallback(
    (page: number, pageSize: number) =>
      fetchEvaluations({ page, pageSize, workspace: filters.workspace }),
    [filters.workspace],
  );
  const { records, total, page, pageSize, loading, setPage, setPageSize, reload } =
    usePageQuery<EvaluationConfig>(loader, [filters.workspace]);

  const filteredRecords = records.filter(
    (item) => !filters.name || item.name.includes(filters.name),
  );

  const loadPullJobs = useCallback(async (evaluationId: string) => {
    setPullLoading(true);
    try {
      const jobs = await fetchEvaluationPullJobs(evaluationId, 30);
      setPullJobs(jobs);
    } catch {
      setPullJobs([]);
    } finally {
      setPullLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!modalOpen || !editingId) {
      setPullJobs([]);
      return;
    }
    void loadPullJobs(editingId);
    const timer = window.setInterval(() => void loadPullJobs(editingId), 5000);
    return () => window.clearInterval(timer);
  }, [modalOpen, editingId, loadPullJobs]);

  const openCreate = () => {
    setEditingId(null);
    setSavedImageUrl('');
    form.resetFields();
    form.setFieldsValue({
      workspace: WORKSPACE_OPTIONS[0]?.value ?? '规控任务',
      dockerRunTemplate: DEFAULT_DOCKER_RUN_TEMPLATE,
      items: [{ evalCmd: '', evalDesc: '' }],
    });
    setModalOpen(true);
  };

  const openEdit = async (id: string) => {
    try {
      const detail = await fetchEvaluation(id);
      setEditingId(id);
      setSavedImageUrl(detail.imageUrl.trim());
      form.setFieldsValue({
        name: detail.name,
        imageUrl: detail.imageUrl,
        dockerRunTemplate: detail.dockerRunTemplate || DEFAULT_DOCKER_RUN_TEMPLATE,
        label: detail.label,
        creator: detail.creator,
        workspace: detail.workspace,
        items: detail.items.length > 0 ? detail.items : [{ evalCmd: '', evalDesc: '' }],
      });
      setModalOpen(true);
    } catch (e) {
      message.error(e instanceof Error ? e.message : '加载失败');
    }
  };

  const handleSave = async () => {
    const values = await form.validateFields();
    const items = (values.items ?? []).filter((item) => item.evalCmd?.trim());
    if (items.length === 0) {
      message.warning('请至少添加一条评测项命令');
      return;
    }
    const template = values.dockerRunTemplate?.trim() || '';
    if (!template.includes('{{image}}') || !template.includes('{{config}}')) {
      message.warning('docker run 模板必须包含 {{image}} 与 {{config}}');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...values,
        imageUrl: values.imageUrl.trim(),
        dockerRunTemplate: template,
        items,
      };
      const imageChanged = !editingId || savedImageUrl !== payload.imageUrl;
      if (editingId) {
        await updateEvaluation(editingId, payload);
        setSavedImageUrl(payload.imageUrl);
        message.success(imageChanged ? '评测配置已保存，镜像已变更，正在预热' : '评测配置已保存');
        await loadPullJobs(editingId);
      } else {
        const created = await createEvaluation(payload);
        setEditingId(created.id);
        setSavedImageUrl(payload.imageUrl);
        message.success('评测配置已保存，已触发镜像预热');
        await loadPullJobs(created.id);
      }
      reload();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleRetriggerPull = async () => {
    if (!editingId) return;
    try {
      await triggerEvaluationPull(editingId);
      message.success('已重新下发镜像拉取');
      await loadPullJobs(editingId);
    } catch (e) {
      message.error(e instanceof Error ? e.message : '拉取失败');
    }
  };

  const handleDistributeImage = async (record: EvaluationConfig) => {
    if (!record.imageUrl?.trim()) {
      message.warning('该配置未填写 Docker 镜像，无法下发');
      return;
    }
    let servers: EvalServer[] = [];
    try {
      servers = await fetchEvalServers();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '获取评测服务器列表失败');
      return;
    }
    if (servers.length === 0) {
      message.warning('暂无评测服务器，请先在「评测服务器」中注册');
      return;
    }
    const targets = resolvePullTargets(servers, record.label);
    const usedFallback =
      Boolean(record.label?.trim()) &&
      targets.length === servers.length &&
      !servers.some((s) => splitTags(s.labels).some((t) => splitTags(record.label).includes(t)));

    Modal.confirm({
      title: '镜像下发',
      width: 560,
      okText: '开始下发',
      content: (
        <div style={{ marginTop: 8 }}>
          <div style={{ marginBottom: 8 }}>
            将镜像下发到以下 <b>{targets.length}</b> 台评测服务器：
          </div>
          <div
            style={{
              maxHeight: 220,
              overflow: 'auto',
              padding: '8px 12px',
              background: 'var(--ant-color-fill-quaternary, #f5f5f5)',
              borderRadius: 6,
              marginBottom: 8,
            }}
          >
            {targets.map((s) => (
              <div key={s.serverId} style={{ lineHeight: 1.8 }}>
                <b>{s.serverId}</b>
                <span style={{ color: '#86909c', marginLeft: 8 }}>
                  {s.host}:{s.agentPort}
                  {s.status ? ` · ${s.status}` : ''}
                  {s.labels ? ` · ${s.labels}` : ''}
                </span>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 12, color: '#86909c', wordBreak: 'break-all' }}>
            镜像：{record.imageUrl}
            {usedFallback
              ? '（标签未匹配到服务器，将下发到全部评测服务器）'
              : record.label
                ? `（按标签「${record.label}」匹配）`
                : '（未设置标签，下发到全部评测服务器）'}
          </div>
        </div>
      ),
      onOk: async () => {
        try {
          const jobs = await triggerEvaluationPull(record.id);
          if (jobs.length === 0) {
            message.warning('未创建拉取任务（无可用评测服务器）');
            return;
          }
          message.success(`已向 ${jobs.length} 台服务器下发镜像拉取`);
          openPullProgress(record.id, record.name);
        } catch (e) {
          message.error(e instanceof Error ? e.message : '镜像下发失败');
          throw e;
        }
      },
    });
  };

  const openPullProgress = (evaluationId: string, name: string) => {
    let closed = false;
    const modal = Modal.info({
      title: `镜像下发进度 · ${name}`,
      width: 640,
      okText: '关闭',
      content: (
        <Table<EvalImagePullJob>
          rowKey="id"
          size="small"
          loading
          dataSource={[]}
          pagination={false}
          locale={{ emptyText: '加载中…' }}
          columns={[
            { title: '服务器', dataIndex: 'serverId', width: 120 },
            {
              title: '状态',
              dataIndex: 'status',
              width: 100,
              render: (v: string) => <Tag color={pullStatusColor(v)}>{v}</Tag>,
            },
            {
              title: '信息',
              dataIndex: 'message',
              ellipsis: true,
              render: (v?: string) => <TableEllipsisCell text={v || '-'} />,
            },
          ]}
        />
      ),
      onOk: () => {
        closed = true;
      },
    });

    const refresh = async () => {
      if (closed) return;
      try {
        const jobs = await fetchEvaluationPullJobs(evaluationId, 50);
        modal.update({
          content: (
            <Table<EvalImagePullJob>
              rowKey="id"
              size="small"
              dataSource={jobs}
              pagination={false}
              locale={{ emptyText: '暂无拉取任务' }}
              columns={[
                { title: '服务器', dataIndex: 'serverId', width: 120 },
                {
                  title: '状态',
                  dataIndex: 'status',
                  width: 100,
                  render: (v: string) => <Tag color={pullStatusColor(v)}>{v}</Tag>,
                },
                {
                  title: '信息',
                  dataIndex: 'message',
                  ellipsis: true,
                  render: (v?: string) => <TableEllipsisCell text={v || '-'} />,
                },
              ]}
            />
          ),
        });
        const pending = jobs.some((j) => {
          const s = (j.status || '').toUpperCase();
          return s === 'PENDING' || s === 'RUNNING';
        });
        if (pending) {
          window.setTimeout(() => void refresh(), 3000);
        }
      } catch {
        // keep modal open; user can close
      }
    };
    void refresh();
  };

  const handleDelete = (record: EvaluationConfig) => {
    Modal.confirm({
      title: '删除评测配置',
      content: `确认删除「${record.name}」？关联评测项将一并删除。`,
      okType: 'danger',
      onOk: async () => {
        await deleteEvaluation(record.id);
        message.success('已删除');
        reload();
      },
    });
  };

  return (
    <div className="page-stack">
      <PageBreadcrumb items={[{ title: '平台配置' }, { title: '评测项管理' }]} />

      <div className="page-header">
        <div className="page-title" style={{ marginBottom: 0 }}>评测项管理</div>
        {configTab === 'evaluations' ? (
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            创建评测配置
          </Button>
        ) : null}
      </div>

      <Tabs
        className="workspace-tabs"
        activeKey={configTab}
        onChange={(key) => setConfigTab(key as 'evaluations' | 'scene-catalog')}
        items={[
          { key: 'evaluations', label: '评测项管理' },
          { key: 'scene-catalog', label: '场景库评价项配置' },
        ]}
      />

      {configTab === 'scene-catalog' ? <SceneEvalCatalogPanel /> : null}

      {configTab === 'evaluations' ? (
      <>
      <Card className="filter-card">
        <Form
          form={filterForm}
          layout="inline"
          onFinish={(values) => {
            setFilters(values);
            setPage(1);
          }}
        >
          <Form.Item label="工作区" name="workspace">
            <Select allowClear placeholder="全部工作区" style={{ width: 160 }} options={WORKSPACE_OPTIONS} />
          </Form.Item>
          <Form.Item label="配置名称" name="name">
            <Input placeholder="搜索名称" style={{ width: 180 }} />
          </Form.Item>
          <Form.Item>
            <Button type="primary" htmlType="submit">筛选</Button>
          </Form.Item>
        </Form>
      </Card>

      <Card className="table-card" title={<span>共 {total} 个评测配置</span>}>
        <Table<EvaluationConfig>
          className="scrollable-data-table"
          rowKey="id"
          size="middle"
          loading={loading}
          dataSource={filteredRecords}
          scroll={{ x: 1200 }}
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
            { title: 'ID', dataIndex: 'id', width: 72, fixed: 'left' },
            {
              title: '配置名称',
              dataIndex: 'name',
              width: 168,
              ellipsis: true,
              render: (value: string) => <TableEllipsisCell text={value} />,
            },
            {
              title: '工作区',
              dataIndex: 'workspace',
              width: 112,
              render: (workspace: string) => <Tag bordered={false}>{workspace}</Tag>,
            },
            {
              title: 'Docker 镜像',
              dataIndex: 'imageUrl',
              width: 200,
              ellipsis: true,
              render: (value: string) => <TableEllipsisCell text={value} />,
            },
            {
              title: '标签',
              dataIndex: 'label',
              width: 120,
              ellipsis: true,
              render: (value: string) => <TableEllipsisCell text={value} />,
            },
            { title: '评测项数', dataIndex: 'itemCount', width: 88, align: 'center' },
            {
              title: '创建人',
              dataIndex: 'creator',
              width: 96,
              ellipsis: true,
              render: (value: string) => <TableEllipsisCell text={value} />,
            },
            {
              title: '创建时间',
              dataIndex: 'createdAt',
              width: 148,
              render: (value: string) => (
                <Tooltip title={value} placement="topLeft">
                  <span className="table-ellipsis-cell">{formatDatetime(value)}</span>
                </Tooltip>
              ),
            },
            {
              title: '操作',
              key: 'actions',
              width: 220,
              fixed: 'right',
              render: (_, record) => (
                <Space size={0} wrap={false} className="table-actions">
                  <span className="op-link" onClick={() => openEdit(record.id)}>编辑</span>
                  <Tooltip title={!record.imageUrl ? '未配置 Docker 镜像' : '下发到评测服务器并 docker pull'}>
                    <span
                      className="op-link"
                      style={!record.imageUrl ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
                      onClick={() => {
                        if (!record.imageUrl) return;
                        void handleDistributeImage(record);
                      }}
                    >
                      镜像下发
                    </span>
                  </Tooltip>
                  <span className="op-link danger" onClick={() => handleDelete(record)}>删除</span>
                </Space>
              ),
            },
          ]}
        />
      </Card>
      </>
      ) : null}

      <Modal
        title={editingId ? '编辑评测配置' : '创建评测配置'}
        open={modalOpen}
        onOk={() => void handleSave()}
        confirmLoading={saving}
        onCancel={() => setModalOpen(false)}
        width={820}
        okText="保存"
        cancelText="取消"
        destroyOnClose
      >
        <Form form={form} layout="vertical" style={{ marginTop: 8 }}>
          <Form.Item name="name" label="配置名称" rules={[{ required: true, message: '请输入配置名称' }]}>
            <Input placeholder="如 城区规控标准评价" maxLength={64} />
          </Form.Item>
          <Space style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, width: '100%' }}>
            <Form.Item name="workspace" label="工作区" rules={[{ required: true }]}>
              <Select options={WORKSPACE_OPTIONS} />
            </Form.Item>
            <Form.Item
              name="label"
              label="标签"
              extra="用于匹配评测服务器标签并下发镜像拉取；留空则拉取到全部服务器"
            >
              <Input placeholder="如 adc / 规控评价" />
            </Form.Item>
          </Space>
          <Form.Item
            name="imageUrl"
            label="Docker 镜像"
            rules={[{ required: true, message: '请填写 Harbor 镜像地址' }]}
          >
            <Input placeholder="harbor.example.com/bag_checker/xxx:tag" />
          </Form.Item>
          <Form.Item
            name="dockerRunTemplate"
            label="docker run 模板"
            rules={[{ required: true, message: '请填写 docker run 模板' }]}
            extra="占位符：{{image}} {{config}} {{bag_dir}} {{result_dir}} {{msg_type}} {{msg_path}}"
          >
            <Input.TextArea rows={8} style={{ fontFamily: 'monospace', fontSize: 12 }} />
          </Form.Item>
          <Form.Item name="creator" label="创建人">
            <Input placeholder="可选" />
          </Form.Item>

          <div className="eval-form-items-header">
            <span>评测项列表</span>
            <span className="eval-form-items-tip">每条包含评价命令与说明，创建任务时可勾选</span>
          </div>

          <Form.List name="items">
            {(fields, { add, remove }) => (
              <>
                <div className="eval-form-items-columns">
                  <span>评价命令</span>
                  <span>指标说明</span>
                  <span />
                </div>
                {fields.map((field) => (
                  <Space key={field.key} align="baseline" className="eval-form-item-row">
                    <Form.Item
                      {...field}
                      name={[field.name, 'evalCmd']}
                      rules={[{ required: true, message: '请输入命令' }]}
                      style={{ flex: 1, marginBottom: 8 }}
                    >
                      <Input placeholder="如 -dt 10 20" />
                    </Form.Item>
                    <Form.Item {...field} name={[field.name, 'evalDesc']} style={{ flex: 1, marginBottom: 8 }}>
                      <Input placeholder="如 bag 时间检测" />
                    </Form.Item>
                    <MinusCircleOutlined
                      className="eval-form-remove"
                      onClick={() => remove(field.name)}
                    />
                  </Space>
                ))}
                <Button type="dashed" onClick={() => add({ evalCmd: '', evalDesc: '' })} block icon={<PlusOutlined />}>
                  添加评测项
                </Button>
              </>
            )}
          </Form.List>

          {editingId && (
            <Card
              size="small"
              style={{ marginTop: 16 }}
              title="镜像预热进度（当前镜像，每台服务器一条）"
              extra={
                <Space>
                  <Button size="small" icon={<ReloadOutlined />} onClick={() => void loadPullJobs(editingId)}>
                    刷新
                  </Button>
                  <Button size="small" type="link" onClick={() => void handleRetriggerPull()}>
                    重新拉取
                  </Button>
                </Space>
              }
            >
              <Table<EvalImagePullJob>
                rowKey="id"
                size="small"
                loading={pullLoading}
                dataSource={pullJobs}
                pagination={false}
                locale={{ emptyText: '暂无拉取任务（仅创建或变更镜像时自动预热）' }}
                columns={[
                  { title: '服务器', dataIndex: 'serverId', width: 120 },
                  {
                    title: '状态',
                    dataIndex: 'status',
                    width: 100,
                    render: (v: string) => <Tag color={pullStatusColor(v)}>{v}</Tag>,
                  },
                  {
                    title: '信息',
                    dataIndex: 'message',
                    ellipsis: true,
                    render: (v?: string) => <TableEllipsisCell text={v || '-'} />,
                  },
                  {
                    title: '时间',
                    dataIndex: 'createdAt',
                    width: 120,
                    render: (v?: string) => (v ? formatRelativeTime(v) : '-'),
                  },
                ]}
              />
            </Card>
          )}
        </Form>
      </Modal>
    </div>
  );
}
