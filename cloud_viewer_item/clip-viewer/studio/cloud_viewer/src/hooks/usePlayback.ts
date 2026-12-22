/**
 * 播放循环 Hook
 *
 * 职责：
 *   1. 用 requestAnimationFrame 驱动帧推进
 *   2. 时间累加器保证固定帧率（10Hz = 100ms/帧）
 *   3. 跳过不可播放的帧（如不完整帧）
 *   4. 到达末帧自动停止
 *   5. 暂停/组件卸载时清理 rAF
 *   6. 图片就绪门控：下一帧图片未加载完成时不推进，避免黑屏（A 方案）
 *   7. 停滞降级：连续 STALL_TIMEOUT 内无法推进时通知外部，可降帧率或暂停
 *
 * React 设计要点：
 *   - isPlaying/isWaiting 收敛到 store.frameClock（引擎读写 store，UI 经 store 订阅，单一事实源）
 *   - onAdvance / isFramePlayable / isFrameReady 用 ref 镜像（避免依赖变化导致循环重启）
 *   - nextFrameRef 内部维护"下一帧"，避免 React state 异步更新导致的重复推进
 *   - 外部 currentFrameIndex 变化（手动选帧）时通过 useEffect 同步 ref
 *   - totalFrames 变化（数据集切换）时自动停止
 *
 * @module hooks/usePlayback
 */

import { useCallback, useEffect, useRef } from 'react'

import { useViewerStore } from '../store/useViewerStore'

/** 帧间隔（ms）：10fps = 100ms/帧
 *  配合主相机 LRU 300 + 批 7 + 起播门槛 50（详见 useFramePlayer.ts）：
 *  起播前已有 50 帧连续就绪，播放中靠水位线 4 帧续传 */
const FRAME_INTERVAL = 100
/** 单次循环最多连续跳过的帧数（防止数据异常导致死循环） */
const MAX_SKIPS_PER_TICK = 50
/** 软等待超时（ms）：下一帧未就绪时最多等待此时长，超时则强制推进（接受偶发黑屏换取不停顿）
 *  150ms 覆盖前端 fetch+blob+解码链路 25ms 的 6 倍余量 */
const SOFT_WAIT_TIMEOUT = 150
/** 连续软等待超时次数阈值：达到后触发 onStall（外部可降帧率或暂停）
 *  3 次 × 150ms = 450ms 持续无法推进，视为网络异常 */
const STALL_COUNT_THRESHOLD = 3

export interface PlaybackController {
  /** 是否正在播放（响应式 state，UI 可直接消费） */
  isPlaying: boolean
  /** 是否因缓存未就绪而处于等待（仅 strictWait 模式有意义） */
  isWaiting: boolean
  /** 开始播放（末帧时无效） */
  play: () => void
  /** 暂停 */
  pause: () => void
  /** 切换播放/暂停 */
  toggle: () => void
}

/**
 * 播放循环 Hook
 *
 * @param totalFrames 总帧数
 * @param currentFrameIndex 当前帧索引（受控，由父组件管理）
 * @param onAdvance 帧推进回调，参数为下一帧索引
 * @param isFramePlayable 帧是否可播放（如不完整帧返回 false），默认全部可播放
 * @param isFrameReady 帧图片是否已就绪（同步检查缓存），默认全部就绪
 * @param onStall 停滞回调：下一帧连续等待超过 STALL_TIMEOUT 仍未就绪时触发
 * @param frameInterval 基础帧间隔（ms）：普通 100（10fps）/ GT 500（2Hz 关键帧步率，设计 §4.7）
 * @param maxSkipsPerTick 单次循环最多连续跳过的帧数：GT 稀疏关键帧须 ≥ 派生最大相邻间隔（自适应守卫）
 * @returns 播放控制器（含响应式 isPlaying）
 */
export function usePlayback(
  totalFrames: number,
  currentFrameIndex: number,
  onAdvance: (nextIndex: number) => void,
  isFramePlayable: (frameIndex: number) => boolean = () => true,
  isFrameReady: (frameIndex: number) => boolean = () => true,
  onStall: (stalledFrame: number) => void = () => {},
  strictWait: boolean = false,
  resumeReady: (frameIndex: number) => boolean = () => true,
  speed: number = 1,
  frameInterval: number = FRAME_INTERVAL,
  maxSkipsPerTick: number = MAX_SKIPS_PER_TICK,
): PlaybackController {
  // 响应式态收敛到 store.frameClock（单一事实源）：引擎读写 store，UI 经 store 订阅。
  // setIsPlaying/setIsWaiting 为 store 稳定 action（恒等不变），列入 deps 不改变回调稳定性。
  const isPlaying = useViewerStore((s) => s.isPlaying)
  const isWaiting = useViewerStore((s) => s.isWaiting)
  const setIsPlaying = useViewerStore((s) => s.setIsPlaying)
  const setIsWaiting = useViewerStore((s) => s.setIsWaiting)

  // rAF 句柄
  const rafIdRef = useRef<number | null>(null)

  // 回调 ref：避免依赖变化导致 loop 重启
  const onAdvanceRef = useRef(onAdvance)
  onAdvanceRef.current = onAdvance
  const isFramePlayableRef = useRef(isFramePlayable)
  isFramePlayableRef.current = isFramePlayable
  const isFrameReadyRef = useRef(isFrameReady)
  isFrameReadyRef.current = isFrameReady
  const onStallRef = useRef(onStall)
  onStallRef.current = onStall
  const strictWaitRef = useRef(strictWait)
  strictWaitRef.current = strictWait
  const resumeReadyRef = useRef(resumeReady)
  resumeReadyRef.current = resumeReady
  // 倍速镜像：变速即时生效（loop 内每 tick 读取），不重启循环
  const speedRef = useRef(speed)
  speedRef.current = speed
  // 基础节拍 / 跳过上限镜像：不重启循环（范式 speedRef）。
  // 二者仅在 GT 进入/退出、版本切换时变化（均为暂停边界或离散事件，passive effect
  // 先于下一 rAF tick 刷新），故用 effect 同步而非 render 期写 ref（避免新增 react-hooks/refs 告警）
  const frameIntervalRef = useRef(frameInterval)
  const maxSkipsRef = useRef(maxSkipsPerTick)
  useEffect(() => {
    frameIntervalRef.current = frameInterval
    maxSkipsRef.current = maxSkipsPerTick
  }, [frameInterval, maxSkipsPerTick])
  // 内部等待标记（rAF 循环内同步读取，避免 stale closure）
  const waitingRef = useRef(false)

  // 内部"下一帧"计数器：rAF 循环内同步推进，不受 React state 异步更新影响
  // 避免同一帧被推进多次（React 18 批处理导致 currentFrameIndex 未及时回写）
  const nextFrameRef = useRef(currentFrameIndex)

  // 外部帧变化（手动选帧/切换相机重置）时同步内部计数器
  useEffect(() => {
    nextFrameRef.current = currentFrameIndex
  }, [currentFrameIndex])

  // 取消循环（不触发渲染，纯清理）
  const cancelLoop = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current)
      rafIdRef.current = null
    }
  }, [])

  // 停止：取消循环 + 更新 state（触发 UI 重渲染）
  const stop = useCallback(() => {
    cancelLoop()
    waitingRef.current = false
    setIsWaiting(false)
    setIsPlaying(false)
  }, [cancelLoop, totalFrames, setIsPlaying, setIsWaiting])

  // 启动循环
  const start = useCallback(() => {
    // 已在播放 或 已到末帧
    if (rafIdRef.current !== null) return
    if (nextFrameRef.current >= totalFrames - 1) {
      return
    }

    setIsPlaying(true)

    let lastTime = performance.now()
    let accumulator = 0
    // 软等待追踪：记录等待开始时间和连续超时计数
    let stallSince: number | null = null
    let stalledFrame: number | null = null
    let stallCount = 0

    const loop = (now: number) => {
      const dt = now - lastTime
      lastTime = now
      accumulator += dt

      // 累加到一帧间隔时推进（while 处理积压：页面卡过后不丢帧）
      // 倍速：帧间隔 = frameInterval/speed（普通 100ms / GT 500ms），与视频 playbackRate 同速
      const interval = frameIntervalRef.current / (speedRef.current > 0 ? speedRef.current : 1)
      while (accumulator >= interval) {
        accumulator -= interval

        // 跳过不可播放的帧（如不完整帧 / GT 非关键帧），最多跳过 maxSkipsPerTick 防止死循环
        let next = nextFrameRef.current + 1
        let skips = 0
        while (next < totalFrames && !isFramePlayableRef.current(next) && skips < maxSkipsRef.current) {
          next++
          skips++
        }

        // 到达末帧 或 连续跳过太多：停止
        if (next >= totalFrames || skips >= maxSkipsRef.current) {
          stop()
          return
        }

        if (strictWaitRef.current) {
          // 次相机严格等待：下一帧未就绪则停住不推进（不强制跳帧）；
          // 已进入等待后，需 resumeReady（如连续 18 帧可播）才恢复
          const ready = isFrameReadyRef.current(next)
          if (!ready) {
            if (!waitingRef.current) {
              waitingRef.current = true
              setIsWaiting(true)
            }
            break
          }
          if (waitingRef.current && !resumeReadyRef.current(next)) {
            break
          }
          if (waitingRef.current) {
            waitingRef.current = false
            setIsWaiting(false)
          }
        } else if (!isFrameReadyRef.current(next)) {
          // A 方案改进：软等待门控
          // 下一帧图片未就绪 → 最多等 SOFT_WAIT_TIMEOUT，超时则强制推进（接受偶发黑屏换取不停顿）
          // 首次进入等待：记录起点
          if (stallSince === null) {
            stallSince = now
            stalledFrame = next
          }

          const waited = now - stallSince
          if (waited < SOFT_WAIT_TIMEOUT) {
            // 软等待未超时：break 等下个 rAF 再试
            break
          }

          // 软等待超时：强制推进（接受黑屏）
          stallCount++
          if (stallCount >= STALL_COUNT_THRESHOLD) {
            // 连续超时达阈值：触发 onStall（外部可降帧率或暂停）
            console.warn(`[usePlayback][loop] onStall fired stalledFrame=${stalledFrame} next=${next} stallCount=${stallCount}`)
            onStallRef.current(stalledFrame ?? next)
            // 重置计数，避免重复触发
            stallCount = 0
            stallSince = now
          }
          // 强制推进，进入下方 nextFrameRef 更新逻辑
        } else {
          // 已就绪：重置停滞追踪
          stallSince = null
          stalledFrame = null
          stallCount = 0
        }

        nextFrameRef.current = next
        onAdvanceRef.current(next)
      }

      rafIdRef.current = requestAnimationFrame(loop)
    }

    rafIdRef.current = requestAnimationFrame(loop)
  }, [totalFrames, stop, setIsPlaying, setIsWaiting])

  const play = useCallback(() => {
    // rafIdRef 非空表示已在播放
    if (rafIdRef.current !== null) return
    start()
  }, [start])

  const pause = useCallback(() => {
    stop()
  }, [stop])

  const toggle = useCallback(() => {
    if (rafIdRef.current !== null) {
      stop()
    } else {
      start()
    }
  }, [start, stop])

  // 组件卸载时清理
  useEffect(() => {
    return () => cancelLoop()
  }, [cancelLoop])

  // totalFrames 变化（数据集切换）时停止
  useEffect(() => {
    if (rafIdRef.current !== null) stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalFrames])

  return { isPlaying, isWaiting, play, pause, toggle }
}