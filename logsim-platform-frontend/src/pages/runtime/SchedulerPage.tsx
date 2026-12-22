import { ReloadOutlined } from '@ant-design/icons';
import { Alert, Button, Empty, Segmented, Space, Spin, Tag, Typography } from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import PageBreadcrumb from '../../components/PageBreadcrumb';
import BoardRuntimeTabs from '../../components/runtime/BoardRuntimeTabs';
import { formatRelativeTime } from '../../components/TableEllipsisCell';
import { fetchSchedulerSnapshot, type SchedulerBoardLane, type SchedulerCaseRef } from '../../api/runtime';
import SimCaseDispatchLogDrawer from '../../components/sim/SimCaseDispatchLogDrawer';
import {
  DEFAULT_PROJECT_ID,
  buildSimJobDetailPath,
  isSimTaskType,
} from '../../constants/simulation';
import type { SimTaskType } from '../../types';

type LaneFilter = 'all' | 'busy' | 'queued';

function caseStatusLabel(status?: string | null) {
  switch (status) {
    case 'PENDING':
      return '等待';
    case 'RUNNING':
      return '运行';
    case 'EVALUATING':
      return '评测';
    case 'SUCCEEDED':
      return '成功';
    case 'FAILED':
      return '失败';
    case 'CANCELED':
      return '取消';
    default:
      return status || '-';
  }
}

function caseStatusColor(status?: string | null) {
  switch (status) {
    case 'PENDING':
      return 'default';
    case 'RUNNING':
    case 'EVALUATING':
      return 'processing';
    case 'SUCCEEDED':
      return 'success';
    case 'FAILED':
      return 'error';
    case 'CANCELED':
      return 'warning';
    default:
      return 'default';
  }
}

function boardDotClass(status?: string | null) {
  switch (status) {
    case 'IDLE':
      return 'green';
    case 'BUSY':
      return 'blue';
    case 'OFFLINE':
      return 'red';
    case 'MAINTENANCE':
      return 'yellow';
    default:
      return 'gray';
  }
}

function jobPath(ref: SchedulerCaseRef) {
  const taskType: SimTaskType = isSimTaskType(ref.taskType) ? ref.taskType : 'control';
  return buildSimJobDetailPath(
    taskType,
    ref.projectKey || DEFAULT_PROJECT_ID,
    String(ref.taskId),
  );
}

function CaseLink({
  refCase,
  highlight,
  onOpenLog,
}: {
  refCase: SchedulerCaseRef;
  highlight?: boolean;
  onOpenLog: (refCase: SchedulerCaseRef) => void;
}) {
  return (
    <div className="scheduler-case-entry">
      <Link
        to={jobPath(refCase)}
        className={`scheduler-case-link${highlight ? ' scheduler-case-link--highlight' : ''}`}
      >
        <span className="scheduler-case-link__title">
          {refCase.taskName}
          <span className="scheduler-case-link__meta"> · case {refCase.caseId}</span>
        </span>
        <span className="scheduler-case-link__bag">{refCase.bagName || '未命名 bag'}</span>
      </Link>
      <button
        type="button"
        className="scheduler-case-log-btn"
        onClick={() => onOpenLog(refCase)}
      >
        调度日志
      </button>
    </div>
  );
}

function caseMatchesFocus(
  refCase: SchedulerCaseRef,
  taskId?: string | null,
  casePk?: string | null,
) {
  if (taskId && String(refCase.taskId) === taskId) return true;
  if (casePk && String(refCase.casePk) === casePk) return true;
  return false;
}

function LaneCard({
  lane,
  focusTaskId,
  focusCasePk,
  onOpenLog,
}: {
  lane: SchedulerBoardLane;
  focusTaskId?: string | null;
  focusCasePk?: string | null;
  onOpenLog: (refCase: SchedulerCaseRef) => void;
}) {
  const hasFocus = [...lane.queuedCases, ...(lane.activeCase ? [lane.activeCase] : [])].some((c) =>
    caseMatchesFocus(c, focusTaskId, focusCasePk),
  );
  const [queueOpen, setQueueOpen] = useState(
    hasFocus || (lane.queuedCases.length > 0 && lane.queuedCases.length <= 5),
  );

  useEffect(() => {
    if (hasFocus) setQueueOpen(true);
  }, [hasFocus]);

  return (
    <div
      className={`scheduler-lane scheduler-lane--${String(lane.status || 'unknown').toLowerCase()}${
        hasFocus ? ' scheduler-lane--focus' : ''
      }`}
    >
      <div className="scheduler-lane__head">
        <div className="scheduler-lane__identity">
          <span className={`status-dot ${boardDotClass(lane.status)}`} />
          <div>
            <Link to={`/runtime/boards/${lane.boardId}`} className="scheduler-lane__board">
              {lane.boardId}
            </Link>
            <div className="scheduler-lane__ip">{lane.masterIp}</div>
          </div>
        </div>
        <div className="scheduler-lane__meta">
          <Tag bordered={false}>{lane.status || '-'}</Tag>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            心跳 {formatRelativeTime(lane.heartbeatAt)}
          </Typography.Text>
        </div>
      </div>

      <div className="scheduler-lane__body">
        <div className="scheduler-lane__slot">
          <div className="scheduler-lane__slot-label">当前占用</div>
          {lane.activeCase ? (
            <div className="scheduler-lane__active">
              <Tag color={caseStatusColor(lane.activeCase.status)} bordered={false}>
                {caseStatusLabel(lane.activeCase.status)}
              </Tag>
              <CaseLink
                refCase={lane.activeCase}
                highlight={caseMatchesFocus(lane.activeCase, focusTaskId, focusCasePk)}
                onOpenLog={onOpenLog}
              />
            </div>
          ) : (
            <div className="scheduler-lane__idle">空闲</div>
          )}
        </div>

        <div className="scheduler-lane__slot">
          <div className="scheduler-lane__slot-label">
            待派发队列
            <button
              type="button"
              className="scheduler-queue-toggle"
              onClick={() => setQueueOpen((v) => !v)}
              disabled={lane.queuedCases.length === 0}
            >
              {lane.queuedCases.length}
            </button>
          </div>
          {lane.queuedCases.length === 0 ? (
            <div className="scheduler-lane__idle">无 PENDING</div>
          ) : queueOpen ? (
            <ul className="scheduler-queue">
              {lane.queuedCases.map((item) => (
                <li key={item.casePk}>
                  <Tag bordered={false}>{caseStatusLabel(item.status)}</Tag>
                  <CaseLink
                    refCase={item}
                    highlight={caseMatchesFocus(item, focusTaskId, focusCasePk)}
                    onOpenLog={onOpenLog}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <div className="scheduler-lane__idle">点击数字展开 {lane.queuedCases.length} 条</div>
          )}
        </div>

        {lane.recentCases.length > 0 && (
          <div className="scheduler-lane__slot scheduler-lane__slot--recent">
            <div className="scheduler-lane__slot-label">最近完成</div>
            <ul className="scheduler-queue scheduler-queue--recent">
              {lane.recentCases.map((item) => (
                <li key={item.casePk}>
                  <Tag color={caseStatusColor(item.status)} bordered={false}>
                    {caseStatusLabel(item.status)}
                  </Tag>
                  <CaseLink
                    refCase={item}
                    highlight={caseMatchesFocus(item, focusTaskId, focusCasePk)}
                    onOpenLog={onOpenLog}
                  />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

export default function SchedulerPage() {
  const [searchParams] = useSearchParams();
  const focusTaskId = searchParams.get('taskId');
  const focusCasePk = searchParams.get('casePk');
  const [loading, setLoading] = useState(false);
  const [, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<LaneFilter>('all');
  const [snapshot, setSnapshot] = useState<Awaited<ReturnType<typeof fetchSchedulerSnapshot>> | null>(null);
  const [logCase, setLogCase] = useState<SchedulerCaseRef | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await fetchSchedulerSnapshot();
      setSnapshot(data);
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

  const lanes = useMemo(() => {
    const boards = snapshot?.boards ?? [];
    let next = boards;
    if (filter === 'busy') {
      next = boards.filter((b) => b.status === 'BUSY' || Boolean(b.activeCase));
    } else if (filter === 'queued') {
      next = boards.filter((b) => b.queuedCases.length > 0);
    }
    if (focusTaskId || focusCasePk) {
      const focused = next.filter((b) => {
        const refs = [
          ...(b.activeCase ? [b.activeCase] : []),
          ...b.queuedCases,
          ...b.recentCases,
        ];
        return refs.some((c) => caseMatchesFocus(c, focusTaskId, focusCasePk));
      });
      if (focused.length > 0) {
        return focused;
      }
    }
    return next;
  }, [snapshot, filter, focusTaskId, focusCasePk]);

  const stats = useMemo(() => {
    const boards = snapshot?.boards ?? [];
    return {
      total: boards.length,
      busy: boards.filter((b) => b.status === 'BUSY' || Boolean(b.activeCase)).length,
      queued: boards.filter((b) => b.queuedCases.length > 0).length,
      pendingCases: boards.reduce((sum, b) => sum + b.queuedCases.length, 0),
    };
  }, [snapshot]);

  return (
    <div className="page-stack scheduler-page">
      <PageBreadcrumb items={[{ title: '平台配置' }, { title: '域控板卡' }, { title: '调度' }]} />

      <div className="page-header">
        <div className="page-title" style={{ marginBottom: 0 }}>
          域控板卡
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={() => void load()} loading={loading}>
            刷新
          </Button>
        </Space>
      </div>

      <BoardRuntimeTabs active="scheduler" />


      {snapshot && snapshot.orchestrator.probed && !snapshot.orchestrator.reachable && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message="编排器不可达"
          description={`板卡与 Case 状态仍来自平台数据库。详情：${snapshot.orchestrator.detail || 'unreachable'}`}
        />
      )}

      {(focusTaskId || focusCasePk) && (
        <Alert
          type="info"
          showIcon
          closable
          style={{ marginBottom: 12 }}
          message="已定位到来自任务详情的 Case"
          description={`taskId=${focusTaskId || '-'} · casePk=${focusCasePk || '-'}（优先展示相关板卡泳道）`}
        />
      )}

      <div className="scheduler-toolbar">
        <Segmented
          value={filter}
          onChange={(v) => setFilter(v as LaneFilter)}
          options={[
            { label: `全部 (${stats.total})`, value: 'all' },
            { label: `忙碌 (${stats.busy})`, value: 'busy' },
            { label: `有队列 (${stats.queued})`, value: 'queued' },
          ]}
        />
        <Typography.Text type="secondary">
          PENDING {stats.pendingCases} · 10s 自动刷新
          {snapshot?.orchestrator.probed && snapshot.orchestrator.reachable
            ? ` · orch 可达${snapshot.orchestrator.maxParallelBoards != null ? ` · 并行上限 ${snapshot.orchestrator.maxParallelBoards}` : ''}`
            : ''}
        </Typography.Text>
      </div>

      <Spin spinning={loading && !snapshot}>
        {lanes.length === 0 ? (
          <Empty description={filter === 'all' ? '暂无板卡' : '当前筛选下无泳道'} />
        ) : (
          <div className="scheduler-lanes">
            {lanes.map((lane) => (
              <LaneCard
                key={lane.boardId}
                lane={lane}
                focusTaskId={focusTaskId}
                focusCasePk={focusCasePk}
                onOpenLog={setLogCase}
              />
            ))}
          </div>
        )}
      </Spin>

      <SimCaseDispatchLogDrawer
        casePk={logCase?.casePk}
        caseLabel={logCase ? `${logCase.taskName} · case ${logCase.caseId}` : undefined}
        open={Boolean(logCase)}
        onClose={() => setLogCase(null)}
      />
    </div>
  );
}
