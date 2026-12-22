/**
 * 快速标注视图相机条常量
 *
 * 独立于组件文件：避免组件文件混入非常量导出触发
 * react-refresh/only-export-components。
 *
 * @module pages/ViewerPage/components/views/QuickAnnotateView/stripCameras
 */

/**
 * 快速标注视图相机条的 6 路相机全量清单（规范顺序）
 *
 * <p>顺序即布局顺序：
 *   第 1 行 FL-LONG（横跨）/ 第 2 行 FL-WIDE（横跨）
 *   第 3 行 LF-WIDE + RF-WIDE / 第 4 行 LR-WIDE + RR-WIDE
 *
 * <p>与 ViewerPage 播放门控/预取清单（quick 模式 activeCameraIds）共用，
 * 保证「画面显示的相机」与「播放追帧的相机」完全一致，
 * 避免播放时显示的相机无人追帧而一直显示「加载中」。
 */
export const STRIP_CAMERA_IDS = [
  'front_long',
  'front_wide',
  'leftfront_wide',
  'rightfront_wide',
  'leftrear_wide',
  'rightrear_wide',
]

/** 相机条默认固定展示的 2 路（不可删除）；其余 4 路由用户按需添加/移除 */
export const DEFAULT_STRIP_CAMERA_IDS: readonly string[] = ['front_long', 'front_wide']

/** 相机代号映射（id → 短码），供相机格标题与添加清单展示 */
export const CAMERA_CODE: Record<string, string> = {
  front_long: 'FL-LONG',
  front_wide: 'FL-WIDE',
  leftfront_wide: 'LF-WIDE',
  rightfront_wide: 'RF-WIDE',
  leftrear_wide: 'LR-WIDE',
  rightrear_wide: 'RR-WIDE',
}
