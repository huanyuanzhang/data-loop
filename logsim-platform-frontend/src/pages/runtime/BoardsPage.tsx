import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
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
  Steps,
  Table,
  Tag,
  Tooltip,
  message,
} from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import BoardRuntimeTabs from '../../components/runtime/BoardRuntimeTabs';
import TableEllipsisCell, { formatRelativeTime } from '../../components/TableEllipsisCell';
import { renderBoardStatus } from '../../components/StatusTag';
import {
  bootstrapBoard,
  deleteBoard,
  fetchBoards,
  probeBoardHealth,
  provisionBoard,
  resumeBoard,
  setBoardMaintenance,
  summarizeBoardStatuses,
  type BoardProvisionResult,
} from '../../api/runtime';
import type { Board } from '../../types';

function deriveFromMasterIp(masterIp: string) {
  const parts = masterIp.trim().split('.');
  if (parts.length !== 4) {
    return null;
  }
  const last = Number(parts[3]);
  if (!Number.isFinite(last) || last < 0 || last > 255) {
    return null;
  }
  return {
    boardId: `board-${last}`,
    slaveIp: `${parts[0]}.${parts[1]}.${parts[2]}.${Math.min(last + 10, 255)}`,
    rosDomainId: last,
  };
}

export default function BoardsPage() {
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const [boards, setBoards] = useState<Board[]>([]);
  const [loading, setLoading] = useState(false);
  const [, setError] = useState<string | null>(null);
  const [actionKey, setActionKey] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [provisioning, setProvisioning] = useState(false);
  const [provisionResult, setProvisionResult] = useState<BoardProvisionResult | null>(null);
  const [bootstrapBoardId, setBootstrapBoardId] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await fetchBoards();
      setBoards(data);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载失败');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      void load(true);
    }, 10000);
    return () => window.clearInterval(timer);
  }, [load]);

  const stats = useMemo(() => summarizeBoardStatuses(boards), [boards]);

  const runAction = async (
    boardId: string,
    action: 'probe' | 'maintenance' | 'resume' | 'bootstrap' | 'delete',
  ) => {
    const key = `${boardId}:${action}`;
    setActionKey(key);
    try {
      if (action === 'probe') {
        const health = await probeBoardHealth(boardId);
        message.success(health.reachable ? `${boardId} 探测成功` : `${boardId} 不可达`);
        setBoards((prev) => prev.map((b) => (b.boardId === boardId ? health.board : b)));
      } else if (action === 'maintenance') {
        const board = await setBoardMaintenance(boardId);
        message.success(`${boardId} 已进入维护`);
        setBoards((prev) => prev.map((b) => (b.boardId === boardId ? board : b)));
      } else if (action === 'resume') {
        const board = await resumeBoard(boardId);
        message.success(`${boardId} 已恢复空闲`);
        setBoards((prev) => prev.map((b) => (b.boardId === boardId ? board : b)));
      } else if (action === 'bootstrap') {
        setBootstrapBoardId(boardId);
        setProvisionResult(null);
        setWizardOpen(true);
        setProvisioning(true);
        try {
          const result = await bootstrapBoard(boardId);
          setProvisionResult(result);
          if (result.ok) {
            message.success(`${boardId} 初始化成功`);
          } else {
            message.error(result.message || `${boardId} 初始化失败`);
          }
          await load(true);
        } finally {
          setProvisioning(false);
        }
      } else {
        Modal.confirm({
          title: `移除板卡 ${boardId}？`,
          content: '仅从注册表删除，不会卸载板上文件。忙碌中的板卡不可删除。',
          okType: 'danger',
          onOk: async () => {
            await deleteBoard(boardId);
            message.success('已移除');
            await load(true);
          },
        });
      }
    } catch (e) {
      message.error(e instanceof Error ? e.message : '操作失败');
    } finally {
      setActionKey(null);
    }
  };

  const openWizard = () => {
    setProvisionResult(null);
    setBootstrapBoardId(null);
    form.setFieldsValue({
      masterIp: '',
      boardId: undefined,
      slaveIp: undefined,
      rosDomainId: undefined,
      agentPort: 9100,
      platformUrl: 'http://172.16.4.100:7100',
    });
    setWizardOpen(true);
  };

  const onMasterIpChange = (value: string) => {
    const derived = deriveFromMasterIp(value);
    if (!derived) return;
    const current = form.getFieldsValue();
    form.setFieldsValue({
      boardId: current.boardId || derived.boardId,
      slaveIp: current.slaveIp || derived.slaveIp,
      rosDomainId: current.rosDomainId ?? derived.rosDomainId,
    });
  };

  const submitProvision = async () => {
    setProvisioning(true);
    setProvisionResult(null);
    try {
      const result = bootstrapBoardId
        ? await bootstrapBoard(bootstrapBoardId)
        : await provisionBoard(await form.validateFields());
      setProvisionResult(result);
      if (result.ok) {
        message.success(bootstrapBoardId ? `${bootstrapBoardId} 初始化成功` : '板卡初始化成功');
        await load(true);
      } else {
        message.error(result.message || '初始化未完成');
      }
    } catch (e) {
      message.error(e instanceof Error ? e.message : '初始化失败');
    } finally {
      setProvisioning(false);
    }
  };

  return (
    <div className="page-stack">
      <PageBreadcrumb items={[{ title: '平台配置' }, { title: '域控板卡' }]} />

      <div className="page-header">
        <div className="page-title" style={{ marginBottom: 0 }}>域控板卡</div>
        <Space>
          <Button type="primary" icon={<PlusOutlined />} onClick={openWizard}>
            新增板卡
          </Button>
          <Button icon={<ReloadOutlined />} onClick={() => void load()} loading={loading}>
            刷新
          </Button>
        </Space>
      </div>

      <BoardRuntimeTabs active="boards" />


      <Row gutter={[16, 16]}>
        <Col xs={12} sm={8} md={4}>
          <Card className="stat-card"><Statistic title="总数" value={stats.TOTAL} /></Card>
        </Col>
        <Col xs={12} sm={8} md={5}>
          <Card className="stat-card"><Statistic title="空闲" value={stats.IDLE} /></Card>
        </Col>
        <Col xs={12} sm={8} md={5}>
          <Card className="stat-card"><Statistic title="忙碌" value={stats.BUSY} /></Card>
        </Col>
        <Col xs={12} sm={8} md={5}>
          <Card className="stat-card"><Statistic title="离线" value={stats.OFFLINE} /></Card>
        </Col>
        <Col xs={12} sm={8} md={5}>
          <Card className="stat-card"><Statistic title="维护" value={stats.MAINTENANCE} /></Card>
        </Col>
      </Row>

      <Card className="table-card" title={<span>共 {boards.length} 块板卡 · 10s 自动刷新</span>}>
        <Table<Board>
          className="scrollable-data-table"
          rowKey="boardId"
          size="middle"
          loading={loading}
          dataSource={boards}
          scroll={{ x: 1280 }}
          pagination={false}
          onRow={(record) => ({
            onDoubleClick: () => navigate(`/runtime/boards/${record.boardId}`),
          })}
          columns={[
            {
              title: 'Board ID',
              dataIndex: 'boardId',
              width: 120,
              fixed: 'left',
              render: (value: string) => (
                <Link to={`/runtime/boards/${value}`}>{value}</Link>
              ),
            },
            {
              title: 'Master IP',
              dataIndex: 'masterIp',
              width: 140,
              render: (value: string) => <TableEllipsisCell text={value} />,
            },
            {
              title: 'Slave IP',
              dataIndex: 'slaveIp',
              width: 140,
              render: (value: string) => <TableEllipsisCell text={value} />,
            },
            {
              title: 'ROS Domain',
              dataIndex: 'rosDomainId',
              width: 110,
            },
            {
              title: '状态',
              dataIndex: 'status',
              width: 110,
              render: renderBoardStatus,
            },
            {
              title: '算法包',
              dataIndex: 'activeAlgoVersionId',
              width: 100,
              render: (value?: number | null) => (value != null ? `id=${value}` : '-'),
            },
            {
              title: '心跳',
              dataIndex: 'lastHeartbeat',
              width: 120,
              render: (value?: string | null) => (
                <Tooltip title={value || '-'}>
                  <span>{formatRelativeTime(value)}</span>
                </Tooltip>
              ),
            },
            {
              title: '当前任务',
              width: 140,
              render: (_, record) => {
                if (record.currentTaskId == null && record.currentCaseId == null) return '-';
                return `T${record.currentTaskId ?? '-'} / C${record.currentCaseId ?? '-'}`;
              },
            },
            {
              title: '累计 Cases',
              dataIndex: 'totalCasesRun',
              width: 110,
            },
            {
              title: '操作',
              width: 320,
              fixed: 'right',
              render: (_, record) => (
                <Space size={4} wrap>
                  <Button
                    type="link"
                    size="small"
                    onClick={() => navigate(`/runtime/boards/${record.boardId}`)}
                  >
                    详情
                  </Button>
                  <Button
                    type="link"
                    size="small"
                    loading={actionKey === `${record.boardId}:probe`}
                    onClick={() => void runAction(record.boardId, 'probe')}
                  >
                    探测
                  </Button>
                  <Button
                    type="link"
                    size="small"
                    loading={actionKey === `${record.boardId}:bootstrap`}
                    onClick={() => void runAction(record.boardId, 'bootstrap')}
                  >
                    初始化
                  </Button>
                  {record.status === 'MAINTENANCE' ? (
                    <Button
                      type="link"
                      size="small"
                      loading={actionKey === `${record.boardId}:resume`}
                      onClick={() => void runAction(record.boardId, 'resume')}
                    >
                      恢复
                    </Button>
                  ) : (
                    <Button
                      type="link"
                      size="small"
                      danger
                      loading={actionKey === `${record.boardId}:maintenance`}
                      onClick={() => void runAction(record.boardId, 'maintenance')}
                    >
                      维护
                    </Button>
                  )}
                  <Button
                    type="link"
                    size="small"
                    danger
                    disabled={record.status === 'BUSY'}
                    loading={actionKey === `${record.boardId}:delete`}
                    onClick={() => void runAction(record.boardId, 'delete')}
                  >
                    移除
                  </Button>
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        title={bootstrapBoardId ? `初始化 ${bootstrapBoardId}` : '新增板卡'}
        open={wizardOpen}
        onCancel={() => !provisioning && setWizardOpen(false)}
        width={720}
        destroyOnClose
        footer={
          provisionResult
            ? [
                <Button key="close" onClick={() => setWizardOpen(false)}>关闭</Button>,
                provisionResult.ok ? (
                  <Button
                    key="detail"
                    type="primary"
                    onClick={() => {
                      setWizardOpen(false);
                      navigate(`/runtime/boards/${provisionResult.board.boardId}`);
                    }}
                  >
                    查看详情
                  </Button>
                ) : (
                  <Button
                    key="retry"
                    type="primary"
                    loading={provisioning}
                    onClick={() => void submitProvision()}
                  >
                    重试
                  </Button>
                ),
              ]
            : bootstrapBoardId
              ? [
                  <Button key="cancel" disabled={provisioning} onClick={() => setWizardOpen(false)}>
                    取消
                  </Button>,
                  <Button key="busy" type="primary" loading={provisioning} disabled>
                    {provisioning ? '初始化中…' : '等待开始'}
                  </Button>,
                ]
              : [
                  <Button key="cancel" disabled={provisioning} onClick={() => setWizardOpen(false)}>
                    取消
                  </Button>,
                  <Button
                    key="ok"
                    type="primary"
                    loading={provisioning}
                    onClick={() => void submitProvision()}
                  >
                    一键初始化
                  </Button>,
                ]
        }
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message={
            bootstrapBoardId
              ? `经 SSH 向已登记板卡 ${bootstrapBoardId} 重新下发并启动 Board Agent`
              : '需要宿主机对板卡 root SSH 免密；platformUrl 必须是板卡能访问的地址（不要用 127.0.0.1）'
          }
        />
        {!bootstrapBoardId && (
          <Form form={form} layout="vertical" disabled={provisioning || !!provisionResult?.ok}>
            <Form.Item
              name="masterIp"
              label="Master IP"
              rules={[{ required: true, message: '请输入 Master IP' }]}
            >
              <Input
                placeholder="如 172.16.4.15"
                onChange={(e) => onMasterIpChange(e.target.value)}
              />
            </Form.Item>
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item name="boardId" label="Board ID" rules={[{ required: true, message: '必填' }]}>
                  <Input placeholder="board-15" />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item name="slaveIp" label="Slave IP" rules={[{ required: true, message: '必填' }]}>
                  <Input placeholder="172.16.4.25" />
                </Form.Item>
              </Col>
            </Row>
            <Row gutter={12}>
              <Col span={8}>
                <Form.Item name="rosDomainId" label="ROS Domain" rules={[{ required: true }]}>
                  <InputNumber style={{ width: '100%' }} min={0} max={232} />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item name="agentPort" label="Agent Port" rules={[{ required: true }]}>
                  <InputNumber style={{ width: '100%' }} min={1} max={65535} />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item
                  name="platformUrl"
                  label="平台 URL"
                  rules={[{ required: true, message: '板卡回调地址' }]}
                >
                  <Input placeholder="http://172.16.4.100:7100" />
                </Form.Item>
              </Col>
            </Row>
          </Form>
        )}

        {provisionResult && (
          <div style={{ marginTop: 8 }}>
            <Space style={{ marginBottom: 8 }}>
              <Tag color={provisionResult.ok ? 'success' : 'error'} bordered={false}>
                {provisionResult.ok ? '成功' : '失败'}
              </Tag>
              <span>{provisionResult.message}</span>
            </Space>
            <Steps
              direction="vertical"
              size="small"
              current={provisionResult.steps.length}
              items={provisionResult.steps.map((step) => ({
                title: step.name,
                status: step.ok ? 'finish' : 'error',
                description: (
                  <span style={{ fontSize: 12, color: 'rgba(0,0,0,0.45)' }}>
                    {step.detail || '-'}
                    {step.durationMs ? ` · ${step.durationMs}ms` : ''}
                  </span>
                ),
              }))}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
