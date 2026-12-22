/**
 * GtFailureToast —— GT 帧级失败聚合节流（设计 §4.9 F3 / M4-7，纯类，无 React）
 *
 * <p>把 debounce 窗口内的多帧失败聚合为一条 toast「N 帧 GT 加载失败」：
 * surfaced 去重（同帧不重复提示）；首失败起 debounceMs 定时器，到期 flush
 * 聚合 pending；frameChanged 切帧重置计数（surfaced 保留，回旧失败帧不重弹）；
 * versionChanged 切版本全清（新版本失败重新提示）。避免 2Hz 播放连弹
 * （showToast 同文案 4s 去重为最后兜底）。
 *
 * @module pages/GtAnnotationPage/gt/gtFailureToast
 */

/** 默认 debounce 窗口（ms）：聚合同一帧供给窗口内的失败 burst */
const DEFAULT_DEBOUNCE_MS = 400

export class GtFailureToast {
  private readonly emit: (msg: string) => void
  private readonly debounceMs: number
  /** 聚合文案标签（GT / 点云） */
  private readonly label: string
  /** 已提示帧（同版本内去重；versionChanged 清空） */
  private readonly surfaced = new Set<number>()
  /** 当前窗口待聚合失败数 */
  private pending = 0
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(emit: (msg: string) => void, debounceMs = DEFAULT_DEBOUNCE_MS, label = 'GT') {
    this.emit = emit
    this.debounceMs = debounceMs
    this.label = label
  }

  /** 帧失败入口：同帧去重；首失败起 debounce 定时器 */
  failed(realIndex: number): void {
    if (this.surfaced.has(realIndex)) return
    this.surfaced.add(realIndex)
    this.pending++
    if (this.timer === null) {
      this.timer = setTimeout(() => this.flush(), this.debounceMs)
    }
  }

  /** 切帧：重置 pending 计数 + 清定时器（surfaced 保留，同帧不重复） */
  frameChanged(): void {
    this.pending = 0
    this.clearTimer()
  }

  /** 切版本：清 surfaced + pending + 定时器（新版本失败重新提示） */
  versionChanged(): void {
    this.surfaced.clear()
    this.pending = 0
    this.clearTimer()
  }

  /** 卸载：清定时器（不 flush） */
  dispose(): void {
    this.clearTimer()
    this.pending = 0
    this.surfaced.clear()
  }

  // ===== 内部 =====

  private flush(): void {
    this.timer = null
    if (this.pending > 0) {
      this.emit(`${this.pending} 帧 ${this.label} 加载失败`)
      this.pending = 0
    }
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }
}