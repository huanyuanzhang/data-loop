/**
 * App - 应用根组件
 *
 * 职责：
 *   1. 解析入口数据源（外部平台跳转 label 数据源：?src=label&raw=<presigned url>）
 *   2. 独立运行态的未登录兜底（无父域 Cookie 凭证 / 会话刷新失败时展示占位页）
 *   3. 渲染 RouterProvider（HashRouter，设计 A2）；鉴权门禁覆盖所有路由
 *
 * 设计说明：
 *   - MainLayout 下沉 ViewerShell（ViewerPage 壳层）；App 只留鉴权 + parseEntrySource + 路由
 *   - 入口参数采用 URLSearchParams 解析（留 window.location.search，HashRouter 只动 hash）
 *   - label 数据源以外（缺省）走标准化 clip 的本地/BOS 路径输入流程
 *   - 嵌入态（wujie）凭证由宿主 props 下发，不参与兜底判断，行为不变
 *
 * @module App
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createHashRouter, RouterProvider } from 'react-router-dom'

import { ViewerShell } from '@/pages/ViewerPage'
import { NormalWorkspaceRoute } from '@/pages/ViewerPage/components/views/NormalWorkspace'
import GtAnnotationView from '@/pages/GtAnnotationPage'
import { getAccessTokenFromCookie, hasPortalCredential, subscribeAuthState } from '@/micro/portalCookie'
import { isInWujie } from '@/micro/wujie'
import type { EntrySource } from '@/types'

/**
 * 解析 URL 查询参数中的入口数据源
 *
 * 约定：
 *   - `?src=label&raw=<clip_raw_data.json 预签名 URL>`  → label 数据源
 *   - `?src=standard&raw=<bos:/bucket/.../clip_xxx>`    → 标准 clip 入口（预填路径后走默认标准解析）
 *   - `?src=dataset&dataset_no=<编号>&dataset_version=<版本号>[&dataset_id=<数据集ID>][&usage_type=<用途类型>][&added_only=<true|false>]`
 *                                                        → Dataset 入口（游标分页拉取关联 clips；dataset_id 供版本下拉，缺省则无下拉；
 *                                                          usage_type=ANNOTATION（大小写不敏感）才显示 clip 状态开关；
 *                                                          added_only 决定增/全初始值，大小写不敏感，缺省/无效默认 true=增）
 *   - 可选 `frame_sid=<帧 timestamp 纳秒>`              → 索引加载完成后自动跳转到该帧
 */
function parseEntrySource(): EntrySource | null {
  const params = new URLSearchParams(window.location.search)
  const src = params.get('src')
  const frameSid = params.get('frame_sid')?.trim() || undefined
  if (src === 'dataset') {
    // Dataset 入口参数独立于 raw：编号 + 版本号缺一即无效（回退默认手动流程）；
    // dataset_id 可选：缺失时无版本下拉，保持旧行为直接拉 clips
    const datasetNo = params.get('dataset_no')?.trim()
    const versionNo = params.get('dataset_version')?.trim()
    const datasetId = params.get('dataset_id')?.trim() ?? ''
    const usageType = params.get('usage_type')?.trim() || undefined
    // 增/全初始值：仅显式 'false'（大小写不敏感）= 全；缺省/其余值一律 true = 增（保持旧行为）
    const addedOnly = params.get('added_only')?.trim().toLowerCase() !== 'false'
    if (!datasetNo || !versionNo) return null
    return { kind: 'dataset', datasetNo, versionNo, datasetId, usageType, addedOnly, frameSid }
  }
  const raw = params.get('raw')?.trim()
  if (!raw) return null
  // [DIAG] raw 拉取 400 排查：对比编码态原文与 URLSearchParams 解码结果
  // - 若 raw 仍含 %3A/%2F → 来源页双重编码，需再 decodeURIComponent 一次
  // - 若 search 里 raw= 后未编码（裸 & 直接截断）→ 来源页漏编码
  console.log('[entry][raw] location.search =', window.location.search)
  console.log('[entry][raw] parsed(已解码一次) =', raw)
  console.log('[entry][raw] 再解码一次(decodeURIComponent) =', (() => {
    try { return decodeURIComponent(raw) } catch { return '(解码失败)' }
  })())
  if (src === 'label') return { kind: 'label', rawUrl: raw, frameSid }
  if (src === 'standard') return { kind: 'standard', clipRoot: raw, frameSid }
  return null
}

/**
 * 独立运行态未登录占位页
 *
 * 无父域 Cookie 凭证、或会话刷新失败时展示：不渲染业务页面，避免满屏接口 401。
 * 仅在配置了门户地址（STANDALONE_AUTH_REQUIRED）时渲染。
 *
 * 恢复流程（门户登录页不支持外部绝对地址回跳，故采用新标签页登录 + 自动检测）：
 *   「前往登录页」在新标签页打开门户 → 登录成功时门户写入 .deepway-inc.com
 *   父域 Cookie（跨标签页共享）→ 本页轮询/回焦检测到凭证后整页重载恢复访问。
 */
function UnauthenticatedView() {
  const portalUrl = import.meta.env.VITE_PORTAL_URL!

  // 进入占位页时已失败的旧凭证快照（可能为空串）。
  // 防无限重载：只有检测到与旧值不同的新凭证（门户重新登录必然签发新 token）
  // 才允许重载；否则旧凭证 + 刷新失败会陷入「重载 → 失败 → 占位页 → 再重载」循环。
  const staleTokenRef = useRef(getAccessTokenFromCookie())

  /** 是否存在可用于恢复的新凭证（存在且不同于快照旧值） */
  const hasNewCredential = useCallback(() => {
    const token = getAccessTokenFromCookie()
    return token !== '' && token !== staleTokenRef.current
  }, [])

  // 自动检测：门户登录写入的父域 Cookie 跨标签页共享，
  // 轮询 + 回焦即检，检测到新凭证后整页重载（保证全量重新初始化，无残留状态）
  useEffect(() => {
    const check = () => {
      if (hasNewCredential()) window.location.reload()
    }
    const timer = window.setInterval(check, 3000)
    window.addEventListener('focus', check)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', check)
    }
  }, [hasNewCredential])

  return (
    <div className="flex h-screen w-screen flex-col items-center justify-center gap-4 bg-background text-foreground">
      <div className="text-lg font-medium">访问未授权</div>
      <div className="max-w-md text-center text-sm text-muted-foreground">
        当前会话缺少有效的门户认证凭证，或凭证已过期。请登录门户完成身份认证，系统将自动恢复访问。
      </div>
      <a
        href={portalUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground hover:bg-primary/90"
      >
        前往登录页
      </a>
    </div>
  )
}

/**
 * 独立运行态是否强制要求门户凭证。
 *
 * 未配置门户地址（如本地开发：localhost 不在 .deepway-inc.com 域下，
 * 天然读不到主应用父域 Cookie）时关闭门禁，维持现状——页面正常渲染，
 * 本地数据源可用，接口鉴权问题由调用方自行处理。
 */
const STANDALONE_AUTH_REQUIRED = Boolean(import.meta.env.VITE_PORTAL_URL)

/**
 * 应用根组件
 */
function App() {
  const entrySource = useMemo(() => parseEntrySource(), [])

  // Hash 路由（设计 A2）：pathless layout route 常驻 ViewerShell（MainLayout + ViewerPage），
  // index = 普通工作区，gt = GT 标注视图；CameraStage 留壳层，跨路由不卸载。
  // entrySource 解析一次恒稳 → router 仅创建一次；鉴权门禁留 RouterProvider 之上，覆盖所有路由。
  const router = useMemo(
    () =>
      createHashRouter([
        {
          element: <ViewerShell entrySource={entrySource} />,
          children: [
            { index: true, element: <NormalWorkspaceRoute /> },
            { path: 'gt', element: <GtAnnotationView /> },
          ],
        },
      ]),
    [entrySource],
  )

  // 独立运行态无凭证 / 会话失效 → 未登录兜底；嵌入态凭证由宿主 props 下发，不受影响
  const [unauthorized, setUnauthorized] = useState(
    () => STANDALONE_AUTH_REQUIRED && !isInWujie() && !hasPortalCredential()
  )
  useEffect(() => {
    if (!STANDALONE_AUTH_REQUIRED || isInWujie()) return
    return subscribeAuthState(() => setUnauthorized(true))
  }, [])

  if (unauthorized) return <UnauthenticatedView />

  return <RouterProvider router={router} />
}

export default App