/**
 * 标签值按钮 — 对齐后端 PanelButton
 *
 * 设计（高度/宽度恒定）：
 * - 按钮固定 height: 32px，宽度由 tagValue 决定，running 时不改变任何尺寸
 * - 标签值始终可见（居中显示），running 时字体变小并上移让出底部空间
 * - 计时器 absolute 定位在按钮底部，淡入显示，不影响布局
 * - 宽度/高度完全不变 → 零换行抖动
 */
import { fmtDuration } from '../hooks/useTagTimer';
import type { PanelButton } from '../types';
import { useStyles } from '../style';

interface TagButtonProps {
  button: PanelButton;
  running: boolean;
  loading: boolean;
  disabled: boolean;
  elapsed: number;
  onClick: (planItemId: number) => void;
}

export default function TagButton({ button, running, loading, disabled, elapsed, onClick }: TagButtonProps) {
  const { styles } = useStyles();

  return (
    <button
      type="button"
      className={styles.tagBtn}
      disabled={disabled || loading}
      onClick={() => onClick(button.planItemId)}
      data-running={running}
      data-loading={loading}
    >
      <span
        className={styles.tagBtnLabel}
        style={{
          fontWeight: running ? 600 : 500,
          transform: running ? 'translateY(-3px) scale(0.8)' : 'translateY(0) scale(1)',
          transformOrigin: 'center',
        }}
      >
        {button.tagValue}
      </span>

      <span className={styles.tagBtnTimer} data-visible={running}>
        <span className={styles.tagTimerDot} />
        <span className={styles.tagTimerText}>{fmtDuration(elapsed)}</span>
      </span>

      {loading && !running && (
        <span className={styles.tagBtnLoadingOverlay}>
          <span className={styles.tagBtnLoadingDot} />
        </span>
      )}
    </button>
  );
}
