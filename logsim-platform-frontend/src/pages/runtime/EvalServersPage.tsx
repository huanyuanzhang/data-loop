import { CloudUploadOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Card,
  Col,
  Form,
  Input,
  InputNumber,
  Modal,
  Row,
  Space,
  Statistic,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import TableEllipsisCell, { formatRelativeTime } from '../../components/TableEllipsisCell';
import {
  bootstrapEvalServer,
  deleteEvalServer,
  fetchEvalInstallScript,
  fetchEvalServers,
  fetchRecentPullJobs,
  probeEvalServerHealth,
  provisionEvalServer,
  registerEvalServer,
  type EvalImagePullJob,
  type EvalServer,
  type EvalServerProvisionResult,
} from '../../api/evalServer';

const { Text, Paragraph } = Typography;

function statusColor(status?: string) {
  const s = (status || '').toUpperCase();
  if (s === 'IDLE') return 'success';
  if (s === 'PULLING' || s === 'BUSY') return 'processing';
  if (s === 'OFFLINE' || s === 'ERROR') return 'error';
  return 'default';
}

function agentDeployMeta(status?: string): { color: string; label: string } {
  switch ((status || '').toUpperCase()) {
    case 'ONLINE':
      return { color: 'success', label: '已部署·在线' };
    case 'OFFLINE':
      return { color: 'warning', label: '已部署·离线' };
    case 'ERROR':
      return { color: 'error', label: '异常' };
    case 'NOT_DEPLOYED':
      return { color: 'default', label: '未部署' };
    default:
      return { color: 'default', label: status || '未知' };
  }
}

function showProvisionResult(result: EvalServerProvisionResult, title: string) {
  Modal.info({
    title,
    width: 720,
    content: (
      <div style={{ marginTop: 8 }}>
        <Alert
          type={result.ok ? 'success' : 'error'}
          showIcon
          message={result.message || (result.ok ? '成功' : '失败')}
          style={{ marginBottom: 12 }}
        />
        <Table
          size="small"
          rowKey="name"
          pagination={false}
          dataSource={result.steps || []}
          columns={[
            { title: '步骤', dataIndex: 'name', width: 140 },
            {
              title: '结果',
              dataIndex: 'ok',
              width: 80,
              render: (ok: boolean) => (
                <Tag color={ok ? 'success' : 'error'}>{ok ? 'OK' : 'FAIL'}</Tag>
              ),
            },
            {
              title: '详情',
              dataIndex: 'detail',
              ellipsis: true,
              render: (v?: string) => <TableEllipsisCell text={v || '-'} />,
            },
            {
              title: '耗时',
              dataIndex: 'durationMs',
              width: 80,
              render: (v?: number) => (v != null ? `${v}ms` : '-'),
            },
          ]}
        />
        {result.installScript ? (
          <div style={{ marginTop: 12 }}>
            <Text type="secondary">若自动部署失败，可在目标机手动执行：</Text>
            <Paragraph copyable style={{ marginTop: 8 }}>
              <pre
                style={{
                  maxHeight: 180,
                  overflow: 'auto',
                  background: '#f5f5f5',
                  padding: 12,
                  borderRadius: 6,
                  fontSize: 12,
                }}
              >
                {result.installScript}
              </pre>
            </Paragraph>
          </div>
        ) : null}
      </div>
    ),
  });
}

export default function EvalServersPage() {
  const [form] = Form.useForm();
  const [editForm] = Form.useForm();
  const [bootstrapForm] = Form.useForm();
  const [servers, setServers] = useState<EvalServer[]>([]);
  const [jobs, setJobs] = useState<EvalImagePullJob[]>([]);
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<EvalServer | null>(null);
  const [bootstrapOpen, setBootstrapOpen] = useState(false);
  const [bootstrapTarget, setBootstrapTarget] = useState<EvalServer | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionKey, setActionKey] = useState<string | null>(null);
  const [manualScript, setManualScript] = useState('');
  const [activeTab, setActiveTab] = useState('deploy');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [list, pullJobs] = await Promise.all([
        fetchEvalServers(),
        fetchRecentPullJobs(40),
      ]);
      setServers(list);
      setJobs(pullJobs);
    } catch (e) {
      if (!silent) {
        message.error(e instanceof Error ? e.message : '加载失败');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    // Auto probe is 1–2 min; 30s list poll is enough to pick up status without hammering the API.
    const timer = window.setInterval(() => void load(true), 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const stats = useMemo(() => {
    const total = servers.length;
    const online = servers.filter((s) => (s.agentDeployStatus || '').toUpperCase() === 'ONLINE').length;
    const notDeployed = servers.filter(
      (s) => (s.agentDeployStatus || '').toUpperCase() === 'NOT_DEPLOYED',
    ).length;
    const offline = servers.filter((s) =>
      ['OFFLINE', 'ERROR'].includes((s.agentDeployStatus || s.status || '').toUpperCase()),
    ).length;
    return { total, online, notDeployed, offline };
  }, [servers]);

  const openEdit = (server: EvalServer) => {
    setEditTarget(server);
    editForm.setFieldsValue({
      serverId: server.serverId,
      host: server.host,
      agentPort: server.agentPort || 9200,
      labels: server.labels,
      sshUser: server.sshUser || 'deepway',
      sshPassword: server.hasSshPassword ? '******' : undefined,
      remoteDir: server.remoteDir || '~/logsim-eval-agent',
    });
    setEditOpen(true);
  };

  const handleEditSave = async () => {
    if (!editTarget) return;
    const values = await editForm.validateFields();
    setSaving(true);
    try {
      const pwd = values.sshPassword as string | undefined;
      await registerEvalServer({
        serverId: editTarget.serverId,
        host: values.host.trim(),
        agentPort: values.agentPort || 9200,
        labels: values.labels?.trim() || undefined,
        sshUser: values.sshUser?.trim() || 'deepway',
        sshPassword: !pwd || pwd === '******' ? undefined : pwd,
        remoteDir: values.remoteDir?.trim() || '~/logsim-eval-agent',
      });
      message.success('配置已保存');
      setEditOpen(false);
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const openCreate = () => {
    form.resetFields();
    form.setFieldsValue({
      agentPort: 9200,
      sshUser: 'deepway',
      remoteDir: '~/logsim-eval-agent',
      platformUrl: 'http://10.72.6.80:7100',
      labels: 'adc',
    });
    setManualScript('');
    setActiveTab('deploy');
    setModalOpen(true);
  };

  const handleDeploy = async () => {
    const values = await form.validateFields();
    setSaving(true);
    try {
      const result = await provisionEvalServer({
        serverId: values.serverId?.trim(),
        host: values.host.trim(),
        agentPort: values.agentPort || 9200,
        labels: values.labels?.trim() || undefined,
        platformUrl: values.platformUrl?.trim() || undefined,
        sshUser: values.sshUser?.trim() || 'deepway',
        sshPassword: values.sshPassword || undefined,
        remoteDir: values.remoteDir?.trim() || '~/logsim-eval-agent',
      });
      setModalOpen(false);
      showProvisionResult(result, result.ok ? '设备部署成功' : '设备部署未完成');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '部署失败');
    } finally {
      setSaving(false);
    }
  };

  const handleRegisterOnly = async () => {
    const values = await form.validateFields([
      'serverId',
      'host',
      'agentPort',
      'labels',
      'sshUser',
      'sshPassword',
      'remoteDir',
    ]);
    setSaving(true);
    try {
      await registerEvalServer({
        serverId: values.serverId.trim(),
        host: values.host.trim(),
        agentPort: values.agentPort || 9200,
        labels: values.labels?.trim() || undefined,
        sshUser: values.sshUser?.trim() || 'deepway',
        sshPassword: values.sshPassword || undefined,
        remoteDir: values.remoteDir?.trim() || '~/logsim-eval-agent',
      });
      message.success('已注册（含 SSH/部署目录；未下发 Agent）');
      setModalOpen(false);
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '注册失败');
    } finally {
      setSaving(false);
    }
  };

  const handleGenScript = async () => {
    const values = await form.validateFields([
      'serverId',
      'host',
      'agentPort',
      'labels',
      'platformUrl',
      'remoteDir',
    ]);
    try {
      const res = await fetchEvalInstallScript({
        serverId: values.serverId?.trim(),
        host: values.host.trim(),
        agentPort: values.agentPort || 9200,
        labels: values.labels?.trim() || undefined,
        platformUrl: values.platformUrl?.trim() || undefined,
        remoteDir: values.remoteDir?.trim() || '~/logsim-eval-agent',
      });
      setManualScript(res.script);
      message.success('已生成启动脚本');
    } catch (e) {
      message.error(e instanceof Error ? e.message : '生成失败');
    }
  };

  const openBootstrap = (server: EvalServer) => {
    setBootstrapTarget(server);
    bootstrapForm.setFieldsValue({
      sshUser: server.sshUser || 'deepway',
      sshPassword: server.hasSshPassword ? '******' : undefined,
      remoteDir: server.remoteDir || '~/logsim-eval-agent',
    });
    setBootstrapOpen(true);
  };

  const handleBootstrap = async () => {
    if (!bootstrapTarget) return;
    const values = await bootstrapForm.validateFields();
    setSaving(true);
    try {
      const pwd = values.sshPassword as string | undefined;
      const result = await bootstrapEvalServer(bootstrapTarget.serverId, {
        sshUser: values.sshUser?.trim() || 'deepway',
        // ****** / 空 = 沿用库中已存密码
        sshPassword: !pwd || pwd === '******' ? undefined : pwd,
        remoteDir: values.remoteDir?.trim() || undefined,
      });
      setBootstrapOpen(false);
      showProvisionResult(result, result.ok ? 'Agent 已重新部署' : '重新部署未完成');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '部署失败');
    } finally {
      setSaving(false);
    }
  };

  const runAction = async (serverId: string, action: 'probe' | 'delete') => {
    const key = `${serverId}:${action}`;
    setActionKey(key);
    try {
      if (action === 'probe') {
        const result = await probeEvalServerHealth(serverId);
        message.success(result.reachable ? `${serverId} 可达` : `${serverId} 不可达`);
        await load(true);
      } else {
        Modal.confirm({
          title: '删除评测服务器',
          content: `确认删除 ${serverId}？相关 pull 任务记录将级联删除。`,
          okType: 'danger',
          onOk: async () => {
            await deleteEvalServer(serverId);
            message.success('已删除');
            await load();
          },
        });
      }
    } catch (e) {
      message.error(e instanceof Error ? e.message : '操作失败');
    } finally {
      setActionKey(null);
    }
  };

  return (
    <div className="page-stack">
      <PageBreadcrumb items={[{ title: '平台配置' }, { title: '评测服务器' }]} />

      <div className="page-header">
        <div>
          <div className="page-title" style={{ marginBottom: 4 }}>评测服务器</div>
          <Text type="secondary">注册新设备、下发 eval-agent 并启动；用于评测镜像预热与执行</Text>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={() => void load()}>刷新</Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            添加设备
          </Button>
        </Space>
      </div>

      <Row gutter={16}>
        <Col span={6}><Card><Statistic title="服务器总数" value={stats.total} /></Card></Col>
        <Col span={6}><Card><Statistic title="Agent 在线" value={stats.online} /></Card></Col>
        <Col span={6}><Card><Statistic title="未部署" value={stats.notDeployed} /></Card></Col>
        <Col span={6}><Card><Statistic title="离线/异常" value={stats.offline} /></Card></Col>
      </Row>

      <Card className="table-card" title="服务器列表" loading={loading}>
        <Table<EvalServer>
          rowKey="serverId"
          size="middle"
          dataSource={servers}
          pagination={false}
          scroll={{ x: 1400 }}
          columns={[
            { title: 'Server ID', dataIndex: 'serverId', width: 140 },
            { title: 'Host', dataIndex: 'host', width: 140 },
            { title: 'Agent Port', dataIndex: 'agentPort', width: 100 },
            {
              title: '标签',
              dataIndex: 'labels',
              width: 120,
              render: (v?: string) => <TableEllipsisCell text={v || '-'} />,
            },
            {
              title: 'SSH',
              key: 'ssh',
              width: 140,
              render: (_, r) => (
                <TableEllipsisCell
                  text={`${r.sshUser || '-'} / ${r.hasSshPassword ? '******' : '-'}`}
                />
              ),
            },
            {
              title: '部署目录',
              dataIndex: 'remoteDir',
              width: 180,
              render: (v?: string) => <TableEllipsisCell text={v || '~/logsim-eval-agent'} />,
            },
            {
              title: 'Agent 部署状态',
              dataIndex: 'agentDeployStatus',
              width: 160,
              render: (v?: string, r?: EvalServer) => {
                const meta = agentDeployMeta(v);
                const runtime = (r?.status || '').toUpperCase();
                return (
                  <Space direction="vertical" size={0}>
                    <Tag color={meta.color}>{meta.label}</Tag>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {runtime || '-'}
                      {r?.agentVersion ? ` · v${r.agentVersion}` : ''}
                    </Text>
                  </Space>
                );
              },
            },
            {
              title: '心跳',
              dataIndex: 'lastHeartbeat',
              width: 140,
              render: (v?: string) => (
                <Tooltip title={v}>
                  <span>{v ? formatRelativeTime(v) : '-'}</span>
                </Tooltip>
              ),
            },
            {
              title: '当前拉取',
              dataIndex: 'currentPullImage',
              ellipsis: true,
              render: (v?: string) => <TableEllipsisCell text={v || '-'} />,
            },
            {
              title: '操作',
              key: 'actions',
              width: 260,
              fixed: 'right',
              render: (_, record) => (
                <Space size={0} className="table-actions">
                  <span className="op-link" onClick={() => openEdit(record)}>
                    编辑
                  </span>
                  <span
                    className="op-link"
                    onClick={() => void runAction(record.serverId, 'probe')}
                    style={{ opacity: actionKey === `${record.serverId}:probe` ? 0.5 : 1 }}
                  >
                    探测
                  </span>
                  <Tooltip title="重新下发 eval-agent 并启动">
                    <span className="op-link" onClick={() => openBootstrap(record)}>
                      部署Agent
                    </span>
                  </Tooltip>
                  <span
                    className="op-link danger"
                    onClick={() => void runAction(record.serverId, 'delete')}
                  >
                    删除
                  </span>
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Card className="table-card" title="最近镜像拉取任务">
        <Table<EvalImagePullJob>
          rowKey="id"
          size="middle"
          dataSource={jobs}
          pagination={{ pageSize: 10 }}
          columns={[
            { title: 'ID', dataIndex: 'id', width: 72 },
            { title: '评测配置', dataIndex: 'evaluationId', width: 96 },
            { title: '服务器', dataIndex: 'serverId', width: 120 },
            {
              title: '镜像',
              dataIndex: 'imageUrl',
              ellipsis: true,
              render: (v: string) => <TableEllipsisCell text={v} />,
            },
            {
              title: '状态',
              dataIndex: 'status',
              width: 110,
              render: (v: string) => <Tag color={statusColor(v)}>{v}</Tag>,
            },
            {
              title: '信息',
              dataIndex: 'message',
              ellipsis: true,
              render: (v?: string) => <TableEllipsisCell text={v || '-'} />,
            },
            {
              title: '创建时间',
              dataIndex: 'createdAt',
              width: 140,
              render: (v?: string) => (v ? formatRelativeTime(v) : '-'),
            },
          ]}
        />
      </Card>

      <Modal
        title="添加评测设备"
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        width={680}
        destroyOnClose
        footer={
          activeTab === 'deploy' ? (
            <Space>
              <Button onClick={() => setModalOpen(false)}>取消</Button>
              <Button onClick={() => void handleRegisterOnly()} loading={saving}>
                仅注册
              </Button>
              <Button
                type="primary"
                icon={<CloudUploadOutlined />}
                loading={saving}
                onClick={() => void handleDeploy()}
              >
                部署并启动 Agent
              </Button>
            </Space>
          ) : activeTab === 'script' ? (
            <Space>
              <Button onClick={() => setModalOpen(false)}>关闭</Button>
              <Button type="primary" onClick={() => void handleGenScript()}>
                生成启动脚本
              </Button>
            </Space>
          ) : (
            <Space>
              <Button onClick={() => setModalOpen(false)}>取消</Button>
              <Button type="primary" loading={saving} onClick={() => void handleRegisterOnly()}>
                注册
              </Button>
            </Space>
          )
        }
      >
        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          items={[
            {
              key: 'deploy',
              label: '部署并启动',
              children: (
                <Form form={form} layout="vertical" style={{ marginTop: 8 }}>
                  <Alert
                    type="info"
                    showIcon
                    style={{ marginBottom: 12 }}
                    message="通过 SSH 下发 eval-agent，创建 venv，写入 agent.env 并启动 uvicorn（默认端口 9200）"
                  />
                  <Form.Item name="serverId" label="Server ID" rules={[{ required: true }]}>
                    <Input placeholder="如 eval-10" />
                  </Form.Item>
                  <Form.Item name="host" label="Host IP" rules={[{ required: true }]}>
                    <Input placeholder="如 10.72.6.10" />
                  </Form.Item>
                  <Space style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', width: '100%' }} size={16}>
                    <Form.Item name="agentPort" label="Agent Port" rules={[{ required: true }]}>
                      <InputNumber min={1} max={65535} style={{ width: '100%' }} />
                    </Form.Item>
                    <Form.Item name="labels" label="标签">
                      <Input placeholder="如 adc,gpu" />
                    </Form.Item>
                  </Space>
                  <Form.Item
                    name="platformUrl"
                    label="平台回调地址"
                    extra="目标机需能访问该地址，用于 register/heartbeat"
                    rules={[{ required: true }]}
                  >
                    <Input placeholder="http://10.72.6.80:7100" />
                  </Form.Item>
                  <Space style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', width: '100%' }} size={16}>
                    <Form.Item name="sshUser" label="SSH 账号" rules={[{ required: true }]}>
                      <Input placeholder="deepway" />
                    </Form.Item>
                    <Form.Item
                      name="sshPassword"
                      label="SSH 密码"
                      extra="会写入数据库；列表查询仅显示 ******"
                    >
                      <Input.Password placeholder="可选；留空则用平台机密钥" />
                    </Form.Item>
                  </Space>
                  <Form.Item
                    name="remoteDir"
                    label="部署目录"
                    rules={[{ required: true, message: '请填写目标机上的 Agent 安装目录' }]}
                    extra="目标机上的安装路径，按设备实际情况填写，例如 ~/logsim-eval-agent 或 /opt/logsim-eval-agent"
                  >
                    <Input placeholder="~/logsim-eval-agent" />
                  </Form.Item>
                </Form>
              ),
            },
            {
              key: 'script',
              label: '启动脚本',
              children: (
                <Form form={form} layout="vertical" style={{ marginTop: 8 }}>
                  <Alert
                    type="info"
                    showIcon
                    style={{ marginBottom: 12 }}
                    message="生成可在目标机手动执行的安装/启动脚本（按下方「部署目录」安装）"
                  />
                  <Form.Item name="serverId" label="Server ID" rules={[{ required: true }]}>
                    <Input />
                  </Form.Item>
                  <Form.Item name="host" label="Host IP" rules={[{ required: true }]}>
                    <Input />
                  </Form.Item>
                  <Form.Item name="agentPort" label="Agent Port">
                    <InputNumber min={1} max={65535} style={{ width: '100%' }} />
                  </Form.Item>
                  <Form.Item name="labels" label="标签">
                    <Input />
                  </Form.Item>
                  <Form.Item name="platformUrl" label="平台回调地址" rules={[{ required: true }]}>
                    <Input />
                  </Form.Item>
                  <Form.Item name="remoteDir" label="部署目录" rules={[{ required: true }]}>
                    <Input placeholder="~/logsim-eval-agent" />
                  </Form.Item>
                  {manualScript ? (
                    <Paragraph copyable>
                      <pre
                        style={{
                          maxHeight: 280,
                          overflow: 'auto',
                          background: '#f5f5f5',
                          padding: 12,
                          borderRadius: 6,
                          fontSize: 12,
                        }}
                      >
                        {manualScript}
                      </pre>
                    </Paragraph>
                  ) : (
                    <Text type="secondary">填写参数后点击「生成启动脚本」</Text>
                  )}
                </Form>
              ),
            },
            {
              key: 'register',
              label: '仅注册',
              children: (
                <Form form={form} layout="vertical" style={{ marginTop: 8 }}>
                  <Alert
                    type="warning"
                    showIcon
                    style={{ marginBottom: 12 }}
                    message="只写入平台登记信息，不在目标机安装 Agent。适合 Agent 已手动拉起的情况。"
                  />
                  <Form.Item name="serverId" label="Server ID" rules={[{ required: true }]}>
                    <Input />
                  </Form.Item>
                  <Form.Item name="host" label="Host" rules={[{ required: true }]}>
                    <Input />
                  </Form.Item>
                  <Form.Item name="agentPort" label="Agent Port" rules={[{ required: true }]}>
                    <InputNumber min={1} max={65535} style={{ width: '100%' }} />
                  </Form.Item>
                  <Form.Item name="labels" label="标签">
                    <Input />
                  </Form.Item>
                  <Space style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', width: '100%' }} size={16}>
                    <Form.Item name="sshUser" label="SSH 账号">
                      <Input placeholder="deepway" />
                    </Form.Item>
                    <Form.Item name="sshPassword" label="SSH 密码" extra="写入数据库，查询时显示 ******">
                      <Input.Password placeholder="可选" />
                    </Form.Item>
                  </Space>
                  <Form.Item name="remoteDir" label="部署目录">
                    <Input placeholder="~/logsim-eval-agent" />
                  </Form.Item>
                </Form>
              ),
            },
          ]}
        />
      </Modal>

      <Modal
        title={bootstrapTarget ? `部署 Agent · ${bootstrapTarget.serverId}` : '部署 Agent'}
        open={bootstrapOpen}
        onOk={() => void handleBootstrap()}
        confirmLoading={saving}
        onCancel={() => setBootstrapOpen(false)}
        okText="下发并启动"
        destroyOnClose
      >
        <Form form={bootstrapForm} layout="vertical" style={{ marginTop: 8 }}>
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message={`${bootstrapTarget?.host}:${bootstrapTarget?.agentPort} — 将重新同步 eval-agent 并重启服务；密码显示 ****** 表示已保存，留空或保持 ****** 则沿用库中密码`}
          />
          <Form.Item name="sshUser" label="SSH 账号" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="sshPassword" label="SSH 密码">
            <Input.Password placeholder="已保存则显示 ******；改密请重新输入" />
          </Form.Item>
          <Form.Item
            name="remoteDir"
            label="部署目录"
            rules={[{ required: true }]}
            extra="按该设备实际路径填写"
          >
            <Input placeholder="~/logsim-eval-agent" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={editTarget ? `编辑配置 · ${editTarget.serverId}` : '编辑配置'}
        open={editOpen}
        onOk={() => void handleEditSave()}
        confirmLoading={saving}
        onCancel={() => setEditOpen(false)}
        okText="保存"
        destroyOnClose
        width={560}
      >
        <Form form={editForm} layout="vertical" style={{ marginTop: 8 }}>
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message="修改 Host/端口/SSH/部署目录后立即生效；不会自动重新部署 Agent（需要请点「部署Agent」）"
          />
          <Form.Item name="serverId" label="Server ID">
            <Input disabled />
          </Form.Item>
          <Form.Item name="host" label="Host IP" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Space style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', width: '100%' }} size={16}>
            <Form.Item name="agentPort" label="Agent Port" rules={[{ required: true }]}>
              <InputNumber min={1} max={65535} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="labels" label="标签">
              <Input placeholder="如 adc,gpu" />
            </Form.Item>
          </Space>
          <Space style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', width: '100%' }} size={16}>
            <Form.Item name="sshUser" label="SSH 账号" rules={[{ required: true }]}>
              <Input />
            </Form.Item>
            <Form.Item
              name="sshPassword"
              label="SSH 密码"
              extra="****** 表示已保存；留空或保持则不改密码"
            >
              <Input.Password placeholder="改密请重新输入" />
            </Form.Item>
          </Space>
          <Form.Item
            name="remoteDir"
            label="部署目录"
            rules={[{ required: true }]}
            extra="目标机 Agent 安装路径"
          >
            <Input placeholder="~/logsim-eval-agent" />
          </Form.Item>
          {editTarget ? (
            <Text type="secondary" style={{ fontSize: 12 }}>
              当前 Agent：{agentDeployMeta(editTarget.agentDeployStatus).label}
              {editTarget.status ? `（${editTarget.status}` : ''}
              {editTarget.agentVersion ? ` · v${editTarget.agentVersion}` : ''}
              {editTarget.status ? '）' : ''}
            </Text>
          ) : null}
        </Form>
      </Modal>
    </div>
  );
}
