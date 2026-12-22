import {
  ArrowLeftOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Card,
  Col,
  Collapse,
  Descriptions,
  Form,
  Input,
  InputNumber,
  Modal,
  Progress,
  Row,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import TableEllipsisCell, { formatDatetime, formatRelativeTime } from '../../components/TableEllipsisCell';
import { renderBoardStatus, renderSimStatus } from '../../components/StatusTag';
import {
  bootstrapBoard,
  cancelBoardJob,
  executeBoardJob,
  fetchBoard,
  fetchBoardAlgoStatus,
  fetchBoardCases,
  fetchBoardSysinfo,
  probeBoardHealth,
  resumeBoard,
  setBoardMaintenance,
} from '../../api/runtime';
import { fetchAlgoVersions } from '../../api/algoVersion';
import type { BoardInstalledAlgoVersion } from '../../types';
import type {
  AlgoVersion,
  Board,
  BoardDiskMount,
  BoardHealthView,
  BoardStoragePool,
  BoardSysinfo,
  SimCaseSummary,
} from '../../types';

const { Text, Paragraph, Title } = Typography;

type DirRow = NonNullable<BoardSysinfo['directories']>[number];
type ProcRow = NonNullable<BoardSysinfo['processes']>[number];

function formatBytes(bytes?: number) {
  if (bytes == null || Number.isNaN(bytes)) return '-';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  return `${value.toFixed(value >= 10 ? 1 : 2)} ${units[i]}`;
}

function memPercent(sys?: BoardSysinfo) {
  const total = sys?.memory?.totalBytes ?? 0;
  const used = sys?.memory?.usedBytes ?? 0;
  if (!total) return 0;
  return Math.round((used / total) * 100);
}

function StoragePoolCard({
  title,
  pool,
  loading,
}: {
  title: string;
  pool?: BoardStoragePool | null;
  loading?: boolean;
}) {
  return (
    <Card className="stat-card" loading={loading} styles={{ body: { padding: 16 } }}>
      <Text type="secondary">{title}</Text>
      {!pool ? (
        <div style={{ marginTop: 8 }}>
          <Title level={3} style={{ margin: 0 }}>
            未挂载
          </Title>
          <Text type="secondary">未检测到对应磁盘</Text>
        </div>
      ) : (
        <div style={{ marginTop: 8 }}>
          <Title level={3} style={{ margin: '0 0 4px' }}>
            {formatBytes(pool.totalBytes)}
          </Title>
          <Text type="secondary">
            已用 {formatBytes(pool.usedBytes)} · {pool.mount}
            {pool.device ? ` · ${pool.device}` : ''}
          </Text>
          <Progress
            style={{ marginTop: 12, marginBottom: 0 }}
            percent={Math.round(pool.usedPercent)}
            status={pool.usedPercent > 85 ? 'exception' : 'normal'}
          />
        </div>
      )}
    </Card>
  );
}

export default function BoardDetailPage() {
  const { boardId = '' } = useParams<{ boardId: string }>();
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const [board, setBoard] = useState<Board | null>(null);
  const [health, setHealth] = useState<BoardHealthView | null>(null);
  const [sysinfo, setSysinfo] = useState<BoardSysinfo | null>(null);
  const [sysinfoError, setSysinfoError] = useState<string | null>(null);
  const [algoStatus, setAlgoStatus] = useState<{
    active_algo_version_id?: number | null;
    active_name?: string | null;
    active_package_file_name?: string | null;
    active_sha256?: string | null;
    mode?: string;
    is_symlink?: boolean;
    active_path?: string;
    active_resolved?: string;
    versions_root?: string;
    installed?: BoardInstalledAlgoVersion[];
    error?: string;
  } | null>(null);
  const [algoError, setAlgoError] = useState<string | null>(null);
  const [algoCatalog, setAlgoCatalog] = useState<AlgoVersion[]>([]);
  const [cases, setCases] = useState<SimCaseSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [sysLoading, setSysLoading] = useState(false);
  const [probing, setProbing] = useState(false);
  const [acting, setActing] = useState(false);
  const [, setError] = useState<string | null>(null);

  const loadSysinfo = useCallback(async (silent = false) => {
    if (!boardId) return;
    if (!silent) setSysLoading(true);
    try {
      const info = await fetchBoardSysinfo(boardId);
      setSysinfo(info);
      setSysinfoError(null);
    } catch (e) {
      setSysinfoError(e instanceof Error ? e.message : 'sysinfo 加载失败');
    } finally {
      if (!silent) setSysLoading(false);
    }
  }, [boardId]);

  const loadAlgo = useCallback(async (silent = false) => {
    if (!boardId) return;
    try {
      const status = await fetchBoardAlgoStatus(boardId);
      setAlgoStatus(status);
      setAlgoError(null);
    } catch (e) {
      // Fall back to sysinfo.algo when dedicated endpoint unavailable.
      if (!silent) {
        setAlgoError(e instanceof Error ? e.message : '算法包状态加载失败');
      }
    }
  }, [boardId]);

  const load = useCallback(async () => {
    if (!boardId) return;
    setLoading(true);
    try {
      const [b, c] = await Promise.all([fetchBoard(boardId), fetchBoardCases(boardId, 20)]);
      setBoard(b);
      setCases(c);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [boardId]);

  useEffect(() => {
    void load();
    void loadSysinfo();
    void loadAlgo();
    void fetchAlgoVersions()
      .then(setAlgoCatalog)
      .catch(() => setAlgoCatalog([]));
    const timer = window.setInterval(() => {
      void load();
      void loadSysinfo(true);
      void loadAlgo(true);
    }, 10000);
    return () => window.clearInterval(timer);
  }, [load, loadSysinfo, loadAlgo]);

  useEffect(() => {
    if (!board) return;
    form.setFieldsValue({
      taskId: 1,
      caseId: 1,
      saveIp: '172.16.4.10',
      recordType: 'pnc_topic',
      saveLocation: `/home/deepway/logsim_result/manual/${board.boardId}`,
    });
  }, [board, form]);

  const otherDisks = useMemo(
    () => (sysinfo?.disks || []).filter((d) => d.mount !== '/app/ws' && d.mount !== '/app/ws/rosbag'),
    [sysinfo],
  );

  const algoView = useMemo(() => {
    const fromAlgo = algoStatus;
    const fromSys = sysinfo?.algo;
    let fromBoard: BoardInstalledAlgoVersion[] = [];
    if (board?.installedAlgoVersions) {
      try {
        const parsed = JSON.parse(board.installedAlgoVersions);
        if (Array.isArray(parsed)) fromBoard = parsed;
      } catch {
        /* ignore */
      }
    }
    const installed =
      (fromAlgo?.installed && fromAlgo.installed.length > 0
        ? fromAlgo.installed
        : fromSys?.installed && fromSys.installed.length > 0
          ? fromSys.installed
          : fromBoard) || [];
    const activeId =
      fromAlgo?.active_algo_version_id ??
      fromSys?.active_algo_version_id ??
      board?.activeAlgoVersionId ??
      null;
    const catalog = activeId != null
      ? algoCatalog.find((item) => String(item.id) === String(activeId))
      : undefined;
    const packageFileName =
      fromAlgo?.active_package_file_name
      || fromSys?.active_package_file_name
      || catalog?.packageFileName
      || null;
    const packageName =
      fromAlgo?.active_name
      || fromSys?.active_name
      || catalog?.name
      || null;
    const mode = fromAlgo?.mode || fromSys?.mode || (activeId != null ? 'ota' : 'legacy_preinstall');
    return {
      activeId,
      packageName,
      packageFileName,
      mode,
      isOta: mode === 'ota' && activeId != null,
      activePath: fromAlgo?.active_path || fromSys?.active_path || '',
      activeResolved: fromAlgo?.active_resolved || fromSys?.active_resolved || '',
      versionsRoot: fromAlgo?.versions_root || fromSys?.versions_root || '/app/ws/pavaro/versions',
      installed,
      error: algoError || fromAlgo?.error || fromSys?.error || null,
    };
  }, [algoStatus, algoError, sysinfo, board, algoCatalog]);

  const dirColumns: ColumnsType<DirRow> = [
    {
      title: '路径',
      dataIndex: 'path',
      ellipsis: true,
      render: (v: string) => <TableEllipsisCell text={v} />,
    },
    {
      title: '条目',
      dataIndex: 'fileCount',
      width: 120,
      render: (v: number, row) => (
        <span>
          {v}
          {row.shallow ? <Tag style={{ marginLeft: 4 }}>浅层</Tag> : null}
          {row.truncated ? <Tag color="warning" style={{ marginLeft: 4 }}>截断</Tag> : null}
        </span>
      ),
    },
    {
      title: '占用',
      dataIndex: 'totalBytes',
      width: 90,
      render: (v: number, row) => (row.shallow && !v ? '见磁盘' : formatBytes(v)),
    },
    {
      title: '状态',
      width: 90,
      render: (_, row) => {
        if (!row.exists) return <Tag>不存在</Tag>;
        if (row.error) return <Tag color="error">错误</Tag>;
        return <Tag color="success">OK</Tag>;
      },
    },
  ];

  const diskColumns: ColumnsType<BoardDiskMount> = [
    {
      title: '名称',
      key: 'label',
      width: 110,
      render: (_value, row) => row.label || row.mount,
    },
    {
      title: '挂载点',
      dataIndex: 'mount',
      ellipsis: true,
      render: (v: string) => <TableEllipsisCell text={v} />,
    },
    {
      title: '设备',
      dataIndex: 'device',
      width: 130,
      ellipsis: true,
      render: (v: string) => <TableEllipsisCell text={v} />,
    },
    {
      title: '容量',
      key: 'capacity',
      width: 160,
      render: (_value, row) => (
        <div>
          <div style={{ fontSize: 12 }}>
            {formatBytes(row.usedBytes)} / {formatBytes(row.totalBytes)}
          </div>
          <Progress
            percent={Math.round(row.usedPercent)}
            size="small"
            status={row.usedPercent > 85 ? 'exception' : 'normal'}
            showInfo={false}
          />
        </div>
      ),
    },
  ];

  const procColumns: ColumnsType<ProcRow> = [
    { title: 'PID', dataIndex: 'pid', width: 80 },
    {
      title: 'RSS',
      dataIndex: 'rss',
      width: 90,
      render: (v?: number) => formatBytes(v),
    },
    {
      title: '命令',
      dataIndex: 'cmd',
      ellipsis: true,
      render: (v?: string) => <TableEllipsisCell text={v} />,
    },
  ];

  const onProbe = async () => {
    if (!boardId) return;
    setProbing(true);
    try {
      const result = await probeBoardHealth(boardId);
      setHealth(result);
      setBoard(result.board);
      message.success(result.reachable ? 'Agent 可达' : 'Agent 不可达');
      if (result.reachable) void loadSysinfo();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '探测失败');
    } finally {
      setProbing(false);
    }
  };

  const onMaintenanceToggle = async () => {
    if (!board) return;
    setActing(true);
    try {
      const next =
        board.status === 'MAINTENANCE'
          ? await resumeBoard(board.boardId)
          : await setBoardMaintenance(board.boardId);
      setBoard(next);
      message.success(next.status === 'MAINTENANCE' ? '已进入维护' : '已恢复空闲');
    } catch (e) {
      message.error(e instanceof Error ? e.message : '操作失败');
    } finally {
      setActing(false);
    }
  };

  const onBootstrap = () => {
    if (!board) return;
    Modal.confirm({
      title: '重新初始化 Board Agent？',
      content: `将经 SSH 向 ${board.masterIp} 下发并启动 Agent（约 1–3 分钟）。忙碌中不可操作。`,
      okText: '开始初始化',
      onOk: async () => {
        setActing(true);
        try {
          const result = await bootstrapBoard(board.boardId);
          if (result.ok) {
            message.success('Agent 初始化成功');
            setBoard(result.board);
            await load();
            await loadSysinfo();
            await loadAlgo();
          } else {
            message.error(result.message || '初始化失败');
            Modal.info({
              title: '初始化步骤',
              width: 640,
              content: (
                <div>
                  {(result.steps || []).map((step) => (
                    <div key={step.name} style={{ marginBottom: 8 }}>
                      <Tag color={step.ok ? 'success' : 'error'} bordered={false}>
                        {step.ok ? 'OK' : 'FAIL'}
                      </Tag>
                      <Text code>{step.name}</Text>
                      <div style={{ fontSize: 12, color: 'rgba(0,0,0,0.45)' }}>{step.detail}</div>
                    </div>
                  ))}
                </div>
              ),
            });
          }
        } catch (e) {
          message.error(e instanceof Error ? e.message : '初始化失败');
          throw e;
        } finally {
          setActing(false);
        }
      },
    });
  };

  const onCancel = () => {
    if (!board) return;
    Modal.confirm({
      title: '取消当前仿真？',
      content: `将向 ${board.masterIp}:${board.agentPort} 的 Agent 发送 /cancel`,
      okText: '确认取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        setActing(true);
        try {
          const next = await cancelBoardJob(board.boardId);
          setBoard(next);
          message.success('已取消');
          await load();
        } catch (e) {
          message.error(e instanceof Error ? e.message : '取消失败');
          throw e;
        } finally {
          setActing(false);
        }
      },
    });
  };

  const onExecute = async () => {
    if (!board) return;
    const values = await form.validateFields();
    Modal.confirm({
      title: '手动触发仿真？',
      content: (
        <div>
          <p>板卡：{board.boardId}（{board.masterIp}）</p>
          <p>Bag：{values.fullBagPath}</p>
          <p>结果：{values.saveIp}:{values.saveLocation}</p>
        </div>
      ),
      okText: '确认执行',
      onOk: async () => {
        setActing(true);
        try {
          const next = await executeBoardJob(board.boardId, {
            taskId: values.taskId,
            caseId: values.caseId,
            fullBagPath: values.fullBagPath,
            saveIp: values.saveIp,
            saveLocation: values.saveLocation,
            recordType: values.recordType,
          });
          setBoard(next);
          message.success('已下发执行');
          await load();
        } catch (e) {
          message.error(e instanceof Error ? e.message : '执行失败');
          throw e;
        } finally {
          setActing(false);
        }
      },
    });
  };

  if (!boardId) {
    return <Alert type="error" message="缺少 boardId" />;
  }

  const agentUrl = board
    ? `http://${board.masterIp}:${board.agentPort || 9100}`
    : '-';

  return (
    <div className="page-stack">
      <PageBreadcrumb
        items={[
          { title: '平台配置' },
          { title: '域控板卡', path: '/runtime/boards' },
          { title: boardId },
        ]}
      />

      <div className="page-header">
        <Space>
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/runtime/boards')}>
            返回
          </Button>
          <div>
            <div className="page-title" style={{ marginBottom: 0 }}>
              {boardId}
              {board && (
                <Text type="secondary" style={{ marginLeft: 12, fontSize: 14, fontWeight: 400 }}>
                  Master {board.masterIp}
                </Text>
              )}
            </div>
            {board && <div style={{ marginTop: 4 }}>{renderBoardStatus(board.status)}</div>}
          </div>
        </Space>
        <Space wrap>
          <Button
            icon={<ReloadOutlined />}
            onClick={() => {
              void load();
              void loadSysinfo();
            }}
            loading={loading || sysLoading}
          >
            刷新
          </Button>
          <Button onClick={() => void onProbe()} loading={probing}>
            探测 Agent
          </Button>
          <Button
            onClick={onBootstrap}
            loading={acting}
            disabled={!board || board.status === 'BUSY'}
          >
            重新初始化 Agent
          </Button>
          <Button onClick={() => void onMaintenanceToggle()} loading={acting} disabled={!board}>
            {board?.status === 'MAINTENANCE' ? '恢复空闲' : '进入维护'}
          </Button>
          <Button
            danger
            onClick={onCancel}
            loading={acting}
            disabled={!board || board.status !== 'BUSY'}
          >
            取消仿真
          </Button>
        </Space>
      </div>

      {sysinfoError && <Alert type="warning" message={sysinfoError} showIcon style={{ marginBottom: 12 }} />}

      <Row gutter={[16, 16]}>
        <Col xs={24} md={12}>
          <StoragePoolCard
            title="域控存储"
            pool={sysinfo?.storage?.domainStorage}
            loading={sysLoading && !sysinfo}
          />
        </Col>
        <Col xs={24} md={12}>
          <StoragePoolCard
            title="硬盘存储"
            pool={sysinfo?.storage?.diskStorage}
            loading={sysLoading && !sysinfo}
          />
        </Col>
      </Row>

      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={10}>
          <Card title="板卡概览" loading={loading && !board}>
            {board && (
              <Descriptions column={1} size="small">
                <Descriptions.Item label="Board ID">{board.boardId}</Descriptions.Item>
                <Descriptions.Item label="Master / Slave">
                  {board.masterIp} / {board.slaveIp}
                </Descriptions.Item>
                <Descriptions.Item label="ROS_DOMAIN_ID">{board.rosDomainId}</Descriptions.Item>
                <Descriptions.Item label="Agent">
                  <Text code>{agentUrl}</Text>
                </Descriptions.Item>
                <Descriptions.Item label="心跳">
                  {formatRelativeTime(board.lastHeartbeat)}
                </Descriptions.Item>
                <Descriptions.Item label="当前占用">
                  {board.currentTaskId == null && board.currentCaseId == null
                    ? '无'
                    : `task=${board.currentTaskId ?? '-'} / case=${board.currentCaseId ?? '-'}`}
                </Descriptions.Item>
                <Descriptions.Item label="主机">
                  {sysinfo?.host?.hostname || '-'}
                  {sysinfo?.host?.uptimeSec != null ? ` · up ${sysinfo.host.uptimeSec}s` : ''}
                </Descriptions.Item>
                <Descriptions.Item label="加速器">
                  {sysinfo?.accelerator?.type || '-'}
                  {sysinfo?.accelerator?.detail ? ` · ${sysinfo.accelerator.detail}` : ''}
                </Descriptions.Item>
              </Descriptions>
            )}
            <Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0 }}>
              Master ↔ Slave 经 ROS2；平台只与 Master 上 Board Agent 交互。
            </Paragraph>
          </Card>
        </Col>

        <Col xs={24} lg={14}>
          <Card
            title="算法包（IPTS）"
            style={{ marginBottom: 16 }}
            loading={loading && !board && !algoStatus && !sysinfo}
            extra={
              <Button size="small" onClick={() => void loadAlgo()}>
                刷新
              </Button>
            }
          >
            {algoView.error && !algoView.activePath ? (
              <Alert type="warning" showIcon message={algoView.error} />
            ) : (
              <>
                {!algoView.isOta && (
                  <Alert
                    type="info"
                    showIcon
                    style={{ marginBottom: 12 }}
                    message="当前未使用平台 OTA 版本"
                    description="板卡正在跑预装 IPTS 目录，不是平台上传后下发并切换的版本。上传算法包并跑任务后，这里会显示版本 id 与 tar.gz 文件名。"
                  />
                )}
                <Descriptions column={1} size="small">
                  <Descriptions.Item label="激活状态">
                    {algoView.isOta ? (
                      <Tag color="success" bordered={false}>
                        已激活 · id={algoView.activeId}
                        {algoView.packageName ? ` · ${algoView.packageName}` : ''}
                      </Tag>
                    ) : (
                      <Tag bordered={false}>未激活（使用预装目录）</Tag>
                    )}
                  </Descriptions.Item>
                  <Descriptions.Item label="包文件名">
                    {algoView.packageFileName ? (
                      <Text code>{algoView.packageFileName}</Text>
                    ) : (
                      <Text type="secondary">无（预装目录没有平台 tar.gz 文件名）</Text>
                    )}
                  </Descriptions.Item>
                  <Descriptions.Item label="运行路径">
                    <Text code style={{ fontSize: 12 }}>
                      {algoView.activePath || '/app/ws/pavaro/output/j6m-linux-aarch64/IPTS'}
                    </Text>
                  </Descriptions.Item>
                  {algoView.activeResolved ? (
                    <Descriptions.Item label="实际指向">
                      <Text code style={{ fontSize: 12 }}>{algoView.activeResolved}</Text>
                    </Descriptions.Item>
                  ) : null}
                  <Descriptions.Item label="版本缓存">
                    <Text code style={{ fontSize: 12 }}>{algoView.versionsRoot}</Text>
                  </Descriptions.Item>
                  <Descriptions.Item label="已安装版本">
                    {algoView.installed.length === 0 ? (
                      <Text type="secondary">
                        暂无平台下发的算法包。请先在「算法接入」上传 IPTS tar.gz，创建任务并执行后会自动下发到本板。
                      </Text>
                    ) : (
                      <Space direction="vertical" size={4} style={{ width: '100%' }}>
                        {algoView.installed.map((item) => {
                          const id = String(item.id ?? '-');
                          const name = item.name ? String(item.name) : '';
                          const fileName =
                            item.package_file_name || item.packageFileName
                              || algoCatalog.find((v) => String(v.id) === id)?.packageFileName
                              || '';
                          const sha = item.sha256 ? String(item.sha256).slice(0, 12) : '';
                          const active = algoView.activeId != null && String(algoView.activeId) === id;
                          return (
                            <div key={id}>
                              <Tag color={active ? 'success' : 'default'} bordered={false}>
                                {active ? '运行中' : '已安装'}
                              </Tag>
                              <Text>
                                {`id=${id}`}
                                {name ? ` · ${name}` : ''}
                                {fileName ? ` · ${fileName}` : ''}
                                {sha ? ` · ${sha}…` : ''}
                              </Text>
                            </div>
                          );
                        })}
                      </Space>
                    )}
                  </Descriptions.Item>
                </Descriptions>
              </>
            )}
          </Card>
          <Card
            title="计算资源"
            loading={sysLoading && !sysinfo}
            extra={
              <Text type="secondary" style={{ fontSize: 12 }}>
                {sysinfo?.collectedAt ? formatDatetime(sysinfo.collectedAt) : '—'} · 10s
              </Text>
            }
          >
            {sysinfo ? (
              <>
                <div style={{ marginBottom: 12 }}>
                  <div style={{ marginBottom: 4 }}>
                    CPU {sysinfo.cpu?.percent ?? 0}% · {sysinfo.cpu?.cores ?? '-'} 核 · load1{' '}
                    {sysinfo.cpu?.load1 ?? '-'}
                  </div>
                  <Progress percent={Math.round(sysinfo.cpu?.percent ?? 0)} size="small" />
                </div>
                <div style={{ marginBottom: 4 }}>
                  内存 {formatBytes(sysinfo.memory?.usedBytes)} / {formatBytes(sysinfo.memory?.totalBytes)}
                </div>
                <Progress
                  percent={memPercent(sysinfo)}
                  size="small"
                  status={memPercent(sysinfo) > 85 ? 'exception' : 'normal'}
                />
              </>
            ) : (
              <Text type="secondary">暂无资源数据</Text>
            )}
          </Card>
        </Col>
      </Row>

      <Card title="其它分区" style={{ marginTop: 16 }} loading={sysLoading && !sysinfo}>
        <Table<BoardDiskMount>
          size="small"
          rowKey="mount"
          pagination={false}
          dataSource={otherDisks}
          columns={diskColumns}
          locale={{ emptyText: '无其它分区' }}
          scroll={{ x: 640 }}
        />
      </Card>

      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={12}>
          <Card title="目录（Bag / Agent）" loading={sysLoading && !sysinfo}>
            <Table<DirRow>
              size="small"
              rowKey="path"
              pagination={false}
              dataSource={sysinfo?.directories || []}
              columns={dirColumns}
              scroll={{ x: 520 }}
            />
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card title="相关进程" loading={sysLoading && !sysinfo}>
            <Table<ProcRow>
              size="small"
              rowKey="pid"
              pagination={false}
              dataSource={sysinfo?.processes || []}
              columns={procColumns}
              locale={{ emptyText: '未发现 hermes / decoder / agent 相关进程' }}
            />
            {sysinfo?.agent && (
              <Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0 }}>
                Agent PID {sysinfo.agent.pid ?? '-'} · one_logsim{' '}
                {sysinfo.agent.scriptPresent ? '存在' : '缺失'}
                {sysinfo.agent.scriptPath ? `（${sysinfo.agent.scriptPath}）` : ''}
              </Paragraph>
            )}
          </Card>
        </Col>
      </Row>

      <Collapse
        style={{ marginTop: 16 }}
        items={[
          {
            key: 'ops',
            label: '运维操作（探测 / 手动触发仿真）',
            children: (
              <Space direction="vertical" size={16} style={{ width: '100%' }}>
                <Card
                  size="small"
                  title="Agent 探测"
                  extra={
                    <Button size="small" onClick={() => void onProbe()} loading={probing}>
                      重新探测
                    </Button>
                  }
                >
                  {!health ? (
                    <Text type="secondary">尚未探测。</Text>
                  ) : (
                    <Descriptions column={1} size="small">
                      <Descriptions.Item label="可达">
                        {health.reachable ? (
                          <Text type="success">是</Text>
                        ) : (
                          <Text type="danger">否</Text>
                        )}
                      </Descriptions.Item>
                      <Descriptions.Item label="探测时间">
                        {formatDatetime(health.probedAt)}
                      </Descriptions.Item>
                      {health.error && (
                        <Descriptions.Item label="错误">
                          <Text type="danger">{health.error}</Text>
                        </Descriptions.Item>
                      )}
                    </Descriptions>
                  )}
                </Card>

                <Card size="small" title="手动触发仿真">
                  <Form form={form} layout="vertical">
                    <Row gutter={16}>
                      <Col xs={24} md={12}>
                        <Form.Item
                          label="输入 Bag 路径"
                          name="fullBagPath"
                          rules={[{ required: true, message: '请输入 Master 本地 bag 路径' }]}
                        >
                          <Input placeholder="/app/ws/rosbag/.../input.db3" />
                        </Form.Item>
                      </Col>
                      <Col xs={12} md={6}>
                        <Form.Item label="Task ID" name="taskId" rules={[{ required: true }]}>
                          <InputNumber style={{ width: '100%' }} min={1} />
                        </Form.Item>
                      </Col>
                      <Col xs={12} md={6}>
                        <Form.Item label="Case ID" name="caseId" rules={[{ required: true }]}>
                          <InputNumber style={{ width: '100%' }} min={1} />
                        </Form.Item>
                      </Col>
                      <Col xs={24} md={8}>
                        <Form.Item label="Save IP" name="saveIp" rules={[{ required: true }]}>
                          <Input placeholder="172.16.4.10" />
                        </Form.Item>
                      </Col>
                      <Col xs={24} md={10}>
                        <Form.Item label="Save Location" name="saveLocation" rules={[{ required: true }]}>
                          <Input placeholder="/home/deepway/logsim_result/..." />
                        </Form.Item>
                      </Col>
                      <Col xs={24} md={6}>
                        <Form.Item label="Record Type" name="recordType" rules={[{ required: true }]}>
                          <Select
                            options={[
                              { value: 'pnc_topic', label: 'pnc_topic' },
                              { value: 'per_topic', label: 'per_topic' },
                              { value: 'all_topic', label: 'all_topic' },
                              { value: 'rviz_topic', label: 'rviz_topic' },
                            ]}
                          />
                        </Form.Item>
                      </Col>
                    </Row>
                    <Button
                      type="primary"
                      onClick={() => void onExecute()}
                      loading={acting}
                      disabled={
                        !board
                        || board.status === 'BUSY'
                        || board.status === 'MAINTENANCE'
                        || board.status === 'OFFLINE'
                      }
                    >
                      下发执行
                    </Button>
                  </Form>
                </Card>
              </Space>
            ),
          },
        ]}
      />

      <Card
        className="table-card"
        title="最近 Cases"
        style={{ marginTop: 16 }}
        extra={<Text type="secondary">master_ip = {board?.masterIp || '-'}</Text>}
      >
        <Table<SimCaseSummary>
          rowKey="id"
          size="middle"
          loading={loading}
          dataSource={cases}
          pagination={false}
          scroll={{ x: 900 }}
          columns={[
            {
              title: 'Task',
              dataIndex: 'taskId',
              width: 90,
              render: (value: number) => (
                <Link to={`/sim/instances?jobId=${value}`}>{value}</Link>
              ),
            },
            { title: 'Case', dataIndex: 'caseId', width: 80 },
            {
              title: 'Bag',
              dataIndex: 'bagName',
              width: 200,
              ellipsis: true,
              render: (value?: string) => <TableEllipsisCell text={value} />,
            },
            {
              title: '状态',
              dataIndex: 'status',
              width: 110,
              render: renderSimStatus,
            },
            {
              title: 'Save Location',
              dataIndex: 'saveLocation',
              ellipsis: true,
              render: (value?: string) => <TableEllipsisCell text={value} />,
            },
            {
              title: '更新时间',
              dataIndex: 'updatedAt',
              width: 150,
              render: (value?: string) => formatDatetime(value),
            },
          ]}
        />
      </Card>
    </div>
  );
}
