# 后端知识库：cloud_viewer_backend（已废弃）

> **此项目已废弃，永远不要做任何修改。**
>
> 真正的后端服务是 **Java Spring Boot**（`adc-data-management-server`，路径 `/Users/deepway/workshop/gitcode/adc-data-management/adc-data-management-server`），负责所有核心数据逻辑（BOS Range GET、图片压缩、索引加载、label 数据源处理）。Java 后端的线程池配置在 `VizExecutorConfig.java`（vizSegmentExecutor 16 线程 / vizImageExecutor 8 线程），批量请求上限 `MAX_MEMBER_REFS = 200`（VizClipService.java），跨 tar 并发拉取在 `BosClipSource.java`。
>
> 以下内容仅作为历史参考保留。
>
> **重大架构变更（2026-08-30 P1~P2 重构后）**：旧的 `/api/data/*` + sprite/batchImages/prefetch/MemberCache 链路已**全部删除**，由 clip v2 数据源抽象（`ClipSource` 接口 + `LocalClipSource` + `BosClipSource` + `POST /api/v2/clips/*`）替代。本文档基于 v2 现状重写。

## 1. 技术栈与配置

| 项 | 内容 |
|---|---|
| 运行时 | Node ESM（`"type": "module"`），TypeScript 5.6 target，dev 推荐 Node 22（无 engines 声明） |
| 框架 | Express 4.21 + cors + express.json（`BODY_LIMIT` 默认 1mb） |
| BOS | `@baiducloud/sdk`（**仅 inspect + download 链路**）+ 手写 BCE v1 HMAC-SHA256 签名 fetch（**流式查看链路**）。双轨并存，无相互依赖 |
| 其他 | hyparquet + hyparquet-compressors（index.parquet 解析）、sharp 0.35（**150p WebP 压缩**）、zod 4（**仅 config 与 inspect/download 校验**）、pino（结构化日志） |
| 脚本 | dev: `tsx watch src/server.ts`；build: `tsc`；start: `node dist/server.js` |

### 环境变量（.env.example + config/index.ts Zod 校验，错误即 exit(1)）

| 变量 | 默认 | 说明 |
|---|---|---|
| `BOS_AK` / `BOS_SK` | — | 未配置时**服务仍启动**，但 BOS 接口（inspect/download + clip 路径为 `bos:/` 时）抛 `BosNotConfiguredError(503)` |
| `BOS_ENDPOINT` | bj.bcebos.com | BCE v1 签名 host 前缀 |
| `PORT` | 3210 | |
| `DOWNLOAD_DIR` | downloads | **相对启动 cwd 解析**（从不同目录启动落点漂移） |
| `DATA_DIR` | ../point_cloud | **当前未在 v2 链路使用**（v1 旧链路残留） |
| `CORS_ORIGIN` | http://localhost:5175 | **多源逗号分隔**；与前端实际端口 5182 不一致（开发走 Vite proxy 不受影响） |
| `DOWNLOAD_CONCURRENCY` | 8 | |
| `BOS_MAX_KEYS` | 1000 | SDK 列举分页大小 |
| `TASK_TTL_MS` / `TASK_CLEANUP_INTERVAL_MS` | 1h / 5min | 终态任务清理 |

## 2. 服务器装配（app.ts 中间件顺序）

```
CORS(cors.origins) → express.json(bodyLimit) → requestId
→ GET /api/health（app 级）
→ 依赖注入（BOS 未配置时创建 Proxy 占位 BosService，任何属性访问抛 503）
→ app.use('/api', createRouter({bosService, downloadService}))
→ /api/files 静态服务（express.static → DOWNLOAD_DIR；.pcd→octet-stream，.json→application/json）
→ 404 → errorHandler
```

- `app.ts` 与 `server.ts` 分离：便于测试只导入 app 不监听
- 优雅关闭：`server.close` → `taskService.dispose()`，5s 超时强退；`unhandledRejection` 仅记日志，`uncaughtException` 记日志后 `exit(1)`
- `/api/health` **双注册**（app.ts 与 routes/index.ts）；router 版永不执行（顺序在前），死代码

## 3. BOS 数据组织结构（hybrid 标准化 clip）

```
bos:/<bucket>/<clip_dir>/                        # 或本地绝对路径
├── calibration_fix/calib.json                    → 标定修复文件（可选，仅 BOS 链路探测）：存在即优先于版本自带标定；
│                                                    严格模式——404 回退，非法 JSON/读取失败抛错
└── clip_standardization/latest.json              → { "version": "<version>" } 版本指针
    └── <version>/                                （如 20260830041328439）
        ├── clip_manifest.json                    → alignment_profiles{primary, frame_count, main_sensor_topic, relative_path?}
        │                                            + parsed_storage.format === 'hybrid'
        ├── calibration/calib.json 或 calib/calib.json
        │                                            → camera.intrinsics[channel]{image_width/height, fx,fy,cx,cy, camera_model, distortion[8]}
        │                                            → camera.extrinsics[channel]{yaw,pitch,roll, x,y,z}
        │                                            → lidar.extrinsics[channel]{yaw,pitch,roll, x,y,z}
        ├── aligned/<profile>/index.json           → frames[].channels[].{frame_id, path}（v2 主探测路径）
        ├── aligned/<profile>/profile.json         → channels[名].{kind, sensor_kind}（相机=lidar 分类权威）
        └── parsed/camera/<sensor>/{index.parquet, payload.tar}
              parsed/lidar/<sensor>/{index.parquet, payload.tar}

index.parquet 列: frame_id / logical_path / payload_offset / payload_length
```

**关键设计**：
1. 帧数据按传感器打包成 TAR（`payload.tar`）；`index.parquet` 记录成员字节偏移
2. 读取时**只 Range GET 拉 TAR 段**（`bosRangeBytes(start, start+size-1)`），再 `Buffer.subarray` 切分，**不下载整个 TAR**
3. v2 **不依赖字符串猜测扩展名**：成员寻址精确匹配 `index.parquet` 的 `frame_id` 列（与 aligned/index.json 的 `channel.frame_id` 一一对应）
4. 标定参数 `buildDatasetIndex` **已能正确解析**（不再"全部置零"）：从前端 `CameraInfo.fx/fy/cx/cy/distortion/rotation/translation` 字段确认从 calib.json 读出

## 4. 模块结构（src/）

### 4.1 clip/（v2 数据源抽象，DRY 重构后核心）

| 文件 | 职责 | 要点 |
|---|---|---|
| `types.ts` | `ClipSource` 接口 + 元数据类型 | `MemberRef = {tar, frame}`、`MemberBulkResult = Array<MemberBytes\|null>`（失败项为 null，槽位保留） |
| `createClipSource.ts` | 工厂 + 单例 | `isBosPath` 区分；`LocalClipSource`/`BosClipSource` 各持**单例**（`localSource` / `bosSource`），缓存（parquet index 64 条）跨请求共享 |
| `LocalClipSource.ts` | 本地实现 | `kind='local'`；`open(file, 'r')` + `handle.read(buf, 0, size, start)` 精确读取；`readMembers` 逐个读取（本地 IO 快无需合并）；`tarIndexCache: Map<string, Promise<Map>>` LRU 64 |
| `BosClipSource.ts` | BOS 实现 | `kind='bos'`；`readMembers` 按 `tar` 分组 → 各自**分段归并 + 段间并发 4** Range GET（注入 `bosRangeBytes`）→ 失败帧保持 null；`indexCache: Map<bucket/tarKey, Promise>` LRU 64 |
| `tarMember.ts` | TAR 索引解析 | `parseTarIndexBuffer` 用 hyparquet 读 `frame_id/logical_path/payload_offset/payload_length`；显式判空防 `Number(null)===0` 误判；`memberContentType` 按扩展名（pcd→octet-stream、png/webp→image/xxx、其它→image/jpeg） |
| `segmentedFetch.ts` | 分段归并（纯逻辑） | 贪心归并连续区间（gap≤512KB 并入同段）；单次总拉取硬上限 128MB（超限 ValidationError 400）；段间并发 4；`bytes` 用 `subarray` 零拷贝视图；`Stats{segments, fetchedBytes, memberBytes}` |
| `buildDatasetIndex.ts` | 索引构建（数据源无关） | 从 `JsonReader` 注入读取能力；`profilesFromManifest` 提取 profiles + primary；`buildClipIndex` 探测 `aligned/<profile>/` 或 `artifacts/aligned/<profile>/` 兜底；`buildCameraInfo/buildLidarInfo` 解析 calib.json；frame 转换 `path#{frame_id}`（不再拼扩展名） |
| `sensorRegistry.ts` | 传感器命名注册表（DRY） | `CAMERA_NAME_MAP`（front_long/short/wide + 6 路 left/right）+ `LIDAR_NAME_MAP`（front_long/left/right）；`sensorNameToId` 兼容两种命名（新结构 `front_wide_camera` / 旧结构 `camera_front_long_h265compressed`）；`inferGroup` 按前缀推断 front/left/right |
| `bimg.ts` | 批量图片打包 | `packBimg(frames)` → `Buffer`；格式 `[4B magic 0x42494d47][4B count][count×4B length][...bytes]`；null 帧写 length=0；**前后端镜像，强约束"改格式同步两端"** |
| `compressImage.ts` | sharp WebP 压缩 | `compressToWebP(buf, {height, quality})` → `Buffer`；`height=150`（短边 150，保持宽高比，不放大 `withoutEnlargement`）；`quality=75`；**失败降级返回原图**（不中断） |

### 4.2 bos/（BOS 访问层）

| 文件 | 职责 | 要点 |
|---|---|---|
| `bosRange.ts` | **流式直读核心** | 手写 BCE v1 HMAC-SHA256 双层签名（1800s 有效期）；`bceEncode` RFC3986 风格 + `keepSlash` 选项；`bosRangeBytes` Range GET 带**三重校验**（HTTP 206 + `Content-Range: bytes start-end/total` 正则 + 字节长度 === end-start+1）；429/5xx 指数退避重试 3 次（200/400/600ms）；**≥1MB 请求每 2MB 输出带宽诊断**（`[bos-range]` 前缀 console.log，生产噪音）；`parseBosUri` 路径解析（兼容 `bos://` / `bos:/` / `bos:`）；`bosFetch` 签名全量 GET；`bosReadJsonSafe` 失败返 null；`bosListDirs` 用 `delimiter=/` 列举一级子目录；`bosHead` 签名 HEAD（**死代码**） |
| `BosService.ts` | **SDK 轨道** | 仅 inspect/download 使用；`listObjects` marker 分页 + `BOS_MAX_KEYS`；`listSubdirs` delimiter；`getObjectToFile` 走 SDK |
| `clientFactory.ts` | SDK 客户端 | AK/SK 缺失抛 `BosNotConfiguredError(503)` |
| `pathParser.ts` | 路径解析 | 兼容 `bos://` / `bos:/` / `bucket/prefix` 三种；prefix 强制补尾 `/`；与 `bosRange.parseBosUri` **重复实现**（语义略异） |

### 4.3 controllers/（按职责拆分）

| 文件 | 端点 | 职责 |
|---|---|---|
| `ClipController.ts` | `POST /v2/clips/versions` / `POST /v2/clips/profiles` / `POST /v2/clips/index` / `GET /v2/clips/member` / `POST /v2/clips/members` | v2 数据源 CRUD；构造函数注入 `ClipSourceFactory`；`MAX_MEMBER_REFS=50` 单批上限；`COMPRESS_HEIGHT=150` 短边；`COMPRESS_CONCURRENCY=4` 4 worker 并行压缩；`compressFrames` 用 cursor 模式（`worker` 循环取 idx 自增） |
| `InspectController.ts` | `GET /api/inspect?bosPath=` | 探测 BOS 目录子目录与对象统计 |
| `DownloadController.ts` | `POST /api/download` / `GET /api/download/:taskId/status` / `POST /api/download/:taskId/cancel` | 异步下载任务管理 |
| `MiscController.ts` | `HealthController.check` / `TaskController.listTasks` / `DatasetController.listDatasets` | 健康检查 + 任务列表 + 旧数据集列表（**`/api/datasets` 死代码**） |
| `schemas.ts` | zod schema | 仅 inspect/download 用 zod；clip 全部用手动 if-throw |

## 5. API 端点总表

### 5.1 Clip v2 数据源（核心链路）

| 端点 | 方法 | 请求体 / 查询 | 响应 |
|---|---|---|---|
| `/api/v2/clips/versions` | POST | `{clipRoot}` | `{versions: VersionInfo[]}`（latest 置顶，isLatest 标记） |
| `/api/v2/clips/profiles` | POST | `{clipRoot, version}` | `ProfilesResult{profiles, primary}` |
| `/api/v2/clips/index` | POST | `{clipRoot, version, profile}` | `{index: DatasetIndex}` |
| `/api/v2/clips/member` | GET | `?clipRoot=&version=&tar=&frame=` | 单帧原图 4K（**无 sharp 压缩**）；`Content-Type` 按 logicalPath 推断；`Cache-Control: public, max-age=3600` |
| `/api/v2/clips/members` | POST | `{clipRoot, version, refs: Array<{tar, frame}>}`（上限 50） | `application/octet-stream`（**BIMG 协议**：150p WebP 压缩，4 路并发 sharp，`Cache-Control: no-cache`） |

### 5.2 BOS inspect / 下载

| 端点 | 方法 | 说明 |
|---|---|---|
| `/api/inspect?bosPath=` | GET | 探测 BOS 目录：`{ok, bucket, prefix, subdirs, totalFiles, totalBytes, totalMB}` |
| `/api/download` | POST | `{bosPath, subdirs?}` → `202 {taskId}` 启动异步下载 |
| `/api/download/:taskId/status` | GET | `TaskResponseDTO`（含 `progress%`） |
| `/api/download/:taskId/cancel` | POST | 协作式取消（仅置标志，传输中文件不中断） |
| `/api/tasks` | GET | 任务列表（隐藏内部字段） |
| `/api/datasets` | GET | **死代码**（v1 旧 `/datasets` 扫描，DATA_DIR 路径已断） |

### 5.3 健康检查

| 端点 | 方法 | 响应 |
|---|---|---|
| `/api/health` | GET | `{ok, service, bosConfigured, downloadDir}`（**暴露 downloadDir 绝对路径**） |

**⚠️ 已删除的接口**（v2 重构时移除）：`/api/data/*` / `/api/data/:dataset/prefetch` / `/api/data/:dataset/batch-images` / `/api/data/:dataset/sprite` / `/api/data/:dataset/*`（单帧）。这些接口的前后端代码、缓存（MemberCache/TarIndexCache）、API 镜像（`fetchBatchImages`/`fetchBatchSprite`/`prefetchImages`/`prefetchStream`）全部已删除。**文档中如出现这些接口名，属过时描述**。

## 6. 服务层（src/services/）

- **`DownloadService.ts`**：fire-and-forget（`POST /download` 立即返回 202，**不阻塞**）；状态机 `pending → listing → downloading → completed/failed/cancelled`；**不打包 zip/tar**，按 `relPath` 原样落盘 `downloads/{datasetName}/`；用 SDK 拉
- **`TaskService.ts`**：模块级 Map 单例；任务 ID `randomUUID().slice(0,8)`（**8 字符可枚举**）；TTL 清理（终态 1h 后删）；`toDTO` 隐藏内部字段
- **BosService**：见 §4.2

## 7. 错误体系与日志

- `AppError(message, statusCode, code)` 基类 → `ValidationError(400, VALIDATION_ERROR)` / `NotFoundError(404, NOT_FOUND)` / `BosNotConfiguredError(503, BOS_NOT_CONFIGURED)`
- `errorHandler`：ZodError → 400 + `details[]`；AppError → 对应码；未知 → 500 **message 透传**（**可能泄露内部细节**）
- `requestId`：优先复用 `X-Request-ID` 头，回设响应头
- 日志**双轨**：
  - pino 结构化（约定 `logger.info({ctx}, 'msg')`）——生产 JSON 收集能正确解析
  - `ClipController` / `bosRange` / 旧 `DataController` 大量 `console.log`（`[bos-range]` / `[batchImages]` / `[sprite]` 前缀）——**生产 JSON 收集会漏 console 行**，需统一为 pino

## 8. 前后端契约

- 权威类型：`src/types/index.ts` 的 `CameraInfo` / `LidarInfo` / `FrameInfo` / `DatasetIndex` / `VersionInfo` / `ProfileInfo`（前端 `types/index.ts` 手工镜像，**变更需同步两处**）
- 单帧 URL：前端 `fetchMemberBytes` → `GET /v2/clips/member?clipRoot=&version=&tar=&frame=`；**`#` 是 TAR 成员分隔符必须编码**（`URLSearchParams` 一次编码 tar + frame）
- 二进制协议 BIMG（v2 唯一保留）：前端 `api.ts` `fetchMembers` 解析与后端 `bimg.ts packBimg` 严格镜像（magic `0x42494d47`、字段序、4B length）
- BIMG 帧数据：150p WebP（`quality=75`），与后端 `ClipController.compressFrames`（sharp 4 路并发）严格对应

## 9. 核心数据流速查

### 9.1 Clip v2 流式直读（前端 useFramePlayer + 后端 ClipController）

```
加载索引：
  fetchVersions / fetchProfiles / fetchClipIndex → POST /api/v2/clips/*
    → createClipSource(clipRoot) → Local/Bos 单例
    → source.readIndex(clipRoot, version, profile)
    → buildDatasetIndex(JsonReader, version, profile)
        ├─ readJson('clip_manifest.json')        → alignment_profiles + primary
        ├─ readJson('aligned/<profile>/index.json' | 'artifacts/aligned/<profile>/index.json')  ← 兜底
        ├─ readJson('calibration/calib.json' | 'calib/calib.json') ← 兜底；BOS 链路若命中
        │   <clipRoot>/calibration_fix/calib.json（fixedCalib）则跳过本步直接用修复标定
        └─ readJson('aligned/<profile>/profile.json') → 权威 channels
    → 返回 DatasetIndex（cameras[] 含 fx/fy/cx/cy/distortion/外参；lidars[]；frames[]）

批量取图（路径 A~D）：
  fetchMembers(clipRoot, version, refs[]) → POST /api/v2/clips/members
    → source.readMembers → 本地逐个 handle.read | BOS 按 tar 分组 + 分段归并 + 段间并发 4
    → ClipController.compressFrames（sharp 4 路并发 150p WebP）
    → packBimg(frames) → application/octet-stream
    → 前端 fetchMembers 解析 BIMG → Promise.all(createImageBitmap) → LRU Map

单帧降级（路径 E）：
  fetchMemberBytes(clipRoot, version, tar, frame) → GET /v2/clips/member
    → source.readMemberBytes → 本地 raw | BOS bosRangeBytes
    → res.end(buf)  ← 4K 原图，无 sharp 压缩
    → Cache-Control: public, max-age=3600（浏览器缓存 1h）
```

### 9.2 BOS 下载链路（仅 SDK）

```
POST /api/download → 202 {taskId} + TaskService 立即返回
  → DownloadService 异步：
      BosService.listObjects(marker 分页)
        → runWithConcurrency(8) BosService.getObjectToFile → downloads/{name}/{relPath}
  → 前端轮询 /api/download/:taskId/status
  → 完成后 /api/files/{relPath} 静态访问
```

## 10. 已知问题与技术债（v2 现状，2026-09-01 更新）

### 安全隐患（按严重度）
1. **全服务无认证**：bosPath / clipRoot 无 bucket 白名单，任何能访问 3210 的人可借服务器凭证拉任意 bucket 数据（公网暴露 = 凭证泄露级风险）。**与 v1 文档描述一致**。
2. **任意本地路径枚举**：`POST /api/datasets/scan` 接受任意 path 返回目录结构（v1 残留，**未在 v2 启用**，但 `DatasetController` 仍注册）
3. **任意本地文件读取**：`serveFile`（v1）的 `root` 参数无白名单（v2 链路已不直接用，但下载链路仍可能）
4. **路径前缀校验缺陷**：`startsWith(expectedPrefix)` 未追加 path.sep——兄弟目录名前缀相同可绕过（如 `data` vs `data2`）；修法 `normalized === prefix || startsWith(prefix + sep)`（v1 残留，**v2 链路无路径校验**）
5. `sanitizeDatasetName` 含 `..` 抛普通 Error → 500 而非 400（应为 ValidationError）
6. 500 透传内部错误 message；`/api/health` 暴露 `downloadDir` 绝对路径
7. 任务 ID 8 字符可枚举（结合无鉴权可查他人任务）

### 性能瓶颈
1. **全内存缓冲**：`bosRangeBytes` 用 `await res.arrayBuffer()` / `readBodyWithDiagnostics` `Buffer.concat` 一次性拉齐 → 内存峰值 = 单段字节（128MB 上限）。前端 `fetchMembers` 也一次性解析完整 BIMG body → 高分片场景下峰值高。**v1 的"全包下载"问题已通过分段归并解决**（旧 batchImages 一次 Range GET 拉 [首帧,末帧] 整段已修复为 fetchBatchSegments，详见旧 §10.2）
2. **并发压缩**：`COMPRESS_CONCURRENCY=4` 限制 sharp 同时解码 4 张 4K，避免内存峰值；前端批 7 / 批 6 + 后端并发 4 = 3 帧排队，可接受
3. **诊断 console.log 生产常开**：`[bos-range]` ≥1MB 请求每 2MB 一行；其他 controller 也有；生产 JSON 日志收集会漏
4. **TaskService Map 无上限**：任务 ID 唯一，终态 1h 后清，但 1h 内累积不设上限（极端情况 OOM）
5. **BosService SDK**：与手写 BCE 签名两套实现并存；后续可考虑统一

### 技术债
1. **重复实现**：
   - `bosRange.parseBosUri` ↔ `pathParser.parseBosPath`（v1/v2 兼容问题）
   - `IndexedDB` 跨会话缓存（设计文档提及）**未实现**
2. **死代码**：
   - `bosHead`（bosRange.ts 导出无引用）
   - `BosService` 中 `pino-http` 依赖（package.json 装了但未使用）
   - `routes/index.ts` 中 `/api/health` 双注册（routes 版永不到达）
   - `MiscController.DatasetController`（`/api/datasets` 旧接口，已与 DATA_DIR 脱节）
3. **配置旁路**：v1 时代 `BOS_MEMBER_CACHE_MAX_BYTES` 绕过 config 直读 process.env；v2 已删除该配置（无 MemberCache）
4. **校验风格不统一**：inspect/download 用 zod，clip 全部手动 if-throw（`ClipController.parseClipRoot/parseClipRootOnly`）
5. **无测试、无 lint 脚本**：有 eslint-disable 注释但无 eslint 配置，疑似从其他项目移植
6. **CORS_ORIGIN=5175 vs 前端实际 5182**：开发走 Vite proxy 不受影响；生产部署需手动同步
7. **bosFetch 签名用 `bceEncode`、URL 查询串用 `encodeURIComponent`**（特殊字符时可能签名失配，当前用途安全）
8. **package.json 描述滞后**：`"BOS 数据下载后端服务"`（应改为"clip 数据源服务（BOS Range GET 流式查看 + 异步下载）"）
9. **fetchMemberBytes 单帧无压缩**：详见 frontend-knowledge.md §12-#6，与 BIMG 批量路径形成 200~300 倍体积差

### 已解决（v1 时代问题，文档 §10 中保留但已不再适用）
- ~~批量 sprite 帧离散时拉无用字节~~ → v2 移除 sprite 方案
- ~~MemberCache 图片与 PCD 混存~~ → v2 无 MemberCache（每次 fetchMembers 重新压缩）
- ~~batchImages 偏移查询串行 await~~ → v2 移除 batchImages
- ~~prefetchBatch 20ms 轮询~~ → v2 移除 prefetch
- ~~DatasetService.indexCache 永不过期无上限~~ → v2 重构 buildDatasetIndex，无该缓存
- ~~BosClipRegistry 命中不续命~~ → v2 重命名/重构，缓存用 Map 插入序 LRU

## 11. 代码约定

- ESM `.js` 后缀导入（`import { xxx } from './foo.js'`）
- 类属性风格中间件（`fn = async (req, res, next) => {}` 保持 `this`）
- 控制器统一 `try/catch → next(err)` 收敛到 errorHandler
- 降级模式：compressImage 失败返原图；sprite 失败帧留黑（已删除）
- 缓存三共同模式：**值 Promise 化**（并发去重）+ 失败清槽（仅在缓存值仍为该 task 时清除，避免误删 LRU 淘汰后重新缓存的新条目）+ 容量淘汰（`Map.size > MAX` 时 `keys().next().value` 取最旧删除）
- 单例：`localSource` / `bosSource` / `taskService` 模块级实例
- 日志约定：pino 优先（`logger.info({ctx}, 'msg')`）；遗留 `console.log` 仅在诊断 / 临时调试使用
