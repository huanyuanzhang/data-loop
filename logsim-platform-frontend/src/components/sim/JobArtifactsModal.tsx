import { DownloadOutlined, FileTextOutlined, InboxOutlined, PlayCircleOutlined } from '@ant-design/icons';
import { Alert, Button, Empty, Modal, Space, Spin, Table, Tag, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { buildSimArtifactDownloadUrl, fetchJobArtifacts } from '../../api/sim';
import type { SimCaseArtifactSummary, SimStatus } from '../../types';
import { buildPipelineInstanceUrl } from '../../utils/pipelineLinks';

const { Text } = Typography;

interface JobArtifactsModalProps {
  open: boolean;
  jobId: string;
  jobName: string;
  status: SimStatus;
  onClose: () => void;
}

interface ArtifactRow {
  key: string;
  caseId: number;
  kind: 'bag' | 'log' | 'mcap';
  label: string;
  fileName: string;
  uri: string;
  viewerUrl?: string;
  archived: boolean;
  unavailableReason?: string;
}

function buildRows(items: SimCaseArtifactSummary[]): ArtifactRow[] {
  const rows: ArtifactRow[] = [];
  for (const item of items) {
    if (item.archived) {
      rows.push({
        key: `${item.casePk}-archived`,
        caseId: item.caseId,
        kind: 'bag',
        label: '已归档',
        fileName: '-',
        uri: '',
        archived: true,
        unavailableReason: '产物已归档清理',
      });
      continue;
    }
    if (!item.resultBosUri) {
      rows.push({
        key: `${item.casePk}-pending`,
        caseId: item.caseId,
        kind: 'bag',
        label: '上传中',
        fileName: '-',
        uri: '',
        archived: false,
        unavailableReason: '结果尚未上传到 BOS',
      });
      continue;
    }
    if (item.bagUri) {
      const fileName = item.bagUri.split('/').pop() || 'result.ebag';
      rows.push({
        key: `${item.casePk}-bag`,
        caseId: item.caseId,
        kind: 'bag',
        label: 'Bag',
        fileName,
        uri: item.bagUri,
        archived: false,
      });
    }
    if (item.mcapUri) {
      const fileName = item.mcapUri.split('/').pop() || 'result.mcap';
      rows.push({
        key: `${item.casePk}-mcap`,
        caseId: item.caseId,
        kind: 'mcap',
        label: 'MCAP',
        fileName,
        uri: item.mcapUri,
        viewerUrl: item.viewerUrl ?? undefined,
        archived: false,
      });
    } else if (item.pipelineInstanceId) {
      const pipelineUrl = buildPipelineInstanceUrl(item.pipelineInstanceId);
      rows.push({
        key: `${item.casePk}-viz`,
        caseId: item.caseId,
        kind: 'mcap',
        label: '转可视化',
        fileName: item.pipelineInstanceId,
        uri: pipelineUrl || '',
        archived: false,
        unavailableReason: pipelineUrl ? undefined : '已提交转可视化，等待 MCAP',
      });
    }
    for (const log of item.logUris ?? []) {
      rows.push({
        key: `${item.casePk}-log-${log.uri}`,
        caseId: item.caseId,
        kind: 'log',
        label: '日志',
        fileName: log.name,
        uri: log.uri,
        archived: false,
      });
    }
    if (
      !item.bagUri &&
      !item.mcapUri &&
      !item.pipelineInstanceId &&
      (item.logUris?.length ?? 0) === 0
    ) {
      rows.push({
        key: `${item.casePk}-empty`,
        caseId: item.caseId,
        kind: 'bag',
        label: '暂无',
        fileName: '-',
        uri: '',
        archived: false,
        unavailableReason: 'BOS 目录中未找到 bag / MCAP / 日志',
      });
    }
  }
  return rows;
}

export default function JobArtifactsModal({
  open,
  jobId,
  jobName,
  status,
  onClose,
}: JobArtifactsModalProps) {
  const [loading, setLoading] = useState(false);
  const [, setError] = useState<string | null>(null);
  const [items, setItems] = useState<SimCaseArtifactSummary[]>([]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchJobArtifacts(jobId)
      .then((data) => {
        if (!cancelled) setItems(data);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : '加载失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, jobId]);

  const rows = buildRows(items);
  const uploadingHint = status === 'SUCCEEDED' || status === 'RUNNING';

  return (
    <Modal
      title="下载仿真产物"
      open={open}
      onCancel={onClose}
      footer={[
        <Button key="close" onClick={onClose}>
          关闭
        </Button>,
      ]}
      width={720}
      destroyOnClose
    >
      <div className="sim-artifacts-modal">
        <div className="sim-artifacts-modal-meta">
          <div>
            <Text type="secondary">任务</Text>
            <div className="sim-artifacts-modal-job">{jobName}</div>
          </div>
          <Tag bordered={false}>{status}</Tag>
        </div>
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message="Bag/日志走 BOS 预签名下载；若目录中有 .mcap，可打开 traffic-viewer 播放。"
        />
        {loading ? (
          <div className="sim-artifacts-modal-loading">
            <Spin />
          </div>
        ) : rows.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={uploadingHint ? '暂无产物，可能仍在上传' : '暂无可用产物'}
          />
        ) : (
          <Table<ArtifactRow>
            size="small"
            rowKey="key"
            pagination={false}
            dataSource={rows}
            columns={[
              {
                title: 'Case',
                dataIndex: 'caseId',
                width: 72,
                render: (caseId: number) => (
                  <Tag color="blue" bordered={false}>
                    #{caseId}
                  </Tag>
                ),
              },
              {
                title: '类型',
                dataIndex: 'kind',
                width: 88,
                render: (kind: ArtifactRow['kind'], record) =>
                  record.unavailableReason ? (
                    <Text type="secondary">{record.label}</Text>
                  ) : (
                    <span className="sim-artifacts-kind">
                      {kind === 'bag' ? (
                        <InboxOutlined />
                      ) : kind === 'mcap' ? (
                        <PlayCircleOutlined />
                      ) : (
                        <FileTextOutlined />
                      )}
                      {record.label}
                    </span>
                  ),
              },
              {
                title: '文件名',
                dataIndex: 'fileName',
                ellipsis: true,
                render: (name: string, record) =>
                  record.unavailableReason ? (
                    <Text type="secondary">{record.unavailableReason}</Text>
                  ) : (
                    <Text code>{name}</Text>
                  ),
              },
              {
                title: '操作',
                key: 'action',
                width: 160,
                render: (_: unknown, record) => {
                  if (!record.uri) {
                    return <Text type="secondary">-</Text>;
                  }
                  const isHttp = /^https?:\/\//i.test(record.uri);
                  return (
                    <Space size={0}>
                      {record.viewerUrl ? (
                        <Button
                          type="link"
                          size="small"
                          icon={<PlayCircleOutlined />}
                          href={record.viewerUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          播放
                        </Button>
                      ) : null}
                      <Button
                        type="link"
                        size="small"
                        icon={isHttp ? undefined : <DownloadOutlined />}
                        href={isHttp ? record.uri : buildSimArtifactDownloadUrl(record.uri)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {isHttp ? '查看流水' : '下载'}
                      </Button>
                    </Space>
                  );
                },
              },
            ]}
          />
        )}
      </div>
    </Modal>
  );
}
