/**
 * 打标台样式 — 企业级 / 高级感 / 科技感
 * 基于 antd 6 设计令牌，严格遵循 antd 配色体系
 *
 * 配色规则：
 * - 主色 #1677FF (破晓蓝)
 * - 成功色 #52C41A
 * - 容器背景 #FFFFFF
 * - 页面背景 #F5F5F5
 * - 文字色 rgba(0,0,0,0.88~0.25) 四级灰阶
 * - 边框 #D9D9D9 / 分割线 rgba(5,5,5,0.06)
 */
import { createStyles } from 'antd-style';

export const useStyles = createStyles(({ token, css }) => {
  // ==== 设计令牌 ===
  const pri = token.colorPrimary;           // #1677FF
  const priHover = '#4096FF';                // hover 浅一档

  const success = token.colorSuccess;        // #52C41A
  const successBg = '#F6FFED';
  const successBorder = '#B7EB8F';

  // 文字四级灰阶
  const text1 = token.colorText;              // rgba(0,0,0,0.88) — 标题/正文
  const text2 = token.colorTextSecondary;    // rgba(0,0,0,0.65) — 次要文字
  const text3 = token.colorTextTertiary;     // rgba(0,0,0,0.45) — 辅助文字
  const text4 = token.colorTextQuaternary;   // rgba(0,0,0,0.25) — 禁用

  // 背景与边框
  const bgContainer = token.colorBgContainer; // #FFFFFF
  const bgLayout = token.colorBgLayout;      // #F5F5F5
  const bgFillTertiary = 'rgba(0,0,0,0.04)';  // antd 标准三级填充
  const bgFillQuaternary = 'rgba(0,0,0,0.02)'; // antd 标准四级填充

  const border = token.colorBorder;           // #D9D9D9
  const borderSecondary = token.colorBorderSecondary; // #F0F0F0
  const split = 'rgba(5,5,5,0.06)';           // 分割线

  const monoFont = "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, Courier, monospace";
  const sansFont = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif";

  // 阴影系统（严格遵循 antd 三级阴影）
  const shadowTertiary = '0 1px 2px 0 rgba(0,0,0,0.03), 0 1px 6px -1px rgba(0,0,0,0.02), 0 2px 4px 0 rgba(0,0,0,0.02)';
  const shadowSecondary = '0 6px 16px 0 rgba(0,0,0,0.08), 0 3px 6px -4px rgba(0,0,0,0.12), 0 9px 28px 8px rgba(0,0,0,0.05)';

  return {
    // ============ 登录页 ============
    loginWrap: css`
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      background: ${bgLayout};
      position: relative;
      overflow: hidden;
      &::before {
        content: '';
        position: absolute;
        top: -300px;
        right: -200px;
        width: 700px;
        height: 700px;
        border-radius: 50%;
        background: radial-gradient(circle, rgba(22, 119, 255, 0.08) 0%, transparent 60%);
        opacity: 0.8;
      }
      &::after {
        content: '';
        position: absolute;
        bottom: -250px;
        left: -200px;
        width: 600px;
        height: 600px;
        border-radius: 50%;
        background: radial-gradient(circle, rgba(82, 196, 26, 0.06) 0%, transparent 60%);
        opacity: 0.6;
      }
    `,

    loginCard: css`
      width: 442px;
      max-width: calc(100vw - 48px);
      background: ${bgContainer};
      border: 1px solid ${borderSecondary};
      border-radius: 12px;
      padding: 40px 36px 32px;
      box-shadow: ${shadowSecondary};
      position: relative;
      z-index: 1;
    `,

    loginTitle: css`
      font-size: 22px;
      font-weight: 600;
      color: ${text1};
      margin-bottom: 4px;
      letter-spacing: -0.2px;
      font-family: ${sansFont};
    `,

    loginSub: css`
      color: ${text2};
      font-size: 13px;
      margin-bottom: 28px;
      line-height: 1.5715;
    `,

    codeInput: css`
      width: 100%;
      height: 44px;
      border-radius: 6px;
      border: 1px solid ${border};
      font-family: ${monoFont};
      font-size: 18px;
      letter-spacing: 6px;
      text-align: center;
      text-transform: uppercase;
      outline: none;
      transition: border-color 0.2s, box-shadow 0.2s;
      background: ${bgContainer};
      color: ${text1};
      font-weight: 600;
      &:focus {
        border-color: ${pri};
        box-shadow: 0 0 0 2px rgba(22, 119, 255, 0.1);
      }
      &:hover {
        border-color: ${pri};
      }
    `,

    loginInfo: css`
      background: ${bgFillQuaternary};
      border: 1px solid ${borderSecondary};
      border-radius: 8px;
      padding: 12px 16px;
      margin-bottom: 20px;
      font-size: 13px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    `,

    loginInfoRow: css`
      display: flex;
      gap: 8px;
      align-items: baseline;
    `,

    loginInfoKey: css`
      color: ${text3};
      width: 84px;
      flex: none;
      font-size: 12px;
    `,

    // ============ 面板布局 ============
    panelShell: css`
      display: flex;
      height: 100vh;
      overflow: hidden;
      background: ${bgLayout};
      @media (max-width: 768px) {
        flex-direction: column;
        height: auto;
        min-height: 100vh;
        overflow-y: auto;
      }
    `,

    // ============ 左侧信息栏 ============
    sidebar: css`
      width: 300px;
      flex: none;
      height: 100vh;
      overflow-y: auto;
      background: ${bgContainer};
      border-right: 1px solid ${split};
      padding: 20px 16px;
      display: flex;
      flex-direction: column;
      gap: 16px;
      position: relative;
      @media (max-width: 768px) {
        width: 100%;
        height: auto;
        max-height: none;
        overflow-y: visible;
        border-right: none;
        border-bottom: 1px solid ${split};
        padding: 12px 14px;
        gap: 10px;
      }
    `,

    sidebarTitle: css`
      font-size: 15px;
      font-weight: 600;
      color: ${text1};
      display: flex;
      align-items: center;
      gap: 8px;
      &::before {
        content: '';
        width: 3px;
        height: 14px;
        border-radius: 2px;
        background: ${pri};
      }
    `,

    sidebarContent: css`
      display: flex;
      flex-direction: column;
      gap: 16px;
      flex: 1;
      @media (max-width: 768px) {
        display: none;
        &[data-expanded='true'] {
          display: flex;
        }
      }
    `,

    infoRow: css`
      display: flex;
      flex-direction: column;
      gap: 2px;
    `,

    infoKey: css`
      color: ${text3};
      font-size: 12px;
      line-height: 1.5715;
    `,

    infoVal: css`
      color: ${text1};
      font-weight: 500;
      word-break: break-all;
      font-size: 13px;
      line-height: 1.5715;
    `,

    clockCard: css`
      border: 1px solid ${borderSecondary};
      border-radius: 8px;
      padding: 12px 14px;
      font-size: 12px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      background: ${bgFillQuaternary};
    `,

    clockTime: css`
      font-family: ${monoFont};
      font-size: 20px;
      font-weight: 600;
      color: ${pri};
      letter-spacing: 0.5px;
      line-height: 1.4;
    `,

    clockNote: css`
      color: ${text3};
      font-size: 11px;
      line-height: 1.5715;
    `,

    sidebarActions: css`
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-top: auto;
      padding-top: 12px;
      border-top: 1px solid ${split};
      @media (max-width: 768px) {
        flex-direction: row;
        flex-wrap: wrap;
        margin-top: 0;
        padding-top: 0;
        border-top: none;
        gap: 8px;
        & > * {
          flex: 1 1 auto;
          min-width: 100px;
        }
      }
    `,

    // ============ 右侧主区域 ============
    mainArea: css`
      flex: 1;
      min-width: 0;
      height: 100vh;
      padding: 16px 20px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      overflow: hidden;
      @media (max-width: 768px) {
        height: auto;
        min-height: 0;
        overflow: visible;
        padding: 12px 12px 20px;
        gap: 10px;
      }
    `,

    tabContentScroll: css`
      overflow-y: auto;
      padding-right: 2px;
      flex: 1;
      min-height: 0;
      @media (max-width: 768px) {
        overflow-y: visible;
        padding-right: 0;
      }
    `,

    panelCard: css`
      background: ${bgContainer};
      border: 1px solid ${borderSecondary};
      border-radius: 8px;
      padding: 16px 20px;
      box-shadow: ${shadowTertiary};
    `,

    // ============ 标签树 ============
    treeNode: css`
      border: 1px solid ${borderSecondary};
      border-radius: 8px;
      margin-bottom: 8px;
      overflow: hidden;
      transition: border-color 0.2s, box-shadow 0.2s;
      background: ${bgContainer};
      &:hover {
        border-color: ${border};
        box-shadow: ${shadowTertiary};
      }
      @media (max-width: 768px) {
        margin-bottom: 8px;
      }
    `,

    treeNodeHeader: css`
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 14px;
      cursor: pointer;
      font-weight: 600;
      font-size: 13px;
      color: ${text1};
      user-select: none;
      transition: background 0.15s;
      background: ${bgFillQuaternary};
      &:hover {
        background: ${bgFillTertiary};
      }
      @media (max-width: 768px) {
        padding: 12px 14px;
        min-height: 44px;
        font-size: 13px;
      }
    `,

    treeNodeBody: css`
      padding: 4px 14px 12px;
      @media (max-width: 768px) {
        padding: 4px 12px 10px;
      }
    `,

    treeTagHeader: css`
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 10px 6px 20px;
      cursor: pointer;
      font-size: 12px;
      font-weight: 500;
      color: ${text2};
      user-select: none;
      transition: background 0.15s;
      border-radius: 4px;
      margin: 2px 0;
      &:hover {
        background: ${bgFillTertiary};
        color: ${pri};
      }
    `,

    treeCount: css`
      font-size: 11px;
      color: ${text3};
      font-weight: 400;
      background: ${bgFillTertiary};
      padding: 0 6px;
      border-radius: 10px;
      line-height: 18px;
    `,

    tagButtonGrid: css`
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      padding: 6px 4px 8px 20px;
      @media (max-width: 768px) {
        gap: 6px;
        padding: 6px 4px 8px 12px;
      }
    `,

    // ============ 标签按钮 ============
    tagBtn: css`
      height: 32px;
      border-radius: 6px;
      border: 1px solid ${border};
      background: ${bgContainer};
      color: ${text1};
      font-size: 13px;
      font-weight: 500;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0 10px;
      cursor: pointer;
      transition: border-color 0.2s, background 0.2s, color 0.2s, box-shadow 0.2s;
      position: relative;
      overflow: hidden;
      white-space: nowrap;
      box-sizing: border-box;
      font-family: ${sansFont};
      &:hover:not(:disabled) {
        border-color: ${priHover};
        color: ${pri};
      }
      &:active:not(:disabled) {
        transform: scale(0.98);
      }
      &:disabled {
        color: ${text4};
        background: ${bgFillQuaternary};
        cursor: not-allowed;
        border-color: ${borderSecondary};
      }
      &[data-running='true'] {
        border-color: ${successBorder};
        background: ${successBg};
        color: #389E0D;
        &:hover:not(:disabled) {
          border-color: ${success};
          box-shadow: 0 2px 8px rgba(82, 196, 26, 0.15);
        }
      }
      @media (max-width: 768px) {
        height: 36px;
        font-size: 13px;
        padding: 0 10px;
      }
    `,

    tagBtnLabel: css`
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      pointer-events: none;
      transition: font-weight 0.2s ease, transform 0.25s ease;
      max-width: 120px;
      display: inline-block;
    `,

    tagBtnTimer: css`
      position: absolute;
      bottom: 2px;
      left: 50%;
      transform: translateX(-50%) translateY(2px);
      display: inline-flex;
      align-items: center;
      gap: 3px;
      font-family: ${monoFont};
      font-size: 9px;
      font-weight: 600;
      color: #389E0D;
      line-height: 1;
      pointer-events: none;
      opacity: 0;
      white-space: nowrap;
      transition: opacity 0.25s ease 0.1s, transform 0.25s ease 0.1s;
      &[data-visible='true'] {
        opacity: 1;
        transform: translateX(-50%) translateY(0);
      }
    `,

    // 计时器 slot：固定宽度，始终占位，idle 时 visibility:hidden
    tagTimerSlot: css`
      display: none;
    `,

    // 计时器覆盖层：absolute 覆盖在按钮内居中，overflow:hidden 不溢出
    tagTimerOverlay: css`
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      font-family: ${monoFont};
      font-size: 12px;
      font-weight: 600;
      color: #389E0D;
      pointer-events: none;
      white-space: nowrap;
      animation: timerFadeIn 0.2s ease;
      @keyframes timerFadeIn {
        from { opacity: 0; }
        to { opacity: 1; }
      }
    `,

    tagTimerFloat: css`
      position: absolute;
      bottom: calc(100% + 4px);
      left: 50%;
      transform: translateX(-50%);
      display: inline-flex;
      align-items: center;
      gap: 4px;
      background: #F6FFED;
      border: 1px solid #B7EB8F;
      color: #389E0D;
      padding: 2px 8px;
      border-radius: 10px;
      font-family: ${monoFont};
      font-size: 11px;
      font-weight: 600;
      white-space: nowrap;
      line-height: 1.4;
      z-index: 10;
      pointer-events: none;
      box-shadow: 0 2px 6px rgba(82, 196, 26, 0.15);
      animation: timerFadeIn 0.2s ease;
      @keyframes timerFadeIn {
        from { opacity: 0; transform: translateX(-50%) translateY(4px); }
        to { opacity: 1; transform: translateX(-50%) translateY(0); }
      }
    `,

    // loading 覆盖层：absolute，不占布局空间
    tagBtnLoadingOverlay: css`
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: inherit;
      border-radius: inherit;
      pointer-events: none;
    `,

    tagBtnLoadingDot: css`
      width: 12px;
      height: 12px;
      border: 2px solid ${borderSecondary};
      border-top-color: ${pri};
      border-radius: 50%;
      animation: tagSpin 0.6s linear infinite;
      @keyframes tagSpin {
        to { transform: rotate(360deg); }
      }
    `,

    tagBtnRunning: css``,

    tagBtnLoading: css`
      display: inline-flex;
      align-items: center;
      color: ${text3};
      pointer-events: none;
    `,

    tagTimerPill: css`
      display: none;
    `,

    tagTimerDot: css`
      width: 5px;
      height: 5px;
      border-radius: 50%;
      background: #389E0D;
      animation: dotBlink 1.2s ease-in-out infinite;
      flex-shrink: 0;
      @keyframes dotBlink {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.3; }
      }
    `,

    tagTimerText: css`
      letter-spacing: 0.3px;
      line-height: 1;
    `,

    tagTimer: css`
      font-family: ${monoFont};
      font-size: 12px;
      font-weight: 600;
      color: ${success};
      letter-spacing: 0.3px;
    `,

    tagHitCount: css`
      font-size: 11px;
      color: ${text3};
      font-weight: 400;
    `,

    // ============ 通用 ============
    mono: css`
      font-family: ${monoFont};
    `,

    note: css`
      color: ${text3};
      font-size: 12px;
      line-height: 1.5715;
    `,

    sectionTitle: css`
      display: flex;
      align-items: center;
      gap: 8px;
      font-weight: 600;
      font-size: 14px;
      color: ${text1};
      margin: 12px 0 8px;
      &::before {
        content: '';
        width: 3px;
        height: 12px;
        border-radius: 2px;
        background: ${pri};
      }
    `,

    // ============ 时段记录表格 ============
    recHeader: css`
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 12px;
    `,

    deadState: css`
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: ${bgLayout};
    `,

    deadBox: css`
      width: 440px;
      max-width: calc(100vw - 48px);
      background: ${bgContainer};
      border: 1px solid ${borderSecondary};
      border-radius: 12px;
      padding: 40px;
      text-align: center;
      box-shadow: ${shadowSecondary};
    `,

    // ============ 车辆选择 ============
    vehicleBtn: css`
      display: flex;
      justify-content: space-between;
      align-items: center;
      width: 100%;
      height: 44px;
      padding: 0 14px;
      margin: 6px 0;
      border-radius: 6px;
      border: 1px solid ${border};
      background: ${bgContainer};
      cursor: pointer;
      transition: border-color 0.2s, box-shadow 0.2s;
      font-size: 14px;
      color: ${text1};
      &:hover:not(:disabled) {
        border-color: ${pri};
        box-shadow: 0 0 0 2px rgba(22, 119, 255, 0.1);
      }
      &:disabled {
        color: ${text4};
        background: ${bgFillQuaternary};
        cursor: not-allowed;
      }
    `,

    vehicleBtnResume: css`
      background: ${successBg};
      border-color: ${successBorder};
      color: #389E0D;
    `,

    confirmBox: css`
      margin-top: 12px;
      padding: 14px;
      border: 1px dashed ${border};
      border-radius: 6px;
      background: ${bgFillQuaternary};
    `,

    // ============ 时钟偏差横幅 ============
    banner: css`
      border-radius: 8px;
      padding: 8px 12px;
      margin-bottom: 4px;
      font-size: 13px;
      display: flex;
      align-items: center;
      gap: 8px;
    `,

    bannerErr: css`
      background: #FFF2F0;
      color: #CF1322;
      border: 1px solid #FFCCC7;
    `,

    bannerWarn: css`
      background: #FFFBE6;
      color: #D48806;
      border: 1px solid #FFE58F;
    `,

    // 渐变文字
    gradientText: css`
      color: ${pri};
    `,
  };
});
