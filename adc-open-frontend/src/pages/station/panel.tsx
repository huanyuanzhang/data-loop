/**
 * 打标台面板 /station/:planNo/panel
 * 读取 sessionStorage 中的 stationToken + open-task 响应
 * 加载 panel + clock，初始化计时器
 */
import { AlertOutlined, CloudOutlined, ExclamationCircleOutlined, SyncOutlined } from '@ant-design/icons';
import { Alert, Button, Result, Spin, Tabs, message } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { history, useParams } from '@umijs/max';
import JobInfoSidebar from './components/JobInfoSidebar';
import TagPanel from './components/TagPanel';
import TimeRecords from './components/TimeRecords';
import { fmtDuration } from './hooks/useTagTimer';
import { useTagTimer } from './hooks/useTagTimer';
import { clearStationToken, clearTaskInfo, getStationToken, getTaskInfo, stationClock, stationLogout, stationPanel, stationRecordList, stationSubmit, stopAllBeacon } from './service';
import { useStyles } from './style';
import type { ClockView, OpenTaskResp, PanelButton, PanelResp, StationRecord } from './types';

export default function StationPanel() {
  const params = useParams<{ token: string }>();
  const planNo = params.token ?? '';
  const { styles } = useStyles();
  const [messageApi, ctxHolder] = message.useMessage();

  // 从 sessionStorage 读取登录时保存的数据
  const [stationToken] = useState(() => getStationToken());
  const [taskInfo] = useState<OpenTaskResp | null>(() => getTaskInfo<OpenTaskResp>());

  const [loading, setLoading] = useState(true);
  const [panelData, setPanelData] = useState<PanelResp | null>(null);
  const [clock, setClock] = useState<ClockView | null>(null);
  const [liveServerTime, setLiveServerTime] = useState<number>(Date.now());
  const [activeTab, setActiveTab] = useState<'panel' | 'records'>('panel');
  const [submitting, setSubmitting] = useState(false);
  const [deadMsg, setDeadMsg] = useState<string | null>(null);
  const [records, setRecords] = useState<StationRecord[]>([]);
  const [recordsLoading, setRecordsLoading] = useState(false);

  const clockTimerRef = useRef<number | undefined>(undefined);
  const timer = useTagTimer(stationToken ?? '', clock?.serverTime ?? Date.now(), {
    onSyncComplete: () => loadRecords(),
  });

  // 横幅高度计算（提前定义，供 scrollHeight 依赖）
  // 网络异常横幅与时钟偏差横幅分开判断：网络异常不阻塞打标（离线队列兜底）
  const showClockBanner = clock && clock.level !== 'OK' && clock.level !== 'NETWORK_ERROR';
  const showOfflineBanner = !timer.isOnline || timer.pendingCount > 0;
  const bannerCount = (showClockBanner ? 1 : 0) + (showOfflineBanner ? 1 : 0);
  const bannerPadding = bannerCount * 48;

  // 动态计算 tab 内容区滚动高度
  const [scrollHeight, setScrollHeight] = useState<number>(600);
  useEffect(() => {
    const calc = () => {
      const vh = window.innerHeight;
      const isMobile = window.innerWidth <= 768;
      if (isMobile) {
        // 移动端：不设固定高度，让页面自然滚动
        setScrollHeight(0);
        return;
      }
      // mainArea padding-top 20 + padding-bottom 20 + gap 16 + tabs nav ~46px
      const overhead = 20 + 46 + 16 + 20;
      setScrollHeight(vh - overhead - bannerPadding);
    };
    calc();
    window.addEventListener('resize', calc);
    return () => window.removeEventListener('resize', calc);
  }, [bannerPadding]);

  // 无 token 或 task → 跳回登录
  useEffect(() => {
    if (!stationToken || !taskInfo) {
      history.replace(`/station/${planNo}`);
    }
  }, [stationToken, taskInfo, planNo]);

  /** 加载面板 + 时钟 */
  const loadPanel = async () => {
    if (!stationToken || !taskInfo) return;
    setLoading(true);
    setDeadMsg(null);
    try {
      const [panelRes, clockRes] = await Promise.all([
        stationPanel(stationToken),
        stationClock(stationToken),
      ]);
      setPanelData(panelRes);
      // 计算客户端时钟偏差
      const skew = Date.now() - clockRes.serverTime;
      const level = Math.abs(skew) <= 2000 ? 'OK' : Math.abs(skew) <= 60000 ? 'WARN' : 'ERROR';
      setClock({ serverTime: clockRes.serverTime, clockSkewMs: skew, level });
      // 从 panel 响应恢复运行中计时器（实时获取，不依赖登录时的快照）
      timer.initTimers(panelRes.runningItems ?? taskInfo.runningItems ?? []);
      loadRecords();
    } catch (e) {
      setDeadMsg((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  /** 加载时段记录 */
  const loadRecords = async () => {
    if (!stationToken) return;
    setRecordsLoading(true);
    try {
      const list = await stationRecordList(stationToken);
      setRecords(list);
    } catch { /* ignore */ } finally {
      setRecordsLoading(false);
    }
  };

  useEffect(() => {
    loadPanel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stationToken]);

  // 持续同步服务器时间：每 30 秒校准一次，失败标记网络异常
  useEffect(() => {
    if (!stationToken) return;
    const refreshClock = async () => {
      try {
        const c = await stationClock(stationToken);
        const skew = Date.now() - c.serverTime;
        const level = Math.abs(skew) <= 2000 ? 'OK' : Math.abs(skew) <= 60000 ? 'WARN' : 'ERROR';
        setClock({ serverTime: c.serverTime, clockSkewMs: skew, level });
      } catch {
        // 网络异常：标记为 NETWORK_ERROR，时钟继续基于上次同步值走秒
        setClock((prev) => prev
          ? { ...prev, level: 'NETWORK_ERROR' }
          : { serverTime: Date.now(), clockSkewMs: 0, level: 'NETWORK_ERROR' });
      }
    };
    clockTimerRef.current = window.setInterval(refreshClock, 30000);
    return () => { if (clockTimerRef.current) clearInterval(clockTimerRef.current); };
  }, [stationToken]);

  // 每秒走秒：liveServerTime = Date.now() - clockSkewMs
  useEffect(() => {
    if (!clock) return;
    const tick = () => setLiveServerTime(Date.now() - clock.clockSkewMs);
    tick();
    const id = window.setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [clock]);

  // 标签点击
  const handleTagClick = async (button: PanelButton) => {
    if (!stationToken) return;
    const running = timer.isRunning(button.planItemId);
    if (running) {
      const record = await timer.stopTimer(button.planItemId);
      if (record) {
        messageApi.success(`已记录 ${fmtDuration(record.durationMs)}`);
        loadRecords();
      }
    } else {
      await timer.startTimer(button.planItemId);
    }
  };

  // 页面关闭前停止所有计时（fetch keepalive 确保请求发出）
  useEffect(() => {
    const handleBeforeUnload = () => {
      const runningIds = timer.getRunningPlanItemIds();
      if (runningIds.length > 0) {
        stopAllBeacon(stationToken!, runningIds, timer.getServerNow);
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleBeforeUnload);
    };
  }, [stationToken, timer]);

  // 提交作业
  const handleSubmit = async () => {
    if (!stationToken) return;
    setSubmitting(true);
    try {
      // 提交前先停止所有正在运行的计时
      if (timer.runningCount > 0) {
        await timer.stopAll();
      }
      // 确保离线队列已全部同步
      if (timer.pendingCount > 0) {
        await timer.flushQueue();
      }
      const res = await stationSubmit({ stationToken: stationToken });
      if (res.discardedCount > 0) {
        messageApi.warning(`提交成功，但有 ${res.discardedCount} 个未结束的计时被废弃`);
      } else {
        messageApi.success(`作业已提交，共 ${res.recordCount} 条记录`);
      }
      // 清理 session，返回登录页
      clearStationToken();
      clearTaskInfo();
      timer.clearOfflineQueue();
      try { await stationLogout(stationToken); } catch { /* ignore */ }
      history.replace(`/station/${planNo}`);
    } catch (e) {
      messageApi.error((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  // 退出
  const handleExit = async () => {
    if (stationToken) {
      try { await stationLogout(stationToken); } catch { /* ignore */ }
    }
    clearStationToken();
    clearTaskInfo();
    timer.clearOfflineQueue();
    history.replace(`/station/${planNo}`);
  };

  // 无 token 或 task → 渲染跳转占位
  if (!stationToken || !taskInfo) {
    return (
      <div className={styles.deadState}>
        <Result
          status="403"
          title="请从登录页进入"
          extra={<Button type="primary" onClick={() => history.replace(`/station/${planNo}`)}>返回登录</Button>}
        />
      </div>
    );
  }

  // 失效状态
  if (deadMsg) {
    return (
      <div className={styles.deadState}>
        <div className={styles.deadBox}>
          <ExclamationCircleOutlined style={{ fontSize: 36, color: '#ff4d4f' }} />
          <div style={{ fontSize: 17, fontWeight: 700, margin: '12px 0 6px' }}>{deadMsg}</div>
          <div className={styles.note}>作业已提交或已作废，已落库的时段记录不受影响。</div>
          <Button type="primary" onClick={() => history.replace(`/station/${planNo}`)} style={{ marginTop: 18, borderRadius: 8 }}>
            返回登录页
          </Button>
        </div>
      </div>
    );
  }

  const blocked = clock?.level === 'ERROR';

  return (
    <div className={styles.panelShell}>
      {ctxHolder}
      {/* 顶部横幅：时钟偏差 + 离线/待同步 */}
      {bannerCount > 0 && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 100 }}>
          {showClockBanner && (
            <Alert
              type={blocked ? 'error' : 'warning'}
              showIcon
              icon={<AlertOutlined />}
              message={blocked
                ? `时钟偏差超过 60 秒，全部打标按钮不可用。请校准本机系统时间后点「刷新面板」恢复。`
                : `时钟偏差 ${Math.abs(clock.clockSkewMs / 1000).toFixed(1)} 秒，仍可正常打点但记录时长会有误差，建议先校准。`
              }
              banner
            />
          )}
          {showOfflineBanner && (
            <Alert
              type={!timer.isOnline ? 'warning' : 'info'}
              showIcon
              icon={!timer.isOnline ? <CloudOutlined /> : <SyncOutlined spin />}
              message={
                !timer.isOnline
                  ? `网络已断开，操作已暂存，恢复后将自动提交`
                  : `${timer.pendingCount} 条操作待同步…`
              }
              banner
            />
          )}
        </div>
      )}

      {/* 左侧信息栏 */}
      <JobInfoSidebar
        task={taskInfo}
        clock={clock}
        liveServerTime={liveServerTime}
        runningCount={timer.runningCount}
        onSubmit={handleSubmit}
        onReload={loadPanel}
        onExit={handleExit}
        submitting={submitting}
      />

      {/* 右侧主区域 */}
      <div className={styles.mainArea} style={bannerPadding > 0 ? { paddingTop: bannerPadding } : {}}>
        <Tabs
          activeKey={activeTab}
          onChange={(k) => {
            setActiveTab(k as 'panel' | 'records');
            if (k === 'records') loadRecords();
          }}
          items={[
            {
              key: 'panel',
              label: '打标面板',
              children: (
                <div className={styles.tabContentScroll} style={scrollHeight > 0 ? { height: scrollHeight } : {}}>
                  <Spin spinning={loading}>
                    <TagPanel
                      data={panelData}
                      loading={loading}
                      blocked={blocked}
                      isRunning={timer.isRunning}
                      isPending={timer.isPending}
                      getElapsed={timer.getElapsed}
                      onTagClick={handleTagClick}
                    />
                  </Spin>
                </div>
              ),
            },
            {
              key: 'records',
              label: `时段记录（${records.length}）`,
              children: (
                <div className={styles.tabContentScroll} style={scrollHeight > 0 ? { height: scrollHeight } : {}}>
                  <TimeRecords
                    records={records}
                    loading={recordsLoading}
                    stationToken={stationToken!}
                    onDeleted={loadRecords}
                  />
                </div>
              ),
            },
          ]}
        />
      </div>
    </div>
  );
}
