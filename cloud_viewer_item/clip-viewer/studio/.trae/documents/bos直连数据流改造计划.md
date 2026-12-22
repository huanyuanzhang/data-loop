# BOS 直连数据流改造实施计划

## Context（背景）

当前前端所有数据（图片/点云/topic）都经 Java 后端（adc-data-management）代理：后端从 BOS Range GET 拉字节 → 压缩/打包 → 返回前端。这使 Java 成为带宽与 CPU 瓶颈。

**新需求**：图片、点云、topic 数据由浏览器直连 BOS，Java 不再经手字节流。

**已确认决策**：
1. Java 只保留「寻址 + 签名」职责：查 index.parquet 偏移 → 批量发预签名 URL（路线 A）
2. 接受原图网络传输（丢失后端 WebP 压缩）；但前端解码用 `createImageBitmap(blob, { resizeHeight })` 降采样，保持**内存与现状持平**（否则 4K 原图解码 ~33MB/帧，300 帧缓存直接爆内存）
3. 元数据接口（/versions、/profiles、/index、/topics 列表）保留 Java
4. 分三阶段推进，每步独立开关、可回滚
5. 本地数据源（clipRoot 非 `bos:/` 前缀）无法直连，**永久保留旧接口**作为本地模式路径
6. label 数据源本期不纳入（独立桶、独立接口，另案处理）

**技术依据**：
- BCE v1 预签名不覆盖 Range 头 → 同一签名 URL 可发任意 Range 请求 → 按 tar 对象签名、前端缓存复用
- 后端已有 `BosUtil.generatePresignedDownloadUrl`（bce-java-sdk 0.10.424，默认 60 分钟有效期）
- 前端数据拉取高度收敛：所有图片批量路径走 `fetchMembersBySource`；另有 3 个同步 URL 消费点需单独改造

## 阶段 0：运维前置 —— CORS 验证（硬前提）

BOS 桶必须配置 CORS，否则直连全挂：
- 允许前端 Origin（dev: `http://localhost:5182`；生产对应域名）
- 允许 `GET`、`HEAD` 方法
- 允许请求头：`Range`、`Content-Type`
- 暴露响应头：`Content-Range`、`Content-Length`

**验证方式**：配好后用后端 `/clips/member` 已知的一帧 (tar, frame)，手工构造预签名 URL（或后端临时接口），`curl -H "Range: bytes=0-1023" <signedUrl> -i` 应返回 206 + `Content-Range`。

## 阶段 1：图片 + 点云直连

### 后端（新增 1 端点，改 2 文件）

**1. `BosClipSource` 新增 public 纯寻址方法**
文件：`adc-data-management-server/.../service/viz/source/BosClipSource.java`
- 新增 `resolveMembers(clipRoot, version, refs)` → 每 ref 返回 `{ bucket, tarKey, start, size }`
- 复用现有 private `loadIndex(bucket, tarKey)`（L307，LRU 64 索引缓存）与 `resolveTarKey(key, version, tarRelPath)`（L298，含 `ViewerLayout.isViewerTar` 的 viewer tar 无版本分支）——寻址逻辑参考 `readMemberBytes`（L133-147），去掉 L145 的 `bos.getRange` 即可
- `TarMemberEntry` 已是 public record(start, size, logicalPath)，无需改
- 本地源（`ClipSourceFactory` 按 `^bos://?` 区分）不走此方法；前端自行用正则判断并降级，后端不报错

**2. `VizClipController` 新增 `POST /clips/sign-members`**
文件：`adc-data-management-server/.../controller/admin/viz/VizClipController.java` + `VizClipService.java`
- 请求体：record `SignMembersReqVO(clipRoot, version, refs: List<MemberRef>)`，模仿现有 `MembersReqVO`
- 响应：`CommonResult<List<SignedMemberVO>>`，`SignedMemberVO(ref, signedUrl, start, end)`
- 逻辑：校验 200 refs 上限（复用 `getMembers` L95-108 的校验模式）→ `resolveMembers` 寻址 → **按 tarKey 去重签名**（同一 tar 只签一次）→ 调 `BosUtil` 生成预签名（有效期取 `BosProperties.downloadExpirationMinutes`，默认 60 分钟），`end = start + size - 1`
- 帧不存在时该项返回 `signedUrl=null`（与 BIMG 失败帧的 null 语义对齐）

**验证**：`mvn -pl adc-data-management-server compile`；curl POST 验签；用返回 URL + `Range` 头 curl 验证 206。

### 前端（新增 1 文件，改 4 文件）

**1. 新增 `src/services/bosDirect.ts`**（核心直连模块）
- `signMembers(clipRoot, version, refs)`：调 `/clips/sign-members`，返回 `[{ ref, signedUrl, start, end }]`
- 签名缓存：`Map<tarKey, { url, expireAt }>`，过期前 5 分钟失效；403/过期自动重签一次
- `rangeFetch(url, start, end, signal)`：带 `Range: bytes=start-end` 的 fetch，失败重试一次（网络错误），支持 abort
- `fetchMemberBytesDirect(clipRoot, version, refs, signal)`：签名 → 并发 Range GET → 返回 `(Uint8Array|null)[]`，**与 `fetchMemberBytes` 同构**（失败帧为 null，保持追帧循环 failedFrames 语义不变）

**2. `src/services/api.ts` 分流**
- `fetchMemberBytesBySource`（L301）内按开关分流：`VITE_BOS_DIRECT_MEMBERS === 'true'` 且 `source.kind==='clip'` 且 `clipRoot` 匹配 `^bos:/` → 走 `fetchMemberBytesDirect`；否则走原路径
- 类型声明：`src/vite-env.d.ts` 加环境变量；`.env.test`/`.env.prod` 加 `VITE_BOS_DIRECT_MEMBERS=false`（默认关）
- **解码降采样**：`decodeFramesToBitmaps`（L207）增加 `height` 参数，直连模式下传 `createImageBitmap(blob, { resizeHeight: height })`（播放/预取传 480，与后端 `PLAYBACK_COMPRESS_HEIGHT` 一致）——这是直连后内存不爆炸的唯一保障

**3. 三个同步 URL 消费点改异步**（直连模式下签名是异步的）
- `useFramePlayer.ts` 的 `loadFrameFor`（L369，seek 降级）：改为 `signMembers` 单 ref → rangeFetch → createImageBitmap（带 resizeHeight）
- `ViewerPage/index.tsx` 的 `lidarUrls`（L554，同步 useMemo 构造 URL）：改为 useEffect + state 异步加载；直连模式：签名单 ref → rangeFetch 字节 → `new PCDLoader().parse(buffer, '')` 直出（`parse` 是公开方法，`useFusionProjection` L53 已有先例），绕开 URL 传递；对象模式维持现逻辑
- `useFusionProjection.ts` 的 `fetchAndDecodePcd`（L48）：同上，直连模式改异步签名 + Range + parse

**验证**：
- `npm run build`（tsc 零错误）、`npm run lint`
- dev 开开关：Network 面板确认 `sign-members` 每次批量只发 1 个请求、BOS 域名出现 206 Range 请求、无 `/clips/members` 字节流量
- 全回归：播放（起播/追帧/暂停/续播）、切相机、seek、点云视图、投影、末尾帧；关开关一键回退旧链路

## 阶段 2：topic 直连

### 后端
`POST /clips/sign-topics`：入参 `(clipRoot, version, topicPaths[])` → `[{ topicPath, signedUrl, size }]`。key 拼法复用 `BosClipSource.readTopicFrame` 逻辑：`joinKey(clipKey, "clip_standardization", version, "parsed", "topics", topicPath, "data.parquet")`。size 从 BOS HEAD 取，供前端免 HEAD 预分配。

### 前端
- 新增依赖 `hyparquet`（纯 JS 无 wasm，支持 `asyncBufferFromUrl` Range 懒读；首期用整文件下载 + 文件级缓存，懒读作后续优化）
- 新增 `src/services/topicData/BosTopicReader.ts`：下载整文件 → 解析 `frame_id` + `payload_json` 两列 → 建索引（**复刻后端语义**：非数字 frame_id 跳过、同 fid 取最后一行、最近邻二分查询）→ 文件级 LRU 缓存（设总量上限，4 路解析后约 20-40MB）
- `TopicFrameCache.get/getBatch` 按 `VITE_BOS_DIRECT_TOPICS` 开关路由：开 → BosTopicReader，关 → 现有 HTTP
- `TopicLayerManager.updateFrame`（QuickAnnotateView/layers/TopicLayerManager.ts L119）**无需改动**——只消费 `topicFrameCache.get`，开关对上层透明

**验证**：同 frameId 的 payload 与后端 `/topic-frames` 返回对拍一致；播放 4 路 strict-wait 无卡顿；开关独立可回滚。

## 阶段 3：清理

- 旧 `/clips/members`、`/clips/member`、`/clips/topic-frame(s)` 打 `@Deprecated` + 访问计数日志，观察 1-2 周
- **不删除**：本地数据源模式永久依赖旧接口；开关关闭时也是降级路径
- 无外部流量后再评估删除

## 风险清单与回滚

| 风险 | 缓解 |
|---|---|
| CORS 漏配 → 直连全挂 | 阶段 0 先于一切上线步骤验证 |
| 原图解码内存爆炸 | `resizeHeight: 480` 降采样，内存与现状持平 |
| 带宽 10-30 倍增长致追帧卡顿 | 已确认接受；观察追帧窗口水位，必要时调 `SECONDARY_LEAD_LIMIT` |
| 签名过期（60 分钟） | 前端缓存带 expireAt，403 自动重签一次 |
| 阶段 2 无法独立回滚 | 成员 / topic 两个独立开关 |
| viewer tar（无版本路由）寻址错误 | `resolveMembers` 必须复刻 `ViewerLayout.isViewerTar` 分支 |

**回滚**：任一开关置 `false` 即回退（前端无需发版回退，改环境变量重启即可）；签名端点异常时前端自动降级旧接口。

## 边界情况确认

- **label 数据源**：本期排除（独立桶 + 独立接口，成员即 `bos:/` 直路径，后续可作为阶段 1.5 纳入）
- **本地数据源**：前端 `^bos:/` 正则判断自动走旧接口，永不直连
- **播放中签名过期**：内存 ImageBitmap 缓存不受影响，仅新请求触发重签
- **失败帧语义**：直连实现失败帧返回 null，与 BIMG 语义一致，追帧循环标记逻辑不受影响
