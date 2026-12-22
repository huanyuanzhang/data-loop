# GT 页 BOS 加载超时 —— 企业级优化方案

> 关联调试记录：debug-bos-gt-load-fail.md（根因已量化确认）
> 范围：仅 GT 标注页加载链路（GtFrameLoader / GtPcdLoader / useGtFrame / GtMainView / bosDirect）。
> 红线：不改普通视图 / 播放门控语义 / 零改动模块；不扩大影响范围。

## 一、根因（量化确认）

快速连点「下一帧」时：
1. **请求堆积无取消**：每次 seek 触发 ±2 预取（5 GT JSON + 5×N PCD），seek 不取消陈旧在途请求 → 在途峰值 **59**。
2. **连接饱和 + 队头阻塞**：浏览器同 origin 仅 **6** 连接；3MB PCD Range GET 长时间占连接，30KB GT JSON 与队尾 PCD 排队。
3. **超时语义错误**：10s 超时从 `load()` 调用即计时（含排队等待），非从实际传输开始；GT 超时**不 abort** 在途请求 → 僵尸请求继续占连接。
4. **失败哨兵永久化 + toast 刷屏**：transient 拥塞被当永久失败，反复弹「N 帧 GT/点云 加载失败」。

证据：GT 19 请求最终全 200，但 10 帧排队 9983~10779ms 被判超时；PCD 52 帧恰在 10002ms 被 abort；inflight 59≫6。

## 二、设计原则

- **取消优先于重试**：导航即失效陈旧请求，先释放连接再谈加载。
- **受控并发 + 优先级**：JS 层调度取代浏览器无序排队；小请求/当前帧优先。
- **超时度量真实传输**：排队时间不计入传输超时；超时必 abort。
- **区分瞬时与永久失败**：拥塞可重试，404 才哨兵。
- **可观测**：结构化指标取代临时 console.log。

## 三、分层方案

### L0 传输层核查（决定性前置）
- **核查 BOS 是否支持 HTTP/2**：若 `adc-data-process-prod.bj.bcebos.com` 支持 H2，多请求复用单连接，**6 连接上限消失**，队头阻塞大幅缓解。用 `curl -I --http2` 或 DevTools Network Protocol 列确认。
  - 若 H2 可用：优先确保 fetch 走 H2（浏览器自动协商），并发限制可放宽，方案重心转向取消+优先级。
  - 若仅 HTTP/1.1：必须做 L2 受控并发。

### L1 请求生命周期 / 取消（治本，P0）
- 引入**导航代际 navGeneration**（独立于版本 epoch）：每次 seek 递增；在途请求标记代际，旧代际结果丢弃**并 abort**（释放连接）。
- **预取防抖**：当前帧 load 立即执行；±2 预取在最后一次 seek 后 debounce ~120ms 再发，连点中间态不预取。
- 复用现有 AbortController，把 seek 取消接进去。

### L2 受控并发 + 优先级调度（核心，P1）
- **全局并发信号量**：BOS 请求最大并发 4~5（留余量），超出在 JS 队列等待（可控、可取消、可排序），而非浏览器无序排队。
- **优先级队列**：
  - P0 当前帧 GT JSON（小、延迟敏感）
  - P1 当前帧 PCD（选中 lidar）
  - P2 预取 GT / PCD（低优先，导航移动时直接丢弃未启动的队列项）
- GT 与 PCD 分优先级 lane，杜绝大传输饿死小请求。

### L3 超时语义修正（正确性，P0）
- 超时计时起点改为**实际开始传输**（获取信号量 / fetch 发起后），排队等待单独设较宽 queue-timeout。
- **GT 超时也 abort** 在途请求（对齐 PCD），消除僵尸连接。
- 按 payload 自适应超时：PCD（MB 级）与 GT（KB 级）不同预算。

### L4 重试 / 韧性（P2）
- 失败分类：transient（timeout/拥塞/5xx）→ 可重试 + 指数退避 + jitter（上限 2~3 次）；permanent（404/schema）→ 哨兵。
- 用户重访 / 显式刷新允许重试 transient 帧，而非永久 []。
- **toast 抑制**：导航未 settle 期间不弹失败 toast；settle 后聚合一次；避免连点刷屏。

### L5 预取策略（效率，P2）
- **方向感知**：向前连点时只预取后续帧（非对称 ±2），减少浪费。
- 快速导航时缩小窗口，空闲时恢复。
- PCD LRU=5 在快速导航下易抖动 → 导航感知淘汰或适度扩容。

### L6 可观测性（企业级，P3）
- 结构化指标模块（可开关）：queue depth / queue wait / transfer time / timeout rate / abort rate / 分类成功率。
- 移除临时 console.log 插桩，统一走指标模块；超时率阈值告警。

## 四、分阶段落地

| 阶段 | 内容 | 风险 | 收益 |
|---|---|---|---|
| P0 | L1 取消+防抖 / L3 超时修正+GT abort | 低 | 消除堆积与僵尸连接，超时率骤降 |
| P1 | L2 信号量+优先级队列 | 中 | 根治队头阻塞，GT 不再饿死 |
| P2 | L4 重试+toast 抑制 / L5 方向预取 | 中 | 韧性与体验 |
| P3 | L0 H2 核查落地 / L6 指标模块 | 低 | 架构优化与可观测 |

## 五、验证

- 单测：调度器并发上限 / 优先级 / 取消代际 / 超时起点 / 重试分类。
- 浏览器冒烟（BOS prod）：快速连点 20 次，断言 inflight ≤ 上限、GT 超时率≈0、PCD 超时显著下降、toast 不刷屏。
- 门禁：build + vitest + eslint 零新增。

## 六、影响范围与红线

- 改动文件：GtFrameLoader.ts / GtPcdLoader.ts / useGtFrame.ts / GtMainView.tsx / bosDirect.ts（+ 新增调度器模块）。
- 不动：普通视图 useFramePlayer / MultiPointCloudViewer / projection / 播放门控语义 / 后端。
- 临时插桩 console.log 在 P3 统一清理。

## 七、P1 落地设计（细化）

> 对应 L2 受控并发 + 优先级调度。基于 P0 已落地代码（navGeneration / beginNavigation / signal 透传 / 预取防抖）细化。

### 7.1 接入边界（关键决策）

调度器只网关**真正的网络发起点**，不碰 LRU / 去重 / 哨兵 / 播放门控逻辑：
- GT：`GtFrameLoader.rawFetch`（bosRequest / 本地 fetch）
- PCD：`GtPcdLoader.fetchBuffer`（fetchMemberBufferDirect / fetchLabelBufferDirect / fetch）

`annotationBosApi.ts` / `bosDirect.ts` **零改动**（signal 已透传，调度在 loader 侧包一层）。GT 与 PCD 两个 loader **共享同一调度器实例**（按 clipRoot），经 deps 注入保持纯类可测。新增 `gt/gtFetchScheduler.ts` 导出 `GtFetchScheduler` + 按 clip 取实例的 `acquireGtScheduler(clipRoot)`；useGtFrame 与 GtMainView 各取同一实例注入。

### 7.2 调度器接口

```ts
export enum GtFetchPriority {
  CurrentGt = 0,   // 当前帧 GT JSON（小、延迟敏感）
  CurrentPcd = 1,  // 当前帧选中 lidar PCD
  PrefetchGt = 2,
  PrefetchPcd = 3,
}

export interface GtFetchScheduler {
  run<T>(o: {
    priority: GtFetchPriority
    signal: AbortSignal
    queueTimeoutMs?: number                   // 排队上限，默认 15s
    task: (signal: AbortSignal) => Promise<T> // 拿到槽位后才执行；传输超时 race 放这里
  }): Promise<T>
  advanceGeneration(): void   // 代际++，丢弃所有旧代际「未启动」队列项
  stats(): { active: number; queued: number; byPriority: number[] }
  dispose(): void
}
```

**并发参数**：`maxConcurrent = 5`（BOS 池，留 1 给相机 / STS）；**PCD 子帽 = 4** → 恒保留 ≥1 槽给 GT，杜绝 5 路 3MB PCD 把 30KB GT 堵死。4 条优先级 lane，lane 内 FIFO；活跃传输不可抢占，靠子帽 reservation 保证 GT 必有槽。

**调用侧优先级**：`loadFrame` / `load` 加可选 `priority` 参（默认 Current*）；`prefetch` 内部传 Prefetch*。供给 effect 的直载（useGtFrame 当前帧 loadFrame、GtMainView Effect 2 loader.load）走默认高优先；`kickPcdPrefetch` 无域兜底直载也属当前帧高优先。

### 7.3 与 navGen 协同协议（核心）

调度器自持 `generation`（独立于 loader 的 epoch / navGeneration，后者仍管结果陈旧守卫）。

| 触发 | loader 侧 | 调度器侧 |
|---|---|---|
| 手动 seek（frameChanged && !isPlaying） | beginNavigation()：navGen++ + abort 全部 controllers + 清 inflight | advanceGeneration()：purge 旧代际**未启动**队列项 |
| 已启动的旧请求 | controller.abort → fetch reject AbortError | task 抛错 → finally 释放槽 → 派发新代际高优先项 |
| 随后当前帧 load | 以新 navGen 入队（Current*） | 最高优先 + 保留槽 → 立即派发 |
| 播放态（isPlaying） | **不调** beginNavigation（门控语义不变） | 不 purge；靠优先级 + 子帽保证当前帧永远先于预取 |
| switchVersion | epoch++ + abort 非保留 | advanceGeneration() 丢全部排队预取 |
| dispose | abort + 清表 | dispose() abort 排队 + 活跃 |

要点：**P0 abort 已启动的，P1 丢未启动的**——互补，导航零带宽浪费。GT / PCD 两个 effect 各调一次 advanceGeneration 只是代际多跳一格，purge 幂等，新当前帧 load 总用最新代际，无误删。

### 7.4 超时语义修正（去掉 stopgap）

`fetchFrame` / `fetchPcd` 重构为：

```ts
const objects = await scheduler.run({
  priority, signal, queueTimeoutMs: 15_000,
  task: (sig) => raceWithTimeout(this.fetchWithRetry(path, sig, idPrefix), LOAD_TIMEOUT_MS),
})
```

- **传输超时计时起点 = 拿到槽位执行 task 时**（不再从 load() 起算），排队等待不计入传输预算。
- 排队超时（15s）独立：预取项直接丢弃不哨兵；当前帧项标 timeout 哨兵。
- PCD `LOAD_TIMEOUT_MS` **30s → 15s**（P0 stopgap 移除）；GT 维持 10s。超时仍 abort（P0 已加）。

### 7.5 防饿死 / 死锁

- 槽位在 finally 必释放（abort / timeout / throw 全覆盖）→ 无泄漏死锁。
- 严格优先下预取可被当前帧持续饿死——**by design**（预取机会主义、可丢弃）；播放帧间隔有空档供预取排空。
- GT 子帽 reservation 保证小请求不被大传输饿死；调度器不反向 await loader → 无循环等待。

### 7.6 改动清单 + 测试

**改**：新增 `gtFetchScheduler.ts`；`GtFrameLoader.ts` / `GtPcdLoader.ts`（deps.scheduler + priority 参 + fetch 重构 + beginNavigation / switchVersion / dispose 接调度器 + PCD 超时回落）；`useGtFrame.ts` / `GtMainView.tsx`（取共享实例注入）。**不动**：annotationBosApi / bosDirect / 普通视图 / 门控 / 后端。

**测试**：
- 调度器单测：并发帽 / PCD 子帽保 GT 槽 / 优先级序 / lane FIFO / 排队超时 / abort 移出队列 / advanceGeneration purge 旧代际 / throw 后槽释放无死锁。
- loader 集成：priority 透传正确；fake-timers 验证**排队延迟不吃传输预算**；beginNavigation 联动 purge；当前帧不被误 purge；播放态不 purge。
- 浏览器冒烟：选 3~6 路 lidar + 播放态 + 快速 seek，断言当前帧 GT 延迟 ≤~2-3s、active ≤5、queue 有界、0 超时、无 toast 刷屏；验证移除 30s stopgap 无回归。

**红线全守**：仅 GT 加载链路，播放门控语义不变，零后端改动。
