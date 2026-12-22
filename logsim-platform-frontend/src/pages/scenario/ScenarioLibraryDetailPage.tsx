import { ArrowLeftOutlined, CloudSyncOutlined } from '@ant-design/icons';
import { Alert, App, Button, Card, Modal, Progress, Space, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  fetchLatestPreheat,
  formatPreheatBytes,
  isPreheatActive,
  submitLibraryPreheat,
  type PreheatProgress,
} from '../../api/preheat';
import {
  fetchScenarioLibrary,
  fetchScenarioLibraryBags,
  removeBagFromScenarioLibrary,
  removeBagsFromScenarioLibrary,
  type ScenarioLibrarySet,
} from '../../api/scenarioLibrary';
import BagEvalConfigModal from '../../components/eval/BagEvalConfigModal';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import { PreheatBagStatusCell } from '../../components/PreheatStatusCell';
import PingCodeLink from '../../components/PingCodeLink';
import TableEllipsisCell from '../../components/TableEllipsisCell';
import { SCENARIO_LIBRARY_PATH, buildDataLogsPath } from '../../constants/dataAssets';
import { usePageQuery } from '../../hooks/usePageQuery';
import type { ScenarioRecord } from '../../types';

export default function ScenarioLibraryDetailPage() {
  const { libraryId = '' } = useParams();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [library, setLibrary] = useState<ScenarioLibrarySet | null>(null);
  const [preheat, setPreheat] = useState<PreheatProgress | null>(null);
  const [preheating, setPreheating] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [evalBag, setEvalBag] = useState<ScenarioRecord | null>(null);

  const loader = useCallback(
    (page: number, pageSize: number) => fetchScenarioLibraryBags(libraryId, { page, pageSize }),
    [libraryId],
  );
  const { records, total, page, pageSize, loading, setPage, setPageSize, reload } =
    usePageQuery<ScenarioRecord>(loader, [libraryId]);

  const refreshLibrary = useCallback(async () => {
    if (!libraryId) return;
    try {
      const next = await fetchScenarioLibrary(libraryId);
      setLibrary(next);
      setPreheat(next.preheat ?? null);
    } catch {
      setLibrary(null);
    }
  }, [libraryId]);

  useEffect(() => {
    void refreshLibrary();
  }, [refreshLibrary]);

  useEffect(() => {
    if (!libraryId || !isPreheatActive(preheat?.status)) return undefined;
    const poll = async () => {
      try {
        const latest = await fetchLatestPreheat({ librarySetId: Number(libraryId) });
        setPreheat(latest);
        await reload({ quiet: true });
      } catch {
        /* keep last snapshot */
      }
    };
    const timer = window.setInterval(() => {
      void poll();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [libraryId, preheat?.status, reload]);

  useEffect(() => {
    setSelectedKeys([]);
  }, [libraryId]);

  const handleRemove = (bag: ScenarioRecord) => {
    if (!libraryId) return;
    Modal.confirm({
      title: '移出 bag',
      content: `确认从场景库移出「${bag.name}」？不会删除 bag 本身。`,
      okType: 'danger',
      onOk: async () => {
        await removeBagFromScenarioLibrary(libraryId, bag.id);
        message.success('已从场景库移出');
        setSelectedKeys((keys) => keys.filter((key) => key !== bag.id));
        await reload();
      },
    });
  };

  const handlePreheat = async () => {
    if (!libraryId) return;
    setPreheating(true);
    try {
      const result = await submitLibraryPreheat(Number(libraryId));
      message.success(`已提交预热任务 #${result.jobId}`);
      const latest = await fetchLatestPreheat({ librarySetId: Number(libraryId) });
      setPreheat(latest);
    } catch (e) {
      message.error(e instanceof Error ? e.message : '预热失败');
    } finally {
      setPreheating(false);
    }
  };

  const handleBatchRemove = () => {
    if (!libraryId || selectedKeys.length === 0) return;
    Modal.confirm({
      title: '批量移出',
      content: `确认从场景库移出已选的 ${selectedKeys.length} 个 bag？不会删除 bag 本身。`,
      okType: 'danger',
      okText: '移出',
      onOk: async () => {
        await removeBagsFromScenarioLibrary(libraryId, selectedKeys);
        message.success(`已移出 ${selectedKeys.length} 个 bag`);
        setSelectedKeys([]);
        await reload();
      },
    });
  };

  const columns: ColumnsType<ScenarioRecord> = [
    {
      title: 'ID',
      dataIndex: 'id',
      width: 80,
      align: 'center',
    },
    { title: '数据编号', dataIndex: 'dataId', width: 200, ellipsis: true },
    {
      title: 'PingCode ID',
      dataIndex: 'pingcodeNumber',
      width: 140,
      render: (value?: string) => <PingCodeLink issueId={value} />,
    },
    {
      title: '场景名称',
      dataIndex: 'name',
      ellipsis: true,
      render: (name: string, record) => (
        <Link to={buildDataLogsPath({ scenarioId: record.id, name: record.name })}>{name}</Link>
      ),
    },
    { title: '车辆ID', dataIndex: 'carId', width: 120 },
    {
      title: '来源',
      dataIndex: 'source',
      ellipsis: true,
      render: (value?: string) => <TableEllipsisCell text={value} />,
    },
    {
      title: '标签',
      dataIndex: 'tags',
      render: (tags: string[]) => tags.map((t) => <Tag key={t}>{t}</Tag>),
    },
    {
      title: '预热',
      dataIndex: 'preheatStatus',
      width: 110,
      render: (_, record) => (
        <PreheatBagStatusCell status={record.preheatStatus} bytes={record.preheatBytes} />
      ),
    },
    {
      title: '操作',
      width: 180,
      render: (_, record) => (
        <Space size={12} wrap={false}>
          <span className="op-link" onClick={() => setEvalBag(record)}>
            评价项配置
          </span>
          <span className="op-link danger" onClick={() => handleRemove(record)}>
            移出
          </span>
        </Space>
      ),
    },
  ];

  return (
    <div className="page-stack">
      <PageBreadcrumb
        items={[
          { title: '数据资产' },
          { title: '场景库', path: SCENARIO_LIBRARY_PATH },
          { title: library?.name || libraryId },
        ]}
      />
      <div className="page-header">
        <div>
          <Button
            type="link"
            icon={<ArrowLeftOutlined />}
            style={{ padding: 0, marginBottom: 4 }}
            onClick={() => navigate(SCENARIO_LIBRARY_PATH)}
          >
            返回场景库
          </Button>
          <div className="page-title" style={{ marginBottom: 0 }}>
            {library?.name || '场景库详情'}
          </div>
          {library?.description && (
            <span style={{ color: '#86909c', fontSize: 14 }}>{library.description}</span>
          )}
        </div>
        <Space>
          <Button
            icon={<CloudSyncOutlined />}
            loading={preheating}
            disabled={isPreheatActive(preheat?.status)}
            onClick={() => void handlePreheat()}
          >
            预热到仿真存储
          </Button>
          <Button danger disabled={selectedKeys.length === 0} onClick={handleBatchRemove}>
            批量移出{selectedKeys.length > 0 ? ` (${selectedKeys.length})` : ''}
          </Button>
          <Button
            onClick={() => {
              void refreshLibrary();
              void reload();
            }}
            loading={loading}
          >
            刷新
          </Button>
        </Space>
      </div>

      {preheat && (
        <Alert
          showIcon
          type={
            preheat.status === 'FAILED'
              ? 'error'
              : preheat.status === 'PARTIAL'
                ? 'warning'
                : isPreheatActive(preheat.status)
                  ? 'info'
                  : 'success'
          }
          message={`数据预热 ${preheat.done + preheat.skipped}/${preheat.total} · ${preheat.percent}%`}
          description={
            <div>
              {isPreheatActive(preheat.status) || preheat.status === 'PARTIAL' ? (
                <Progress
                  percent={preheat.percent}
                  status={preheat.status === 'FAILED' ? 'exception' : 'active'}
                  style={{ maxWidth: 480, marginBottom: 8 }}
                />
              ) : null}
              <span style={{ color: '#86909c' }}>
                {preheat.failed ? `失败 ${preheat.failed} · ` : ''}
                {preheat.bytesCopied ? `已拷贝 ${formatPreheatBytes(preheat.bytesCopied)} · ` : ''}
                {preheat.error || 'BOS → 仿真 Seaweed，路径与后续 NFS 一致'}
              </span>
            </div>
          }
        />
      )}

      <Card className="table-card" title={`共 ${total} 个 bag`}>
        <Table<ScenarioRecord>
          rowKey="id"
          loading={loading}
          columns={columns}
          dataSource={records}
          rowSelection={{
            selectedRowKeys: selectedKeys,
            preserveSelectedRowKeys: true,
            onChange: (keys) => setSelectedKeys(keys.map(String)),
          }}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            pageSizeOptions: [10, 20, 50, 100],
            showTotal: (t) => `共 ${t} 条`,
            onChange: (nextPage, nextPageSize) => {
              setPage(nextPage);
              setPageSize(nextPageSize);
            },
          }}
        />
      </Card>

      <BagEvalConfigModal
        open={Boolean(evalBag)}
        bagId={evalBag?.id}
        bagTitle={evalBag?.pingcodeNumber || evalBag?.name || evalBag?.dataId}
        onClose={() => setEvalBag(null)}
      />
    </div>
  );
}
