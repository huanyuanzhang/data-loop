import { Drawer, Empty, Spin, Tag, Timeline, Typography } from 'antd';
import { useEffect, useState } from 'react';
import {
  fetchSimCaseDispatchLog,
  type SimCaseDispatchLog,
  type SimCaseDispatchLogEvent,
} from '../../api/sim';
import { formatDatetime } from '../TableEllipsisCell';

function statusColor(status?: string | null) {
  switch (status) {
    case 'OK':
      return 'success';
    case 'FAIL':
      return 'error';
    case 'SKIP':
      return 'default';
    default:
      return 'processing';
  }
}

function statusLabel(status?: string | null) {
  switch (status) {
    case 'OK':
      return '完成';
    case 'FAIL':
      return '失败';
    case 'SKIP':
      return '跳过';
    default:
      return '待记录';
  }
}

function prettyDetail(detail?: string | null) {
  if (!detail) return '';
  try {
    return JSON.stringify(JSON.parse(detail), null, 2);
  } catch {
    return detail;
  }
}

function EventBody({ event }: { event: SimCaseDispatchLogEvent }) {
  const detail = prettyDetail(event.detail);
  const showDetail = Boolean(detail) && detail !== event.summary;
  return (
    <div className="sim-dispatch-log-event">
      <div className="sim-dispatch-log-event__head">
        <span className="sim-dispatch-log-event__title">{event.title}</span>
        <Tag color={statusColor(event.status)} bordered={false}>
          {statusLabel(event.status)}
        </Tag>
        {event.source === 'reconstructed' ? (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            历史回填
          </Typography.Text>
        ) : null}
      </div>
      <div className="sim-dispatch-log-event__summary">{event.summary || '-'}</div>
      {event.occurredAt ? (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {formatDatetime(event.occurredAt)}
        </Typography.Text>
      ) : null}
      {showDetail ? <pre className="sim-dispatch-log-event__detail">{detail}</pre> : null}
    </div>
  );
}

interface SimCaseDispatchLogDrawerProps {
  casePk?: string | number | null;
  caseLabel?: string;
  open: boolean;
  onClose: () => void;
}

export default function SimCaseDispatchLogDrawer({
  casePk,
  caseLabel,
  open,
  onClose,
}: SimCaseDispatchLogDrawerProps) {
  const [loading, setLoading] = useState(false);
  const [log, setLog] = useState<SimCaseDispatchLog | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || casePk == null) {
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchSimCaseDispatchLog(casePk)
      .then((data) => {
        if (!cancelled) setLog(data);
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setLog(null);
          setError(e instanceof Error ? e.message : '加载失败');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, casePk]);

  return (
    <Drawer
      title={caseLabel ? `整体调度日志 · ${caseLabel}` : '整体调度日志'}
      width={560}
      open={open}
      onClose={onClose}
      destroyOnClose
    >
      <Spin spinning={loading}>
        {error ? (
          <Empty description={error} />
        ) : !log ? (
          <Empty description="暂无调度日志" />
        ) : (
          <>
            {log.reconstructed ? (
              <Typography.Paragraph type="secondary" style={{ marginTop: 0 }}>
                该 case 部分步骤没有实时落库，已用任务/评测结果回填。新跑的 case 会记录下载耗时、解压和 finish 返回值。
              </Typography.Paragraph>
            ) : null}
            <Timeline
              items={(log.events ?? []).map((event) => ({
                color:
                  event.status === 'FAIL' ? 'red' : event.status === 'OK' ? 'green' : 'gray',
                children: <EventBody event={event} />,
              }))}
            />
          </>
        )}
      </Spin>
    </Drawer>
  );
}
