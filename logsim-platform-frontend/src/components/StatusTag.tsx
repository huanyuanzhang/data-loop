import { Tag } from 'antd';
import type { BoardStatus, SimStatus } from '../types';

const statusMeta: Record<SimStatus, { color: string; label: string; dot: string }> = {
  PENDING: { color: 'default', label: '排队中', dot: 'gray' },
  PREFETCHING: { color: 'processing', label: '预取中', dot: 'blue' },
  RUNNING: { color: 'processing', label: '运行中', dot: 'blue' },
  UPLOADING_SIM: { color: 'processing', label: '上传仿真结果', dot: 'blue' },
  VIZ_CONVERT: { color: 'processing', label: '转可视化', dot: 'blue' },
  EVALUATING: { color: 'processing', label: '评测中', dot: 'blue' },
  UPLOADING_EVAL: { color: 'processing', label: '上传评测结果', dot: 'blue' },
  SUCCEEDED: { color: 'success', label: '成功', dot: 'green' },
  FAILED: { color: 'error', label: '失败', dot: 'red' },
  POST_FAILED: { color: 'error', label: '后处理失败', dot: 'red' },
  CANCELED: { color: 'warning', label: '取消', dot: 'yellow' },
};

export function renderSimStatus(status: SimStatus) {
  const meta = statusMeta[status] ?? { color: 'default', label: status || '未知', dot: 'gray' };
  return (
    <span>
      <span className={`status-dot ${meta.dot}`} />
      <Tag color={meta.color} bordered={false}>
        {meta.label}
      </Tag>
    </span>
  );
}

/** Case-row run status: SUCCEEDED is "finished", not "eval passed". */
export function renderCaseRunStatus(status: SimStatus, result?: string | null) {
  if (status !== 'SUCCEEDED') {
    return renderSimStatus(status);
  }
  const evalFailed = (result ?? '').toUpperCase() === 'FAIL';
  const label = evalFailed ? '已完成' : '成功';
  return (
    <span>
      <span className="status-dot green" />
      <Tag color="success" bordered={false}>
        {label}
      </Tag>
    </span>
  );
}

export function renderHealthStatus(health: 'HEALTHY' | 'DEGRADED' | 'OFFLINE') {
  const map = {
    HEALTHY: { color: 'success', label: '健康', dot: 'green' },
    DEGRADED: { color: 'warning', label: '降级', dot: 'yellow' },
    OFFLINE: { color: 'error', label: '离线', dot: 'red' },
  };
  const meta = map[health];
  return (
    <span>
      <span className={`status-dot ${meta.dot}`} />
      <Tag color={meta.color} bordered={false}>
        {meta.label}
      </Tag>
    </span>
  );
}

export function renderBoardStatus(status: BoardStatus) {
  const map: Record<BoardStatus, { color: string; label: string; dot: string }> = {
    IDLE: { color: 'success', label: '空闲', dot: 'green' },
    BUSY: { color: 'processing', label: '忙碌', dot: 'blue' },
    OFFLINE: { color: 'error', label: '离线', dot: 'red' },
    MAINTENANCE: { color: 'warning', label: '维护', dot: 'yellow' },
  };
  const meta = map[status] ?? { color: 'default', label: status, dot: 'gray' };
  return (
    <span>
      <span className={`status-dot ${meta.dot}`} />
      <Tag color={meta.color} bordered={false}>
        {meta.label}
      </Tag>
    </span>
  );
}

export type IngestStatus =
  | 'SYNCED'
  | 'SYNCING'
  | 'FAILED'
  | 'IMPORTED_FROM_SLICE'
  | string;

export function renderIngestStatus(status: IngestStatus) {
  const map: Record<string, { color: string; label: string }> = {
    SYNCED: { color: 'success', label: '已同步' },
    SYNCING: { color: 'processing', label: '同步中' },
    FAILED: { color: 'error', label: '失败' },
    IMPORTED_FROM_SLICE: { color: 'success', label: '切片导入' },
  };
  const meta = map[status] ?? { color: 'default', label: status || '未知' };
  return (
    <Tag color={meta.color} bordered={false}>
      {meta.label}
    </Tag>
  );
}
