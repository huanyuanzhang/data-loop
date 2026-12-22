/**
 * ClipSourceMeta - clip 来源元信息（四个主画布 header 标题右侧共用）
 *
 * 布局（紧跟标题文字之后，原有信息之前）：
 *   ┌ clipNo（12px 加粗） ┐   ╭─────────────────────────╮
 *   │ bos:/…（10px 小字）  │   │ PingCode DEBUGBUG-L4-…  │ ← 胶囊徽章
 *   └─────────────────────┘   ╰─────────────────────────╯
 *
 * 展示规则（按输入类型）：
 *   - pingcode / dataset：clipNo + BOS 上下叠加两行 + PingCode 徽章
 *   - path（bos 路径输入）：无 clipNo 无 pingCode，仅 BOS 一行
 *   - BOS 过长时省略号截断，hover 经 title 查看全文
 *   - clipRoot 为空 = 整体不渲染
 *
 * 遵循 React best practices:
 *   - rerender-memo: memo 包裹（props 均为原始值，父级重渲染不击穿）
 */

import { memo } from 'react'

interface ClipSourceMetaProps {
  /** clip 编号（pingcode / dataset 入口可得；path 入口为空不展示） */
  clipNo?: string
  /** clip 根路径（BOS 地址，叠加块第二行小字） */
  clipRoot?: string
  /** PingCode 编号（有值才展示徽章；path 入口为空） */
  pingCode?: string
}

function ClipSourceMeta({ clipNo, clipRoot, pingCode }: ClipSourceMetaProps) {
  if (!clipRoot) return null
  return (
    <div className="clip-source-meta">
      {/* clipNo + BOS 上下叠加（无 clipNo 时仅剩 BOS 一行） */}
      <div className="clip-source-meta-stack">
        {clipNo && (
          <span className="clip-source-meta-clipno" title={clipNo}>
            {clipNo}
          </span>
        )}
        <span className="clip-source-meta-bos" title={clipRoot}>
          {clipRoot}
        </span>
      </div>

      {/* PingCode 胶囊徽章（有值才展示） */}
      {pingCode && (
        <span className="clip-source-meta-pingcode" title={pingCode}>
          {pingCode}
        </span>
      )}
    </div>
  )
}

export default memo(ClipSourceMeta)
