import { Progress, Tag, Tooltip } from 'antd';
import { formatPreheatBytes, isPreheatActive, type PreheatProgress } from '../api/preheat';

const JOB_META: Record<string, { color: string; label: string }> = {
  PENDING: { color: 'default', label: '排队中' },
  RUNNING: { color: 'processing', label: '同步中' },
  SUCCEEDED: { color: 'success', label: '已预热' },
  FAILED: { color: 'error', label: '失败' },
  PARTIAL: { color: 'warning', label: '部分失败' },
  CANCELLED: { color: 'warning', label: '已取消' },
  SKIPPED: { color: 'default', label: '已跳过' },
};

const BAG_META: Record<string, { color: string; label: string }> = {
  READY: { color: 'success', label: '已预热' },
  SUCCEEDED: { color: 'success', label: '已预热' },
  FAILED: { color: 'error', label: '失败' },
  PENDING: { color: 'default', label: '排队中' },
  RUNNING: { color: 'processing', label: '同步中' },
};

function progressStatus(status?: string) {
  if (status === 'FAILED') return 'exception' as const;
  if (status === 'SUCCEEDED' || status === 'READY') return 'success' as const;
  if (isPreheatActive(status)) return 'active' as const;
  return 'normal' as const;
}

export function PreheatJobStatusCell({
  preheat,
  emptyText = '未预热',
}: {
  preheat?: PreheatProgress | null;
  emptyText?: string;
}) {
  if (!preheat) {
    return <Tag bordered={false}>{emptyText}</Tag>;
  }
  const meta = JOB_META[preheat.status] ?? { color: 'default', label: preheat.status };
  const copied = formatPreheatBytes(preheat.bytesCopied);
  const counts = `${preheat.done + preheat.skipped}/${preheat.total}`;
  const tip = [
    `${meta.label} ${counts}`,
    preheat.failed ? `失败 ${preheat.failed}` : '',
    copied ? `已拷贝 ${copied}` : '',
    preheat.error,
  ]
    .filter(Boolean)
    .join(' · ');

  if (isPreheatActive(preheat.status) || preheat.status === 'PARTIAL') {
    return (
      <Tooltip title={tip}>
        <div style={{ minWidth: 132 }}>
          <div style={{ marginBottom: 2 }}>
            <Tag color={meta.color} bordered={false}>
              {meta.label}
            </Tag>
          </div>
          <Progress
            percent={preheat.percent}
            size="small"
            status={progressStatus(preheat.status)}
            format={() => counts}
          />
        </div>
      </Tooltip>
    );
  }

  return (
    <Tooltip title={tip}>
      <Tag color={meta.color} bordered={false}>
        {meta.label}
        {preheat.total > 0 ? ` ${counts}` : ''}
      </Tag>
    </Tooltip>
  );
}

export function PreheatBagStatusCell({
  status,
  bytes,
}: {
  status?: string | null;
  bytes?: number | null;
}) {
  if (!status) {
    return <Tag bordered={false}>未预热</Tag>;
  }
  const meta = BAG_META[status] ?? { color: 'default', label: status };
  const size = formatPreheatBytes(bytes);
  return (
    <Tooltip title={size ? `${meta.label} · ${size}` : meta.label}>
      <Tag color={meta.color} bordered={false}>
        {meta.label}
      </Tag>
    </Tooltip>
  );
}
