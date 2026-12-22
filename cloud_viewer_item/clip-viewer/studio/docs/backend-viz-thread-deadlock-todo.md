# 【待办】本地后端 viz 线程池死锁（LocalClipSource 同池嵌套 join）

> 状态：待修复（后端既有缺陷，与 GT 多类型前端改动无关；前端改动未触碰后端）
> 发现时间：2026-12-02，GT 多类型冒烟期间
> 仓库：adc-data-management（HEAD 035dac4，工作区干净）

## 1. 问题一句话

`vizSegmentExecutor` 固定 16 线程池被「外层读成员任务」占满后，外层任务 join 等待的「内层 tar 索引解析任务」被提交到**同一个池**，永远排不到线程 → 线程饥饿死锁，池永久卡死，只能重启恢复。

## 2. 涉及代码（精确位置）

| 角色 | 文件 | 行号 | 行为 |
|---|---|---|---|
| 线程池定义 | `framework/viz/config/VizExecutorConfig.java` | L19-22 | `vizSegmentExecutor` = `Executors.newFixedThreadPool(16)`，写死不可配置 |
| 外层任务 | `service/viz/source/LocalClipSource.java` `readMembers` | L128-147 | 每个 ref `CompletableFuture.supplyAsync(..., segmentExecutor)`，随后 `allOf().join()` |
| 外层→内层触发点 | 同上 `readMemberBytes` | L118 | `loadTarIndex(...).join()`（在外层任务线程内阻塞等待） |
| 内层任务 | 同上 `loadTarIndex` | L243-256 | `tarIndexCache.computeIfAbsent(id, k -> supplyAsync(parseTarIndex, segmentExecutor))` —— **提交到同一个池** |

## 3. 死锁成立条件

1. tar 索引缓存冷（首次访问该 tar，`tarIndexCache` 无条目）；
2. 并发外层任务数 ≥ 16（浏览器多路相机/雷达并发 POST `/clips/members`，每请求含多 ref）；
3. 16 个线程全部成为外层任务并停在 L118 的 join → 内层 `parseTarIndex` 在队列中无线程可用 → 外层永远等不到 → 永久死锁。

缓存命中后不再提交内层任务，故**预热可绕过**（见 §6）。

## 4. 实测证据

- 浏览器侧：9 个 POST `/admin-api/data/viz/clips/members` 永久 pending（status null），占满同 origin 6 连接上限；GT JSON / 点云 / 相机请求排队饿死，前端 toast「N 帧 GT/点云 加载失败」，主视图空渲染。
- jstack（2026-12-02 21:1x）：**16/16** `viz-segment-*` 线程全部 `WAITING (parking)`，栈顶一致：
  `LocalClipSource.readMemberBytes(LocalClipSource.java:118)` ← `lambda$readMembers$4(LocalClipSource.java:135)`，无任何线程在执行 `parseTarIndex`。
- 重启后端 + 顺序单 ref 预热后，同样并发请求全部 200，死锁消失（反向验证根因）。

## 5. 复现步骤

1. 启动后端：`java -jar adc-data-management-server/target/adc-data-management-server.jar --server.port=8081 --logging.file.name=/tmp/adc-dm-app.log`
   （注意：logback 默认写 `/app/logs`，本地必须用 `--logging.file.name` 覆盖，否则启动失败）
2. vite.config.ts 临时启用 `'/admin-api/data/viz' → http://localhost:8081` 代理块；
3. 打开本地数据集 GT 页（如 `http://127.0.0.1:5182/?src=standard&raw=/Users/deepway/Downloads/error_cache/ground_truth`），冷缓存下多路并发加载即触发；
4. `jstack <pid> | grep viz-segment` 可见 16 线程全 WAITING 于 L118。

## 6. 临时绕过（不改代码）

- **重启**后端恢复被卡死的池；
- **顺序预热**：对每个 tar 逐个发「单 ref」POST `/clips/members`（1 外层 + 1 内层，永不死锁），把 tar 索引全部写入缓存后再让浏览器高并发加载。预热脚本参考：`/tmp/warmup_viz.py`（临时文件，可能已清理；逻辑=遍历数据集全部 .tar，逐个单 ref 请求）。
- 注意：预热须覆盖**前端实际选用的标准化版本**（ground_truth_auto 有 20260918171200386 / 20261120113531446 两个版本，漏预热仍会死锁）。

## 7. 修复方向（供下次评估，任选其一）

1. **内层独立池**：`parseTarIndex` 改用单独的索引解析 executor（或 `CompletableFuture.supplyAsync` 不传 executor 走 ForkJoinPool.commonPool），消除同池嵌套 join；
2. **同步解析 + 缓存去重**：`loadTarIndex` 在调用线程直接解析（本地 IO 快），用 `computeIfAbsent` 的 future 仅做并发去重，不再二次提交；
3. **池容量可配置 + 加大**：治标不治本（外层并发仍可超过池容量），不推荐单独使用。

## 8. 影响范围与待核查项

- 已证实：本地数据源 `LocalClipSource`（local profile）。
- 待核查：`BosClipSource` 是否存在同构嵌套提交（本次未验证）；`vizImageExecutor`（8 线程）是否有类似嵌套。
- 生产 BOS 路径是否受影响未验证（BOS 高延迟下外层占用更久，风险可能更高）。
