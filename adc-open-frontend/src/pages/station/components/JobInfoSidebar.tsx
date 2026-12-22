/**
 * 左侧信息栏 — 作业信息（来自 open-task）+ 服务器时钟 + 操作按钮
 */
import { LogoutOutlined, ReloadOutlined, CheckOutlined, DownOutlined } from '@ant-design/icons';
import { Button, Tag } from 'antd';
import { useState } from 'react';
import { fmtTime } from '../hooks/useTagTimer';
import type { ClockView, OpenTaskResp } from '../types';
import { useStyles } from '../style';

interface JobInfoSidebarProps {
  task: OpenTaskResp;
  clock: ClockView | null;
  liveServerTime: number;
  runningCount: number;
  onSubmit: () => void;
  onReload: () => void;
  onExit: () => void;
  submitting?: boolean;
}

export default function JobInfoSidebar({
  task,
  clock,
  liveServerTime,
  runningCount,
  onSubmit,
  onReload,
  onExit,
  submitting,
}: JobInfoSidebarProps) {
  const { styles } = useStyles();
  const [mobileExpanded, setMobileExpanded] = useState(false);

  const clockOk = clock?.level === 'OK' || !clock;
  const networkError = clock?.level === 'NETWORK_ERROR';

  const infoItems = [
    { label: '打标作业', value: task.taskName },
    { label: '车编号', value: task.vehicleNo },
    { label: '业务日期', value: task.bizDate },
    { label: '打标人员', value: task.tagger },
    { label: '未作废记录', value: String(task.recordCount) },
    { label: '链接有效期至', value: task.expireTime },
  ];

  return (
    <div className={styles.sidebar}>
      <div
        className={styles.sidebarTitle}
        style={{ cursor: 'pointer' }}
        onClick={() => setMobileExpanded((v) => !v)}
      >
        作业信息
        <DownOutlined
          style={{
            marginLeft: 'auto',
            fontSize: 12,
            color: '#8b93a1',
            transition: 'transform 0.2s',
            transform: mobileExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
          }}
        />
      </div>

      <div className={styles.sidebarContent} data-expanded={mobileExpanded}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {infoItems.map((item) => (
            <div key={item.label} className={styles.infoRow}>
              <span className={styles.infoKey}>{item.label}</span>
              <span className={styles.infoVal}>{item.value}</span>
            </div>
          ))}
        </div>

        <div className={styles.clockCard}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span className={styles.clockNote}>服务器时间</span>
            <Tag
              color={networkError ? 'error' : clockOk ? 'success' : clock?.level === 'WARN' ? 'warning' : 'error'}
              style={{ marginInlineEnd: 0 }}
            >
              {networkError
                ? '网络异常'
                : clockOk
                  ? '时钟正常'
                  : clock?.level === 'WARN'
                    ? `偏差 ${Math.abs(clock.clockSkewMs / 1000).toFixed(1)} 秒`
                    : '时钟偏差大'}
            </Tag>
          </div>
          <div
            className={styles.clockTime}
            style={networkError ? { color: '#CF1322' } : undefined}
          >
            {clock ? fmtTime(liveServerTime) : '——'}
          </div>
          <div className={styles.clockNote}>
            时长按服务器时间计算，每 30 秒自动校准
            {runningCount > 0 && (
              <span style={{ color: '#52c41a', marginLeft: 4 }}>
                · {runningCount} 个计时进行中
              </span>
            )}
          </div>
        </div>

        <div className={styles.sidebarActions}>
          <Button
            type="primary"
            icon={<CheckOutlined />}
            onClick={onSubmit}
            loading={submitting}
            size="large"
            block
          >
            {runningCount > 0 ? `提交作业（将停止 ${runningCount} 个计时）` : '提交作业'}
          </Button>
          <Button
            icon={<ReloadOutlined />}
            onClick={onReload}
            size="large"
            block
          >
            刷新面板
          </Button>
          <Button
            danger
            icon={<LogoutOutlined />}
            onClick={onExit}
            size="large"
            block
          >
            退出
          </Button>
        </div>
      </div>
    </div>
  );
}
