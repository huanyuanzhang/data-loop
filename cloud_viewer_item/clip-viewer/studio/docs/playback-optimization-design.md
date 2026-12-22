# 视频播放性能优化设计方案

> 状态：已评审确认，待实现
> 日期：2026-08-31
> 关联：`docs/frontend-knowledge.md` / `docs/backend-knowledge.md` / `docs/execution-plan.md`

## 1. 背景与目标

**问题**：点云 + 多路相机回放查看器中，视频播放（10fps）在 BOS 数据源下持续卡顿/黑屏。

**目标**：通过「分层加载 + 后台预取 + 起播缓冲 + 播放续传 + 后端压缩」组合，实现点击加载后快速可见、点播放后流畅不掉帧。

## 2. 现状问题与延迟模型

### 2.1 延迟拓扑

```
浏览器 ──(vite proxy, localhost≈0ms)──> 后端:3210 ──(真实网络)──> BOS
```

- 前端↔后端 ≈ 0ms；**真正的延迟在后端↔BOS**。
- 实测：BOS 单图延迟 260~1010ms（`usePlayback.ts` 注释记录）。

### 2.2 病灶（逐帧请求）

| 病灶 | 证据 |
|---|---|
| 逐帧独立请求 | `useFramePlayer.fetchFrame` 每帧一次 `GET /v2/clips/member` |
| 预取窗口太小 | `PREFETCH_WINDOW = 5`（500ms），挡不住 260ms+ 往返 |
| 缓存内存炸弹 | `MAX_CACHE_SIZE = 24`，存 4K 原图 ImageBitmap（约 32MB/帧）→ 24 帧≈768MB |
| 无起播缓冲 | 点播放即起播，冷启动首帧必卡 |
| 能力浪费 | `fetchBatchSegments`（分段归并 Range GET）只存在于旧 `/data` 链路，v2 未接入 |

### 2.3 关键事实（压缩的收益边界）

压缩发生在**后端拿到 BOS 原图之后**，因此：

| 环节 | 压缩前 | 压缩后 | 受益 |
|---|---|---|---|
| BOS→后端 传输 | 原图 ~400KB | 仍是原图 | ❌ 不省（卡顿主因） |
| 后端→前端 | ~400KB | ~30KB | ✅（但本就 localhost） |
| 前端解码 | 4K ~40ms | 150p ~3ms | ✅ |
| 前端内存 | ~32MB/帧 | ~0.15MB/帧 | ✅（约 210×） |

> **结论**：压缩不解决卡顿根因（BOS 段 RTT + 逐帧请求，靠批量接口 + 预取 + 起播缓冲解决）；压缩的价值在前端解码/内存/缓存。两者互补。

## 3. 已确认决策

| # | 决策 | 结论 |
|---|---|---|
| 1 | 分辨率 | **统一 150p**（主显示 + 缩略图均 150p） |
| 2 | 压缩位置 | 后端 sharp（WebP 150p，libuv 线程池，不阻塞事件循环） |
| 3 | 预下载归属 | **前端驱动**（浏览器为最终消费点）；后端只提供批量+压缩接口，不主动预热 |
| 4 | 分批下载 | 加载预取 1-8 帧 → 点播放 loading → 等 9-15 帧 → 起播 → 续传 16 帧以后 |
| 5 | 起播水位 | 15 帧连续就绪才起播 |
| 6 | 缓存上限 | `MAX_CACHE_SIZE = 128` 帧（验证成功后拓展到 300 帧） |
| 7 | 续传策略 | 水位线触发（缓存剩余 < 4 帧即拉下一批） |
| 8 | 点云 | PCD 不压缩；播放时冻结（只取首帧/选中 lidar 首帧） |

## 4. 数据流与状态机

```mermaid
stateDiagram-v2
    [*] --> 加载
    加载 --> L0_首屏: 元数据 + 9相机首帧 + 点云首帧（立即渲染）
    加载 --> L1_预取批1: 独立任务静默预取 帧1-8 (150p)
    L1_预取批1 --> 缓存: 1-8 就绪
    L0_首屏 --> 点播放
    点播放 --> Loading: 不播缓存，先 loading
    Loading --> 起播: 批2(帧9-15)就绪 → 1-15 连续缓冲
    起播 --> 续传: 水位线触发拉 16帧及以后
    续传 --> 起播: 持续领先播放指针
```

- **L0 首屏（同步感知）**：`versions/profiles/index` + 9 相机 150p 缩略图 + 首帧点云 + 选中相机首帧 150p。
- **L1 后台预取（独立异步，不阻塞 L0）**：当前相机帧 1-8。
- **L2 续传**：点播放后补足到 15 帧起播；随后水位线驱动持续下载。

## 5. 接口契约

### 5.1 批量成员接口（新增）

```
POST /api/v2/clips/members
Content-Type: application/json
Body: { "clipRoot": string, "version": string, "refs": [{ "tar": string, "frame": string }] }

Response: application/octet-stream（BIMG 格式）
  [4B magic "BIMG" = 0x42494d47]
  [4B count]
  [count × 4B length]      # length=0 表示该帧失败
  [count × N bytes]        # 各帧字节（150p WebP），按序排列
```

### 5.2 约定

- 复用已有 BIMG 格式（旧 `DataController.batchImages` 同款，前端解析逻辑可参考 `fetchBatchImages`）。
- 失败降级：单帧 `length=0` 或整包失败 → 回退逐帧 `GET /v2/clips/member`。
- 保留旧 `GET /v2/clips/member`（用于 seek 单帧 + 降级），不删除。

## 6. 模块改动清单

### 6.1 后端

| 文件 | 改动 |
|---|---|
| `clip/types.ts` | `ClipSource` 增 `readMembers(clipRoot, version, refs): Promise<MemberBytes[]>` |
| `clip/LocalClipSource.ts` | `readMembers` = 循环 `readMemberBytes`（本地 IO 快，无需优化） |
| `clip/BosClipSource.ts` | `readMembers`：按 tar 分组 → 查已缓存 index → 分段归并 Range GET（移植 `fetchBatchSegments` 贪心归并 + 128MB 上限 + 段间并发 4） |
| `clip/compressor.ts`（新增/复用） | sharp 压缩到 150p WebP（复用 `compressImage` 思路，参数化目标高度 150） |
| `controllers/ClipController.ts` | 新增 `getMembers`：`readMembers` → 并行压缩 150p → BIMG 打包 |
| `routes/index.ts` | 注册 `POST /v2/clips/members` |

### 6.2 前端

| 文件 | 改动 |
|---|---|
| `services/api.ts` | 新增 `fetchMembers(clipRoot, version, refs, signal): Promise<Map<number, ImageBitmap>>`（BIMG 解析 + 并行 `createImageBitmap`） |
| `hooks/useFramePlayer.ts` | 逐帧 `fetchFrame` → 分批窗口拉取；水位线续传；`MAX_CACHE_SIZE` 24→128；起播缓冲（15 帧） |
| `components/media/CameraGrid.tsx` | 缩略图统一 150p（走批量/按需，降低首屏请求） |

## 7. 关键参数

| 参数 | 值 | 说明 |
|---|---|---|
| 分辨率 | 150p（短边 150，保持宽高比） | 主显示 + 缩略图统一 |
| 压缩格式 | WebP（q75） | sharp |
| 单帧压缩耗时 | 30~70ms | 线程池并发，不阻塞事件循环 |
| 预取批大小 | 8 帧 | 加载阶段批1 |
| 起播水位 | 15 帧 | 1-8 + 9-15 连续就绪才起播 |
| 续传触发 | 缓存剩余 < 4 帧 | 水位线 |
| `MAX_CACHE_SIZE` | 128 帧（~19MB） | 验证后拓展 300 帧（~45MB） |
| BOS 请求 | 窗口 N 帧 → 1 次 | 分段归并后 |

## 8. 实施里程碑

1. **M1 后端批量压缩接口**：`readMembers`（本地/BOS）+ `POST /v2/clips/members` + 150p 压缩 + BIMG 打包。
2. **M2 前端接批量 + 分批下载状态机**：`fetchMembers` + `useFramePlayer` 分批/水位线/128 缓存/起播缓冲。
3. **M3 播放续传 + 缩略图接入**：水位线续传、CameraGrid 150p。
4. **M4 端到端验证**：本地样例 + 真实 BOS 地址，验证请求数/起播延迟/连续播放不掉帧。

## 9. 验收标准

- 点击加载：L0 立即渲染（9 缩略图 + 点云首帧），后台静默预取 1-8 帧 150p，**不阻塞渲染**。
- 点播放：loading → 1-15 帧就绪 → 起播；起播后 1.5s 内连续流畅。
- 播放中：水位线续传，本地/BOS 均不掉帧。
- 内存：128 帧缓存 ≈ 19MB，无 4K 原图缓存（消除内存炸弹）。
- BOS 请求：单窗口 N 帧降为 ~1 次批量请求（对比逐帧 N 次）。

## 10. 风险与边界

- **首包延迟**：批量拉一段 + 压缩增加少量延迟；seek 到新位置用单帧接口 + 背景批量缓解。
- **150p 清晰度**：近 14× 缩小，细节有限；已确认"仅查看"场景可接受。
- **压缩不省 BOS 段**：BOS→后端仍为原图传输，延迟改善靠批量 + 预取。
- **缓存淘汰**：128 帧 LRU；切相机时清换缓存目标。
- **后续可选**：150p 帧进 `IndexedDB` 做跨会话持久缓存（~3MB/clip），秒开复用。