import { ExportOutlined } from '@ant-design/icons';
import { Progress, Space, Typography } from 'antd';
import type { MouseEvent } from 'react';
import OnnxStatusBadge from '../OnnxStatusBadge';
import type { CompareLaneStatus, ReplayCase } from '../../types/onnxReplay';
import { boardProgressPercent } from '../../utils/hbmReplayDisplay';
import { buildPipelineInstanceUrl } from '../../utils/pipelineLinks';

const { Text } = Typography;

const LANE_TEXT: Record<CompareLaneStatus, string> = {
  PENDING: '待调度',
  RUNNING: '进行中',
  READY: '就绪',
  WAITING: '等待齐套',
  SUBMITTED: '已提交',
  SUCCEEDED: '成功',
  FAILED: '失败',
  SKIPPED: '已跳过',
  CANCELLED: '已取消',
};

const BOARD_STAGE: Record<string, string> = {
  PENDING: '待调度',
  PREFETCHING: '拉取数据',
  RUNNING: '板卡执行中',
  UPLOADING_SIM: '回传产物',
  VIZ_CONVERT: '可视化转换',
  EVALUATING: '板卡评测中',
  UPLOADING_EVAL: '回传评测',
  SUCCEEDED: '板卡完成，整理产物',
  FAILED: '板卡失败',
  POST_FAILED: '回传失败',
  CANCELED: '已取消',
};

const PREFETCH_STEP: Record<string, string> = {
  QUEUED: '排队准备板卡数据',
  ALGO: '准备算法包',
  HBM: '下发 HBM 模型',
  BAG: '拉取 ebag 到板卡',
  UDF_PIPELINE: '等待 UDF 切包流水线',
  UDF: '从 BOS 拉取 UDF 并下发到板卡',
  READY: '板卡数据就绪',
  RETRY: '重试拉取',
  WATCHDOG_RETRY: '超时重试',
};

function pipelineHref(instanceId?: string | null): string | null {
  const id = instanceId?.trim();
  if (!id || id.startsWith('mock-')) {
    return null;
  }
  return buildPipelineInstanceUrl(id);
}

function boardStageLabel(record: ReplayCase) {
  const simStatus = record.hbmBoard?.simStatus;
  if (record.hbmStatus === 'READY' || record.hbmStatus === 'SUCCEEDED') {
    return '产物就绪';
  }
  const step = record.hbmBoard?.prefetchStep;
  if (
    step &&
    PREFETCH_STEP[step] &&
    (!simStatus || simStatus === 'PENDING' || simStatus === 'PREFETCHING')
  ) {
    return PREFETCH_STEP[step];
  }
  if (simStatus && BOARD_STAGE[simStatus]) {
    return BOARD_STAGE[simStatus];
  }
  return LANE_TEXT[record.hbmStatus ?? 'PENDING'];
}

export function hbmLaneBadge(status?: CompareLaneStatus | null) {
  if (!status) return <Text type="secondary">-</Text>;
  const tone =
    status === 'SUCCEEDED' || status === 'READY'
      ? 'success'
      : status === 'FAILED' || status === 'CANCELLED'
        ? 'danger'
        : status === 'SKIPPED'
          ? 'warning'
          : status === 'RUNNING' || status === 'SUBMITTED'
            ? 'running'
            : 'muted';
  return <OnnxStatusBadge text={LANE_TEXT[status]} tone={tone} />;
}

export default function HbmBoardProgressCell({ record }: { record: ReplayCase }) {
  const percent = boardProgressPercent(record);
  const failed =
    record.hbmStatus === 'FAILED' ||
    record.hbmBoard?.simStatus === 'FAILED' ||
    record.hbmBoard?.simStatus === 'POST_FAILED';
  const done = record.hbmStatus === 'READY' || record.hbmStatus === 'SUCCEEDED';
  const cancelled =
    record.hbmStatus === 'CANCELLED' || record.hbmBoard?.simStatus === 'CANCELED';
  const ip = record.hbmBoard?.masterIp;
  const instanceId = record.udfPipelineInstanceId?.trim();
  const href = pipelineHref(instanceId);
  const waitingUdfPipeline = record.hbmBoard?.prefetchStep === 'UDF_PIPELINE';
  const stageLabel = boardStageLabel(record);
  return (
    <Space direction="vertical" size={2} style={{ width: '100%' }}>
      <Progress
        percent={percent}
        size="small"
        status={failed ? 'exception' : done ? 'success' : cancelled ? 'normal' : 'active'}
        format={() => `${percent}%`}
      />
      {href && waitingUdfPipeline ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          title={`打开切包流水线 ${instanceId}`}
          onClick={(event: MouseEvent) => event.stopPropagation()}
        >
          <Space size={4}>
            <span>{stageLabel}</span>
            <ExportOutlined />
          </Space>
        </a>
      ) : (
        <Text type={failed ? 'danger' : 'secondary'}>{stageLabel}</Text>
      )}
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          title="打开切包流水线实例"
          onClick={(event: MouseEvent) => event.stopPropagation()}
        >
          <Space size={4}>
            <span>切包流水线 {instanceId}</span>
            <ExportOutlined />
          </Space>
        </a>
      ) : null}
      {record.hbmSimTaskId != null ? (
        <Text type="secondary">影子任务 #{record.hbmSimTaskId}</Text>
      ) : null}
      {ip ? <Text type="secondary">板卡 {ip}</Text> : null}
      {done || failed || cancelled ? hbmLaneBadge(record.hbmStatus) : null}
    </Space>
  );
}
