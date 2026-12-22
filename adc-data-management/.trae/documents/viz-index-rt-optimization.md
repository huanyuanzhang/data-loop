# /admin-api/data/viz/clips/index 接口 RT 治理实施计划

## Context（为什么做）

生产告警：`POST /admin-api/data/viz/clips/index` 基线 RT ~2490ms、长尾 4922ms，阈值 2000ms。

根因（已取证）：`readIndex` 在 Tomcat 请求线程内**串行 5~7 次 BOS 全量 GET**（含 ~3.6MB `index.json`，跨云 阿里云 pod → 百度 BOS `bj.bcebos.com`）→ Jackson 全量 DOM → 组装 VO → 再序列化 ~450KB 响应，**零缓存**。每次请求都重算一份「标准化后不可变」的产物。

资源硬约束（用户明确，不可违反）：
- **禁止上调/修改任何 JVM/内存/堆栈参数**。现状：`Xms=Xmx=1024M`（堆固定 1GB）、`Xmn320M`、`MaxMetaspace512m`、`MaxDirectMemory1g`、G1 `IHOP35/MaxGCPause150/ParallelGCThreads4`、容器 limit 4Gi / CPU 0.5~2c / 副本 2、3 个 agent（skywalking+jmx+ARMS）。空闲堆已用 445MB/1GB，NMT committed 1.78GB。
- 所有内存控制只能靠**应用层**：Caffeine 计重上限 + 信号量限流 + 流式解析 + 产物预生成。
- **前端契约逐字节不变**；新功能走独立组件/接口，不影响现有功能；改动前需许可。
- 本文所有 RT/内存/压缩比数字均为**估算**，须压测实测确认后方可全量。

目标：暖命中 P99 < 200ms、冷未命中 P99 < 1500ms（低于 2000 阈值），堆峰值 < 850MB，无 OOM/Full GC 风暴。

---

## 总体设计：双轨叠加（均不改参数）

**轨道一（P0 止血）**：请求期「缓存 + 单飞 + 限流 + 流式 + 并行 GET」，把重复请求降到毫秒级、把冷构建的内存与并发压到可控。
**轨道二（P1 治本）**：标准化回调旁路预生成 `index.compact.json.gz`（~100KB 已解析产物），`/index` 产物优先、缺失回退轨道一，彻底消除请求期 3.6MB 下载与重算。
**P2 增强**：Redis L2 / ETag 304 / 前端记忆化与 503 重试 / `/members` raw 限流 / 告警分级与监控。

并发模型：Tomcat 200 线程闸 → 同 key 单飞（inflight Future）→ 构建信号量(2) → 流式解析(~5MB) → gzip 响应缓存(32MB)。
- 1000 并发同 clip → 1 次构建，其余命中缓存/等待同一 Future。
- 1000 并发不同 clip → 最多 2 个构建，其余排队超时 → 503（前端重试），堆不爆。

内存预算（估算，须压测确认）：基线 445 + topic 缓存 100 + index 响应缓存 32 + 元数据缓存 8 + 构建瞬时 10 + 响应序列化 20 + 压缩 10 ≈ **615~650MB 峰值**，目标 < 850MB。
> 注：`/members` raw=true 原图解码实测峰值 253MB，与本接口共享堆，属独立风险，P2 单独限流，不在 P0/P1 范围。

---

## P0 止血（请求期优化，无新产物）

### T0.1 IndexResponseCache（新增 `service/viz/tech/IndexResponseCache.java`）
- 照搬 [TopicFrameCache](adc-data-management-server/src/main/java/com/deepway/adc/data/management/service/viz/tech/TopicFrameCache.java) 范式：Caffeine `maximumWeight=32MB` + `weigher`(gzip 字节长度) + `expireAfterAccess=30min` + `expireAfterWrite=24h` + `recordStats()`；辅以 `ConcurrentHashMap<String, CompletableFuture<byte[]>> inflight` 单飞，`finally` 清理。
- **value = gzip(`CommonResult.success(vo)` 的 JSON 字节)**（前端 fetchCommon 期望 CommonResult 包装，必须包在 gzip 内）。
- **key = `clipRoot::version::profile::topicsHash`**（topicsHash = topics 排序后拼接哈希；null → `"none"`）。
- `calibOverride != null` **完全绕过缓存**（透传实时构建）。
- 提供 `invalidateClip(clipRoot, version)` 前缀失效（照搬 TopicFrameCache.invalidateClip）+ `stats()` 监控。

### T0.2 IndexBuildLimiter（新增 `service/viz/tech/IndexBuildLimiter.java`）
- `Semaphore(2)` 仅包住**缓存未命中的真实构建**；命中不占许可。
- `tryAcquire(超时≈3s)` 失败 → `ServiceException(503, "索引构建繁忙，请稍后重试")`，Controller 映射真实 HTTP 503 + `Retry-After`。
- 许可数/超时走配置开关，便于灰度与回滚。

### T0.3 元数据缓存 + 并行小 GET（新增 `service/viz/tech/IndexMetadataCache.java`）
- Caffeine `maximumWeight=8MB`，key=`clipRoot::version::relPath`，短 TTL（≈5min）+ 单飞。
- 缓存 `clip_manifest.json` / `calib.json` / `profile.json` / `viewer_manifest.json`（hasViewer 哨兵）。
- 未命中时**并行 GET**（复用 `vizSegmentExecutor`），替代当前串行 5~7 次。

### T0.4 index.json 流式解析（改 `DatasetIndexBuilder` + `BosClipSource.readIndex`）
- 复用 [ClipFrameServiceImpl 的 JsonFactory/JsonParser 流式范式](adc-data-management-server/src/main/java/com/deepway/adc/data/management/service/clip/ClipFrameServiceImpl.java#L52-L53)：`VizBosIo.getObjectStream` 取流 → `JsonParser` 逐帧构造 `FrameVO`，**弃全量 DOM**，峰值 ~5MB（原 ~25MB）。
- 小元数据仍走 DOM（体积小）；仅 3.6MB `index.json` 流式。
- **抽取 buildClipIndex 的逐帧通道处理为共享 helper**，流式版与 DOM 版共用，杜绝逻辑分叉（契约一致性的关键）。
- `LocalClipSource` 本地路径保持不变（流式/缓存仅 BOS 侧）。

### T0.5 readJsonSafe 区分 404 / 瞬时（改 `VizBosIo.readJsonSafe`）
- 复用 [BosUtil.getBytesIfPresent](adc-data-management-server/src/main/java/com/deepway/adc/data/management/util/BosUtil.java#L730-L747) 语义：404/NoSuchKey → null（正常缺失）；其余 BceServiceException → `toServiceException` 抛出（502/503）；IOException → 抛出。
- 消除当前「吞所有异常 → null → 触发 404 探测 fallback 额外 GET + 掩盖故障」。
- 回归保证：listVersions/listProfiles/builder 的「缺失→null→404」语义不变。

### T0.6 Controller 改 byte[] + gzip + ETag（改 `VizClipController.getIndex` / `VizClipService.getIndex`）
- 返回 `ResponseEntity<byte[]>`：200 + `Content-Type: application/json` + `Content-Encoding: gzip` + `Content-Length` + `ETag`(gzip 字节强哈希) + `Cache-Control: no-cache`。
- 错误**复用现有 [binary()/errorResponse() 映射](adc-data-management-server/src/main/java/com/deepway/adc/data/management/controller/admin/viz/VizClipController.java#L211-L232)**：真实 HTTP 状态 + CommonResult 错误体（不压缩）。
- 序列化复用 Spring 注入的 `ObjectMapper`（保证 `@JsonInclude NON_NULL` 省略行为与旧路径逐字节一致）。
- 编排：calibOverride→实时构建；否则 响应缓存命中→直接返回字节；未命中→单飞 + 信号量 → (P1 compact 优先 / P0 流式构建) → gzip → 入缓存。

### T0.7 配置开关 + 监控
- 新增 `adc.viz.index.cache.enabled` / `limiter.permits` / `limiter.timeout` 等开关，**默认关→灰度开**，回滚仅改配置不动参数。
- 暴露 Caffeine stats（命中率/驱逐/计重）、信号量排队深度、构建耗时日志；接 jmx_exporter（已有）。

### T0.8 单元测试
- 流式 builder vs DOM builder 输出逐字段等价（viewer/非 viewer、各 profile、topics null/白名单）。
- 缓存单飞（同 key 并发只构建 1 次）、信号量超限 503、readJsonSafe 404/瞬时分支、calibOverride绕过缓存。

---

## P1 治本（compact 预生成产物）

### T1.1 CompactIndexGenerator（新增 `service/viz/tech/CompactIndexGenerator.java`）
- 复用 DatasetIndexBuilder 生成**已解析 VO**：标定读 clip 自带、viewer 路由按生成时 hasViewer 解析、`frames[].topics` 填充**全部 parquet(非 tar)通道句柄**（超集，供请求期按白名单过滤）。
- 产物 = gzip(JSON wrapper)：`{hasViewer, profile, version, generatedAt, schemaVersion, index:<DatasetIndexVO>}`，`clipRoot=null/calibWarnings=null`（默认契约）。
- 落位：`<profileRelPath>/index.compact.json.gz`（与 index.json 同目录，profileRelPath 按 manifest relative_path / aligned / artifacts/aligned 探测，与 builder 一致）。上传用 `BosUtil.putBytes`。
- **topics 超集生成注意**：只把非 tar 通道纳入 topics（builder 中 topics 分支先于 .tar 判断，tar 通道误入会污染 images），生成器须按 path 后缀/sensor_kind 甄别。

### T1.2 回调旁路挂载（改 `ClipStandardizeCallbackConsumerStrategy`）
- 照搬 [saveClipFrames 旁路范式](adc-data-management-server/src/main/java/com/deepway/adc/data/management/mq/consumer/strategy/ClipStandardizeCallbackConsumerStrategy.java#L168-L202)：`@Resource` 字段注入、主链路全部成功后独立异步执行、**成败都不改 ConsumeResult**。
- 生成 compact + 失效该 clipRoot::version 的响应缓存与元数据缓存。

### T1.3 历史回填 job（新增 service + controller 端点）
- 照搬 [ClipFrameBackfillServiceImpl](adc-data-management-server/src/main/java/com/deepway/adc/data/management/service/clip/ClipFrameBackfillServiceImpl.java)：Redis 锁跨副本互斥 + id 游标分页 + 有界队列 CallerRuns 背压 + 逐条租户切换 + 单条失败不中断整批 + 进度/汇总日志。
- 对已标准化历史 clip 批量生成 compact。

### T1.4 /index 产物优先 + 守卫 + 懒重生成
- 未命中构建时：探测 compact → 解析 wrapper：
  - **hasViewer 守卫**：请求期实时探测 hasViewer（元数据缓存），与 compact.baked hasViewer 不一致 → **回退轨道一流式构建** + 异步懒重生成 compact（解决「viewer 由后续有损压缩流水线产出、标准化回调时尚未就绪」的陈旧问题；无独立 lossy 回调可挂）。
  - topics 调整：请求 topics=null → 剥离 frames[].topics；白名单 → 过滤超集；序列化 index → gzip → 入响应缓存。
- compact 缺失/损坏 → 回退轨道一（不 500）。

### T1.5 失效一致性
- 同 version 重跑：回调重生成 compact + 失效响应/元数据缓存；`expireAfterWrite=24h` 兜底。
- 懒重生成同样触发失效。

### T1.6 测试
- compact 路径 vs 实时构建逐字节 diff；viewer 陈旧守卫回退正确；topics 过滤/剥离等价；缺失/损坏回退；回填锁互斥与租户隔离。

---

## P2 增强

- **T2.1 Redis L2**（可选）：响应缓存加 Redisson L2（`spring.cache.type=REDIS` 已具备），跨副本共享、重启不冷。
- **T2.2 ETag 304**：`If-None-Match` 命中 → 304 空体，省带宽。
- **T2.3 前端**（clip-viewer 仓库）：ViewerPage 按 source/profile/calib 记忆化避免重复 fetch；fetchCommon 对 503 退避重试。
- **T2.4 /members raw 限流**：原图解码 253MB 峰值独立信号量，保护共享堆。
- **T2.5 告警分级 + 看板**：区分冷/暖 RT，新增缓存命中率、构建排队深度、compact 命中率指标；按实测调整告警阈值。

---

## 回归清单（逐项验证）

1. **响应契约**：代表性 clip（viewer/非 viewer × 各 profile × topics null/白名单 × calibOverride）新旧响应解压后 `CommonResult.data` 逐字段 diff（字段名/顺序/`@JsonInclude` null 省略）完全一致。
2. **错误映射**：400 缺参 / 404 缺 index/profile / 502 BOS 瞬时 / 503 限流 → 真实 HTTP 状态 + CommonResult 错误体；前端 fetchCommon `!resp.ok` 正确抛错。
3. **框架兼容**：byte[] 端点已有 /member、/members 先例；验证 access-log 拦截器（dev `enable:false`，核对 online）与全局异常不二次包装 byte[]；**验证 ingress/nginx 不剥离/不二次压缩 `Content-Encoding: gzip`**（浏览器 fetch 自动解压）。
4. **viewer 路由**：hasViewer true/false 相机句柄与 builder 一致；compact 陈旧守卫（viewer 后到）回退/懒重生成后句柄正确。
5. **profile**：primary + label_10hz + artifacts/aligned 兜底 + manifest 声明 relative_path。
6. **topics**：null 省略 / 白名单子集 / 不存在 topic 安全忽略 / 句柄格式 `path#frameId`。
7. **calibOverride**：绕过缓存与 compact、warnings 首条「自定义标定文件已加载」+ 通道告警、不入缓存。
8. **缓存一致性**：同 version 重跑回调失效响应+元数据缓存；24h 兜底；compact 重生成。
9. **compact 缺失/损坏** → 回退轨道一，不 500。
10. **本地数据源** LocalClipSource /index 不受影响。
11. **并发**：1000 同 key → 1 构建；1000 不同 key → ≤2 构建、其余超时 503；inflight 无泄漏。
12. **readJsonSafe 修正**：listVersions/listProfiles 404 语义保留；瞬时错误正确 surfaced。
13. **其余 viz 端点不变**：/member、/members、/sign-*、/topics、/topic-frame、/topic-frames、/versions、/profiles。
14. **回填 job**：Redis 锁跨副本互斥、逐条租户切换、游标分页、有界背压、单条失败不中断。
15. **回调旁路**：compact 生成失败不改 ConsumeResult；主链路（产物落库/状态更新/有损触发/saveClipFrames）不受影响。

---

## 压测验收指标（wrk/JMeter，所有数字须实测确认）

| 场景 | 并发 | 指标 | 目标（估算，待实测） |
|---|---|---|---|
| A 暖命中同 clip | 1000 | P99 / P50 RT | < 200ms / < 50ms |
| | | 错误率 / 缓存命中率 | 0 / > 99% |
| B 冷未命中不同 clip | 1000 | P99 RT | < 1500ms（低于 2000 阈值） |
| | | 503 率（带重试）/ 并发构建数 | < 5% / ≤ 2 |
| C 混合稳态 | 真实分布 | P99 RT | < 800ms |
| 内存 | — | `jcmd GC.heap_info` used 峰值 | < 850MB（稳态目标 < 700MB） |
| | | `VM.native_memory` committed 峰值 | < 2.2GB（4Gi limit 内） |
| GC | — | G1 停顿 P99 / Full GC | < 150ms / 无风暴、无 to-space exhausted |
| 缓存 | — | index 计重 / topic 计重 | ≤ 32MB / ≤ 100MB |
| compact | — | 回填后命中率 / 冷未命中 RT | 实测 / < 150ms |
| 压缩 | — | 450KB JSON → gzip 压缩比 | 实测（预期 5~10x，~50~90KB） |

**灰度与回滚**：单 pod 灰度（开关默认关→开）→ 观察 24h（RT/堆/GC/命中率/503）→ 2 副本全量。回滚仅关配置开关回到旧路径，**不动任何 JVM 参数**。

---

## 关键复用清单（避免新造轮子）

- 单飞 + inflight + Caffeine 计重：`TopicFrameCache`
- 流式 JsonParser：`ClipFrameServiceImpl`（JSON_FACTORY）
- 404-safe 读取：`BosUtil.getBytesIfPresent`；上传：`BosUtil.putBytes`
- 流式 GET：`VizBosIo.getObjectStream`；错误映射：`VizBosIo.toServiceException`
- 回填范式：`ClipFrameBackfillServiceImpl`（Redis 锁/游标/有界池/租户）
- 回调旁路范式：`ClipStandardizeCallbackConsumerStrategy.saveClipFrames`
- byte[] 错误映射：`VizClipController.binary()/errorResponse()`
- 线程池：`vizSegmentExecutor`(16) / `vizImageExecutor`(8)
- 逐帧通道逻辑：`DatasetIndexBuilder.buildClipIndex`（抽共享 helper）

## 验证方式（端到端）

1. 单元：`mvn -pl adc-data-management-server test`（新增 builder 等价/缓存/限流/readJsonSafe/compact 测试）。
2. 本地联调：起服务，对真实 BOS clip 调 /index，解压响应与旧版逐字段 diff；覆盖回归清单 1~13。
3. 压测：wrk/JMeter 跑场景 A/B/C，同步 `jcmd 1 GC.heap_info` / `VM.native_memory summary` / GC 日志 / Caffeine stats 取证。
4. 灰度：单 pod 开开关，观察 24h 指标达标 → 全量。