// =====================================================================
// viewer.js — 可视化回放模块（从 app.js 拆分的独立模块）
//
// 职责：
//   1. 帧索引加载 / 后台渲染任务提交与轮询（/api/viewer/*）
//   2. FramePlayer：canvas + ImageBitmap 预解码流水线播放
//      fetch → blob → createImageBitmap(降采样) → LRU 缓存 → drawImage
//      解码与播放 tick 解耦：tick 只做位图搬运（GPU 路径，1~3ms），
//      高倍速下解码不会被取消，画面与进度严格同步，不冻结不丢帧。
//
// 对外 API（window.ViewerApp，由 app.js 调用）：
//   init(context)      context = { getDatasetRoot(): string,
//                                  fetchJson(url, options): Promise }
//   enter()            切入可视化模式（app.js setPageMode 调用）
//   leave()            切回标注模式（暂停播放与轮询，保留位图缓存）
//   onDatasetChanged() 数据集切换时重新加载
// =====================================================================
(function () {
  'use strict';

  const BASE_FPS = 10;               // 1x 倍速对应帧率
  const POLL_INTERVAL_MS = 1000;     // 渲染任务进度轮询间隔
  const DECODE_WIDTH = 1600;         // 解码宽度上限（与服务端帧产物 FRAME_MAX_WIDTH 一致）
  const MAX_BITMAPS = 20;            // LRU 位图缓存上限（约 90MB）
  const MAX_CONCURRENT_FETCHES = 6;  // 同时在途的帧下载/解码数
  const MAX_PENDING = 12;            // 排队中的解码任务上限
  const FORWARD_WINDOW_MIN = 10;     // 预取前向窗口下限（帧）
  const BACKWARD_WINDOW = 4;         // 预取后向窗口（帧）
  const EVICT_GUARD = 2;             // 驱逐保护圈：当前帧 ±2 不回收

  // -------------------------------------------------------------------
  // FramePlayer：帧序列播放内核（canvas 渲染 + 位图预解码）
  // -------------------------------------------------------------------
  class FramePlayer {
    constructor(canvas, options = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.onFrame = options.onFrame || null; // (index, total, playing) => void
      this.baseFps = options.baseFps || BASE_FPS;

      this.urls = [];
      this.version = 0;          // 源切换时 +1，废弃一切在途异步结果
      this.bitmaps = new Map();  // index -> ImageBitmap（Map 插入序即 LRU 序）
      this.failed = new Set();   // 加载失败帧，避免反复重试
      this.pending = new Map();  // index -> Promise<boolean>（去重）
      this.inFlight = 0;
      this.slotQueue = [];       // 并发信号量等待队列
      this.abort = null;

      this.index = 0;
      this.playing = false;
      this.speed = 1;
      this.timer = null;
      this.lastDrawn = null;
      this._waiting = false;   // 背压标记：等待下一帧解码期间不重复推进

      this._resizeObserver = new ResizeObserver(() => this._renderCurrent());
      this._resizeObserver.observe(canvas);
      // 兜底：即使样式表未命中 .viewer-stage canvas 规则（如缓存旧 CSS），
      // 内联样式也保证 canvas 撑满舞台，配合 _draw 的 contain 居中不再偏移
      canvas.style.width = '100%';
      canvas.style.height = '100%';
    }

    get total() { return this.urls.length; }

    /** 更换帧序列（数据集切换/首次加载）。keepIndex 仅用于同源刷新。 */
    setSources(urls) {
      this.version += 1;
      if (this.abort) this.abort.abort();
      this.abort = new AbortController();
      this._releaseBitmaps();
      this.pending.clear();
      this.slotQueue.length = 0;
      this.inFlight = 0;
      this.urls = urls;
      this.index = 0;
      this.lastDrawn = null;
      this._renderCurrent();
      this._prefetch();
      this._notify();
    }

    play() {
      if (!this.urls.length || this.playing) return;
      if (this.index >= this.urls.length - 1) this.index = 0;
      this.playing = true;
      this._restartTimer();
      this._notify();
    }

    pause() {
      if (!this.playing) return;
      this.playing = false;
      this._waiting = false;
      if (this.timer) { clearInterval(this.timer); this.timer = null; }
      this._notify();
    }

    toggle() { this.playing ? this.pause() : this.play(); }

    /** 倍速切换：只改 interval，解码流水线不受影响。 */
    setSpeed(speed) {
      this.speed = speed;
      if (this.playing) this._restartTimer();
    }

    seek(index) {
      if (!this.urls.length) return;
      this._waiting = false;
      this.index = Math.min(Math.max(0, index), this.urls.length - 1);
      this._renderCurrent();
      this._prefetch();
      this._notify();
    }

    step(delta) {
      this.pause();
      this.seek(this.index + delta);
    }

    destroy() {
      this.pause();
      this._resizeObserver.disconnect();
      if (this.abort) this.abort.abort();
      this._releaseBitmaps();
      this.pending.clear();
    }

    // -- 内部实现 -----------------------------------------------------

    _intervalMs() {
      return Math.max(20, Math.round(1000 / (this.baseFps * this.speed)));
    }

    _restartTimer() {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      if (!this.playing) return;
      this.timer = setInterval(() => this._tick(), this._intervalMs());
    }

    _tick() {
      if (!this.urls.length) { this.pause(); return; }
      if (this._waiting) return;
      const next = (this.index + 1) % this.urls.length;
      if (!this.bitmaps.has(next)) {
        // 背压：下一帧未就绪时画面与进度同步等待，解码完成后继续；
        // 加载失败的帧（resolve false）也直接推进跳过，避免死锁
        this._waiting = true;
        const myVersion = this.version;
        this._ensureBitmap(next).then(() => {
          this._waiting = false;
          if (this.playing && myVersion === this.version) {
            this._advance(next);
          }
        });
        this._prefetch();
        return;
      }
      this._advance(next);
    }

    _advance(next) {
      this.index = next;
      this._renderCurrent();
      this._prefetch();
      this._notify();
    }

    /** 绘制当前帧；缓存未命中时保持上一画面，解码完成后补画。 */
    _renderCurrent() {
      if (!this.urls.length) {
        this.lastDrawn = null;
        this._clearCanvas();
        return;
      }
      const bmp = this.bitmaps.get(this.index);
      if (bmp) {
        this.lastDrawn = bmp;
        this._draw(bmp);
        return;
      }
      if (this.lastDrawn) this._draw(this.lastDrawn);
      this._ensureBitmap(this.index).then((ready) => {
        // 版本校验：解码期间可能已切换数据集
        if (ready && this.bitmaps.has(this.index)) {
          this._renderCurrent();
        }
      });
    }

    /** 等比 contain 绘制，backing store 跟随 DPR 与 CSS 尺寸。 */
    _draw(bmp) {
      const dpr = window.devicePixelRatio || 1;
      const cssW = this.canvas.clientWidth || 1;
      const cssH = this.canvas.clientHeight || 1;
      const targetW = Math.max(1, Math.round(cssW * dpr));
      const targetH = Math.max(1, Math.round(cssH * dpr));
      if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
        this.canvas.width = targetW;
        this.canvas.height = targetH;
      }
      const ctx = this.ctx;
      ctx.clearRect(0, 0, targetW, targetH);
      const scale = Math.min(targetW / bmp.width, targetH / bmp.height);
      const w = Math.round(bmp.width * scale);
      const h = Math.round(bmp.height * scale);
      ctx.drawImage(bmp, Math.round((targetW - w) / 2), Math.round((targetH - h) / 2), w, h);
    }

    _clearCanvas() {
      const dpr = window.devicePixelRatio || 1;
      const targetW = Math.max(1, Math.round((this.canvas.clientWidth || 1) * dpr));
      const targetH = Math.max(1, Math.round((this.canvas.clientHeight || 1) * dpr));
      if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
        this.canvas.width = targetW;
        this.canvas.height = targetH;
      }
      this.ctx.clearRect(0, 0, targetW, targetH);
    }

    /** 保证 index 的位图可用（去重、并发限流、版本守卫）。 */
    _ensureBitmap(i) {
      if (this.bitmaps.has(i)) return Promise.resolve(true);
      if (this.failed.has(i)) return Promise.resolve(false);
      if (this.pending.has(i)) return this.pending.get(i);
      const task = this._fetchBitmap(i);
      this.pending.set(i, task);
      task.finally(() => this.pending.delete(i));
      return task;
    }

    async _fetchBitmap(i) {
      const myVersion = this.version;
      try {
        while (this.inFlight >= MAX_CONCURRENT_FETCHES) {
          await new Promise((resolve) => this.slotQueue.push(resolve));
        }
        this.inFlight += 1;
        const resp = await fetch(this.urls[i], { signal: this.abort.signal });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const blob = await resp.blob();
        const bmp = await createImageBitmap(blob, {
          resizeWidth: DECODE_WIDTH,
          resizeQuality: 'medium',
        });
        if (myVersion !== this.version) {
          bmp.close();
          return false;
        }
        this.bitmaps.set(i, bmp);
        this._evict();
        return true;
      } catch (error) {
        if (error && error.name !== 'AbortError' && myVersion === this.version) {
          this.failed.add(i);
        }
        return false;
      } finally {
        this.inFlight -= 1;
        const next = this.slotQueue.shift();
        if (next) next();
      }
    }

    /** LRU 驱逐：超出上限时按插入序回收保护圈外的位图。 */
    _evict() {
      const total = this.urls.length;
      while (this.bitmaps.size > MAX_BITMAPS) {
        let evicted = false;
        for (const key of this.bitmaps.keys()) {
          const direct = Math.abs(key - this.index);
          const ring = total ? total - direct : direct;
          if (Math.min(direct, ring) <= EVICT_GUARD) continue;
          const bmp = this.bitmaps.get(key);
          if (bmp === this.lastDrawn) continue;
          this.bitmaps.delete(key);
          bmp.close();
          evicted = true;
          break;
        }
        if (!evicted) break;
      }
    }

    /** 滑动窗口预取：前向优先（窗口随倍速扩大），次向后向。 */
    _prefetch() {
      const total = this.urls.length;
      if (!total) return;
      const forward = Math.min(
        MAX_BITMAPS - BACKWARD_WINDOW - 1,
        Math.max(FORWARD_WINDOW_MIN, Math.ceil(this.baseFps * this.speed)),
      );
      const order = [];
      for (let k = 1; k <= forward; k += 1) order.push((this.index + k) % total);
      for (let k = 1; k <= BACKWARD_WINDOW; k += 1) order.push((this.index - k + total) % total);
      for (const i of order) {
        if (this.bitmaps.has(i) || this.failed.has(i)) continue;
        if (this.pending.size >= MAX_PENDING) break;
        this._ensureBitmap(i);
      }
    }

    _releaseBitmaps() {
      for (const bmp of this.bitmaps.values()) bmp.close();
      this.bitmaps.clear();
      this.failed.clear();
    }

    _notify() {
      if (this.onFrame) this.onFrame(this.index, this.total, this.playing);
    }
  }

  // -------------------------------------------------------------------
  // ViewerApp：模块级 UI 与数据流（索引加载、任务轮询、控件绑定）
  // -------------------------------------------------------------------
  const els = {};
  const viewerState = {
    active: false,
    loadToken: 0,   // 竞态防护：数据集切换后旧任务的回调全部作废
    taskId: '',
    version: '',    // 帧索引 generated_at，用作帧 URL 缓存版本戳
    subMode: 'merged', // 'merged'（合并车道线回放，默认）| 'ego'（单帧标注回放）
  };

  let appCtx = null;   // { getDatasetRoot, fetchJson }
  let player = null;
  let pollTimer = null;

  function bindDom() {
    const ids = [
      'viewerCanvas', 'viewerStageOverlay', 'viewerProgressTitle', 'viewerProgressBar',
      'viewerProgressText', 'viewerStatsBadge', 'viewerPlayBtn', 'viewerPrevFrameBtn',
      'viewerNextFrameBtn', 'viewerProgressInput', 'viewerFrameLabel', 'viewerSpeedSelect',
      'viewerRegenerateBtn', 'viewerSummary', 'viewerSubModeBtn',
    ];
    for (const id of ids) els[id] = document.getElementById(id);
  }

  /** 当前回放模式对应的后端 API 前缀：viewer（合并）| viewer_ego（单帧）。 */
  function apiPrefix() {
    return viewerState.subMode === 'ego' ? 'viewer_ego' : 'viewer';
  }

  function frameUrl(index) {
    const root = appCtx.getDatasetRoot();
    return `/api/${apiPrefix()}/frame?dataset=${encodeURIComponent(root)}&index=${index}`
      + `&v=${encodeURIComponent(viewerState.version)}`;
  }

  function setSummary(text) { els.viewerSummary.textContent = text; }

  function showOverlay(title, text, progress) {
    els.viewerStageOverlay.hidden = false;
    els.viewerProgressTitle.textContent = title;
    els.viewerProgressText.textContent = text || '';
    if (typeof progress === 'number') {
      els.viewerProgressBar.style.width = `${Math.min(100, Math.max(0, progress))}%`;
    }
  }

  function hideOverlay() {
    els.viewerStageOverlay.hidden = true;
    els.viewerProgressBar.style.width = '0%';
  }

  function updateControls() {
    const total = player ? player.total : 0;
    els.viewerProgressInput.min = 0;
    els.viewerProgressInput.max = Math.max(0, total - 1);
    els.viewerProgressInput.value = 0;
    els.viewerFrameLabel.textContent = total ? `1 / ${total}` : '0 / 0';
    els.viewerPlayBtn.textContent = '播放';
    els.viewerPlayBtn.disabled = total === 0;
  }

  // -- 数据流 ---------------------------------------------------------

  /** 数据集变化或切入可视化模式的统一入口：停旧任务后重新加载。 */
  function reload() {
    const datasetRoot = appCtx.getDatasetRoot();
    if (!datasetRoot) {
      setSummary('请先选择数据集');
      showOverlay('未加载数据集', '在顶部输入数据路径并扫描后进入回放。');
      return;
    }
    // 全景与 clip 数据集均支持回放：后端按数据集类型分发 payload 组装策略，
    // 全景模式下投影的是全景标注（无合并步骤），缓存位于 <全景目录>/viewer_frames/
    player.pause();
    stopPolling();
    viewerState.loadToken += 1;
    viewerState.taskId = '';
    player.setSources([]);
    updateControls();
    showOverlay('加载回放数据…', '', 0);
    loadFramesIndex(viewerState.loadToken);
  }

  async function loadFramesIndex(token) {
    const datasetRoot = appCtx.getDatasetRoot();
    if (!datasetRoot) {
      showOverlay('未加载数据集', '在顶部输入数据路径并扫描后进入回放。');
      return;
    }
    try {
      const payload = await appCtx.fetchJson(
        `/api/${apiPrefix()}/frames?dataset=${encodeURIComponent(datasetRoot)}`,
      );
      onFramesReady(payload, token);
    } catch (error) {
      if (error && (error.status === 404 || /404/.test(String(error.message)))) {
        await prepare(false, token);
        return;
      }
      if (token === viewerState.loadToken) {
        showOverlay('读取帧失败', (error && error.message) || String(error));
      }
    }
  }

  async function prepare(force, token) {
    const datasetRoot = appCtx.getDatasetRoot();
    if (!datasetRoot) {
      showOverlay('未加载数据集', '在顶部输入数据路径并扫描后进入回放。');
      return;
    }
    if (token !== viewerState.loadToken) return;
    showOverlay('准备回放数据…',
      viewerState.subMode === 'ego' ? '正在渲染单帧标注…' : '正在合并并渲染帧序列…', 0);
    try {
      const task = await appCtx.fetchJson(`/api/${apiPrefix()}/prepare`, {
        method: 'POST',
        body: JSON.stringify({ dataset_root: datasetRoot, force: !!force }),
      });
      if (token !== viewerState.loadToken) return;
      viewerState.taskId = task.task_id;
      if (task.status === 'done' && task.cached) {
        await loadFramesIndex(token);
      } else {
        startPolling(token);
      }
    } catch (error) {
      if (token === viewerState.loadToken) {
        showOverlay('启动失败', (error && error.message) || String(error));
      }
    }
  }

  function startPolling(token) {
    stopPolling();
    pollTimer = setInterval(() => pollStatus(token), POLL_INTERVAL_MS);
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  async function pollStatus(token) {
    if (token !== viewerState.loadToken || !viewerState.taskId) {
      stopPolling();
      return;
    }
    try {
      const status = await appCtx.fetchJson(`/api/${apiPrefix()}/status/${viewerState.taskId}`);
      const progress = typeof status.progress === 'number' ? status.progress : 0;
      const title = status.status === 'merging' ? '合并车道线…'
        : (status.status === 'rendering'
          ? (viewerState.subMode === 'ego' ? '渲染单帧标注…' : '渲染帧序列…')
          : (status.status === 'done' ? '完成' : status.status));
      if (token === viewerState.loadToken) {
        showOverlay(title, status.message || '', progress);
      }
      if (status.status === 'done') {
        stopPolling();
        hideOverlay();
        await loadFramesIndex(token);
      } else if (status.status === 'error' || status.status === 'cancelled') {
        stopPolling();
        if (token === viewerState.loadToken) {
          showOverlay(status.status === 'error' ? '任务失败' : '已取消',
            status.error || status.message || '未知错误', 0);
        }
      }
    } catch (error) {
      stopPolling();
      if (token === viewerState.loadToken) {
        showOverlay('查询状态失败', (error && error.message) || String(error), 0);
      }
    }
  }

  function onFramesReady(payload, token) {
    if (token !== viewerState.loadToken) return;
    const frames = Array.isArray(payload.frames) ? payload.frames : [];
    if (!frames.length) {
      player.setSources([]);
      updateControls();
      showOverlay('无可用帧', 'front_wide_camera 目录为空或数据集未准备完成。');
      return;
    }
    viewerState.version = payload.generated_at || String(token);
    player.setSources(frames.map((f) => frameUrl(f.index)));
    updateControls();
    const frameCount = payload.frame_count || frames.length;
    const projected = payload.projected_frame_count || 0;
    const datasetRoot = appCtx.getDatasetRoot();
    if (viewerState.subMode === 'ego') {
      els.viewerStatsBadge.textContent = `单帧标注 · ${projected}/${frameCount} 帧投影`;
      setSummary(`共 ${frameCount} 帧单帧标注（含投影 ${projected} 帧），缓存于 ${datasetRoot}/cache/。`);
    } else {
      const stats = payload.merged_stats || {};
      els.viewerStatsBadge.textContent =
        `${stats.clip_count || 0} clip · ${stats.lane_instance_count || 0} lane · `
        + `${stats.curb_instance_count || 0} curb · ${projected}/${frameCount} 帧投影`;
      setSummary(`共 ${frameCount} 帧（含投影 ${projected} 帧），已合并 ${stats.clip_count || 0} 个 clip。`);
    }
    hideOverlay();
  }

  // -- 控件绑定 -------------------------------------------------------

  function onPlayerFrame(index, total, playing) {
    els.viewerProgressInput.value = index;
    els.viewerFrameLabel.textContent = total ? `${index + 1} / ${total}` : '0 / 0';
    els.viewerPlayBtn.textContent = playing ? '暂停' : '播放';
  }

  function currentSpeed() {
    return parseFloat(els.viewerSpeedSelect.value || '1') || 1;
  }

  /** 根据当前 subMode 刷新切换按钮的文案与高亮状态。 */
  function syncSubModeButton() {
    const ego = viewerState.subMode === 'ego';
    els.viewerSubModeBtn.textContent = ego ? '合并回放' : '单帧标注';
    els.viewerSubModeBtn.classList.toggle('active', ego);
    els.viewerSubModeBtn.setAttribute('aria-pressed', ego ? 'true' : 'false');
    els.viewerSubModeBtn.setAttribute('title', ego ? '切换到合并车道线回放' : '切换到单帧标注回放');
  }

  function attachHandlers() {
    els.viewerPlayBtn.addEventListener('click', () => player.toggle());
    els.viewerPrevFrameBtn.addEventListener('click', () => player.step(-1));
    els.viewerNextFrameBtn.addEventListener('click', () => player.step(1));
    els.viewerProgressInput.addEventListener('input', (event) => {
      player.pause();
      player.seek(parseInt(event.target.value, 10) || 0);
    });
    els.viewerSpeedSelect.addEventListener('change', () => player.setSpeed(currentSpeed()));
    els.viewerSubModeBtn.addEventListener('click', () => {
      viewerState.subMode = viewerState.subMode === 'ego' ? 'merged' : 'ego';
      syncSubModeButton();
      reload();
    });
    els.viewerRegenerateBtn.addEventListener('click', async () => {
      player.pause();
      const datasetRoot = appCtx.getDatasetRoot();
      if (!datasetRoot) {
        showOverlay('未加载数据集', '在顶部输入数据路径并扫描后进入回放。');
        return;
      }
      viewerState.loadToken += 1;
      stopPolling();
      await prepare(true, viewerState.loadToken);
    });

    window.addEventListener('keydown', (event) => {
      if (!viewerState.active) return;
      const target = event.target;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (event.key === ' ') {
        event.preventDefault();
        player.toggle();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        player.step(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        player.step(1);
      }
    });
  }

  // -- 对外 API -------------------------------------------------------

  window.ViewerApp = {
    init(context) {
      appCtx = context;
      bindDom();
      player = new FramePlayer(els.viewerCanvas, {
        baseFps: BASE_FPS,
        onFrame: onPlayerFrame,
      });
      attachHandlers();
      syncSubModeButton();
      updateControls();
    },

    enter() {
      viewerState.active = true;
      reload();
    },

    leave() {
      viewerState.active = false;
      player.pause();
      stopPolling();
    },

    onDatasetChanged() {
      // 可视化模式下立即刷新；标注模式下留待 enter() 兜底
      if (viewerState.active) {
        reload();
      }
    },
  };
})();
