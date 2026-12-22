import { ExportOutlined, ReloadOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Col, Progress, Row, Space, Statistic, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useCallback, useEffect, useState } from 'react';
import {
  diskUsedPercent,
  fetchStorageStatus,
  formatStorageBytes,
  type StorageClusterSnapshot,
  type StorageConsoleLink,
  type StorageNodeStatus,
} from '../../api/storage';
import PageBreadcrumb from '../../components/PageBreadcrumb';

const { Text } = Typography;

function healthMeta(health?: string) {
  switch ((health || '').toUpperCase()) {
    case 'HEALTHY':
      return { color: 'success' as const, label: '健康' };
    case 'DEGRADED':
      return { color: 'warning' as const, label: '降级' };
    default:
      return { color: 'error' as const, label: '离线' };
  }
}

export default function StoragePage() {
  const [status, setStatus] = useState<StorageClusterSnapshot | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setStatus(await fetchStorageStatus());
    } catch {
      setStatus(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const health = healthMeta(status?.health);
  const diskPercent = diskUsedPercent(status?.diskUsedBytes ?? 0, status?.diskTotalBytes ?? 0);
  const volumePercent = diskUsedPercent(status?.volumeUsed ?? 0, status?.volumeMax ?? 0);

  const nodeColumns: ColumnsType<StorageNodeStatus> = [
    {
      title: '节点',
      dataIndex: 'publicUrl',
      render: (value: string, record) => (
        <div>
          <div>{value || record.internalUrl || '-'}</div>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {[record.dataCenter, record.rack].filter(Boolean).join(' / ') || '—'}
          </Text>
        </div>
      ),
    },
    {
      title: '磁盘',
      render: (_, record) => (
        <div>
          <div>
            {formatStorageBytes(record.diskUsedBytes)} / {formatStorageBytes(record.diskTotalBytes)}
          </div>
          <Progress
            percent={diskUsedPercent(record.diskUsedBytes, record.diskTotalBytes)}
            size="small"
            status={record.diskTotalBytes ? 'normal' : 'exception'}
          />
        </div>
      ),
    },
    {
      title: 'Volume',
      width: 140,
      render: (_, record) => `${record.volumes} / ${record.volumeMax}`,
    },
    {
      title: '对象数据',
      width: 140,
      render: (_, record) => formatStorageBytes(record.objectBytes),
    },
    {
      title: '文件数',
      width: 100,
      dataIndex: 'fileCount',
    },
  ];

  const consoleColumns: ColumnsType<StorageConsoleLink> = [
    { title: '控制台', dataIndex: 'name', width: 140 },
    {
      title: '说明',
      dataIndex: 'description',
      render: (value?: string) => value || '-',
    },
    {
      title: '地址',
      dataIndex: 'url',
      ellipsis: true,
    },
    {
      title: '操作',
      width: 100,
      render: (_, record) => (
        <a href={record.url} target="_blank" rel="noreferrer">
          打开 <ExportOutlined />
        </a>
      ),
    },
  ];

  return (
    <div className="page-stack">
      <PageBreadcrumb items={[{ title: '数据资产' }, { title: '存储服务' }]} />
      <div className="page-header">
        <div>
          <div className="page-title" style={{ marginBottom: 0 }}>
            存储服务
          </div>
          <span style={{ color: '#86909c', fontSize: 14 }}>
            仿真 Seaweed（BOS 预热目标）。S3 与后续 NFS 使用同一 bucket/key。
          </span>
        </div>
        <Space>
          {status?.health && (
            <Tag color={health.color} bordered={false}>
              {health.label}
            </Tag>
          )}
          <Button icon={<ReloadOutlined />} onClick={() => void load()} loading={loading}>
            刷新
          </Button>
        </Space>
      </div>

      {status?.error && (
        <Alert type="error" showIcon message="无法连接存储集群" description={status.error} />
      )}

      <Row gutter={16}>
        <Col xs={24} md={8}>
          <Card loading={loading}>
            <Statistic
              title="磁盘占用"
              value={formatStorageBytes(status?.diskUsedBytes)}
              suffix={<Text type="secondary">/ {formatStorageBytes(status?.diskTotalBytes)}</Text>}
            />
            <Progress percent={diskPercent} style={{ marginTop: 12 }} />
          </Card>
        </Col>
        <Col xs={24} md={8}>
          <Card loading={loading}>
            <Statistic title="已预热对象" value={formatStorageBytes(status?.objectBytes)} />
            <Text type="secondary">文件 {status?.fileCount ?? 0} 个</Text>
          </Card>
        </Col>
        <Col xs={24} md={8}>
          <Card loading={loading}>
            <Statistic
              title="Volume 槽位"
              value={`${status?.volumeUsed ?? 0} / ${status?.volumeMax ?? 0}`}
            />
            <Progress percent={volumePercent} style={{ marginTop: 12 }} />
          </Card>
        </Col>
      </Row>

      <Card title="跳转链接" extra={status?.version ? <Text type="secondary">{status.version}</Text> : null}>
        <Table<StorageConsoleLink>
          rowKey={(row) => row.url}
          size="middle"
          pagination={false}
          loading={loading}
          columns={consoleColumns}
          dataSource={status?.consoles ?? []}
          locale={{ emptyText: '未配置控制台地址' }}
        />
      </Card>

      <Card title="数据节点">
        <Table<StorageNodeStatus>
          rowKey={(row) => row.publicUrl || row.internalUrl || row.rack || 'node'}
          size="middle"
          pagination={false}
          loading={loading}
          columns={nodeColumns}
          dataSource={status?.nodes ?? []}
        />
      </Card>
    </div>
  );
}
