# debug-bos-gt-load-fail

## 症状
BOS 数据源 GT 页反复 toast「1 帧 GT 加载失败」/「5 帧 GT 加载失败」。本地数据集正常。

## 约束（用户）
- 只允许加 console.log，错误必须 String 化便于复制；禁止其他代码修改（不修复）。

## 链路
GtFrameLoader.fetchFrame → fetchWithRetry → rawFetch(BOS) → bosRequest → getCredentials(STS) → signedFetchWithRetry → signedFetch → fetch(`https://{bucket}.{endpoint}/{allowedPrefix}{path}`)
失败聚合：fetchFrame catch → failedFrames + onFrameFailed → GtFailureToast（400ms 聚合「N 帧 GT 加载失败」）。
预取 ±2 关键帧 → 一次 burst 最多 5 帧失败（与「5 帧」吻合）。

## 假设
- H1 BOS key 拼接错误/对象不存在 → HTTP 404（tree path 与 allowedPrefix 拼接问题，或 BOS 上 GT 布局不同）
- H2 CORS/签名/STS 失败 → fetch TypeError(Failed to fetch) 或 403
- H3 10s 超时 race → err=GT_JSON_TIMEOUT（reason=timeout）
- H4 BOS GT JSON schema 不符 → sanitize/parse 抛错（reason=fail，err=SyntaxError/帧根非对象）
- H5 后端 /sts/token 失败 → getCredentials 抛错（err=请求失败/账号未登录）

## 插桩（仅 console.log，前缀 [GT-DBG]，单行 JSON）
文件：cloud_viewer/src/pages/GtAnnotationPage/gt/GtFrameLoader.ts
- rawFetch BOS 分支：clipRoot + key
- fetchWithRetry：http1/http2（status+url）、retry（err）、body（len+head100）
- fetchFrame catch：FAIL（type/version/realIndex/path/reason/err/cause）

## 证据
Round 1（用户复制，prod BOS：bos:/adc-data-process-prod/clips/l4/20260731/E2507_2808/clip_...）：
- 2 帧 autolabel_od/v1 纯 ts 文件：http1=200，body 合法 JSON（len≈31KB）→ 成功。
- 摘录中无 FAIL/retry/http2 行 → 失败帧证据缺失。
- 初步：H1(key 拼接)/H2(CORS)/H4(schema)/H5(STS) 对已成功帧排除；新格式 BOS 链路通。
- 待补：FAIL 行（reason/err/cause/path）。已请用户过滤 `GT-DBG] FAIL` + Pager 步进 3~5 帧触发新预取失败。

## Round 2 关键发现
- 全 src 仅两个 GtFailureToast 实例：
  - useGtFrame.ts:137 label='GT' ← GtFrameLoader.onFrameFailed（已插桩，日志全 200 成功）
  - GtMainView.tsx:223 label='点云' ← GtPcdLoader.onFrameFailed（**原先未插桩**）
- 「N 帧 GT 加载失败」只能来自 GtFrameLoader（必伴随 [GT-DBG] FAIL）；用户只见成功日志却见 toast
  → 高度怀疑实际 toast 是「N 帧 **点云** 加载失败」（GtPcdLoader，BOS PCD 大文件易超时/失败），被误读为 GT。
- 已补插桩：GtPcdLoader.fetchPcd catch [PCD-DBG] FAIL；fetchBuffer BOS 直连 [PCD-DBG] bos-pcd / http；
  bosDirect.fetchMemberBufferDirect null 分支 [PCD-DBG] member-null。
  真实 BOS 段错误另有既有日志 [bosDirect][range-fail] err=…（L175）。

## Round 3 证据（用户复制，prod BOS）
- GT JSON：全部 http1=200 + 合法 body → GT 链路无失败。
- PCD 成功：bos-pcd ok:true bytes≈2.3~3.1MB（front_long 2.3MB / left,right ≈3MB）。
- PCD 失败：[PCD-DBG] FAIL key=84:right/86:left/87:right/88:left/88:right，**reason=timeout，err=Error: GT_PCD_TIMEOUT**。
- 随后 member-null bytes:0 + bos-pcd ok:false（超时 abort 导致 Range GET 中断 → 空字节）。
- [bosDirect][range-fail] err=**signal is aborted without reason**（= fetchPcd 超时后主动 abort 的下游结果，非根因）。

## 假设判定
- H1 key/404：REJECTED（GT 200；PCD 多数 ok:true）
- H2 CORS/403/签名：REJECTED（无 403 / Failed to fetch；range-fail 是 abort 非网络错）
- H3 超时：**CONFIRMED**（全部 reason=timeout / GT_PCD_TIMEOUT）
- H4 schema：REJECTED（GT body 合法；PCD 未达 parse 即超时）
- H5 STS：REJECTED（sign-members 正常，大量 ok）

## 根因（CONFIRMED）
toast 实为「N 帧 **点云** 加载失败」（GtPcdLoader，label='点云'），非 GT JSON。
机制：GtPcdLoader.fetchPcd 的 **10s 超时 race（LOAD_TIMEOUT_MS=10_000）** 先于 Range GET 完成触发
→ GT_PCD_TIMEOUT → 主动 abort 在途请求（range-fail "signal is aborted without reason"）
→ fetchMemberBufferDirect 返回 null（"成员不存在"）→ failedFrames + onFrameFailed → 聚合 toast。
诱因：±2 关键帧预取 × 多路 lidar（left/right ≈3MB/帧）并发，叠加浏览器同 origin 6 连接上限
+ prod BOS 延迟/带宽；**超时计时从 load() 调用即开始**，排队等待连接的请求未开始下载就耗尽 10s 预算。
front_long（2.3MB 较小）成功率高、left/right（3MB）后段帧（84/86/87/88=预取窗口）易超时，与排队/带宽假设吻合。

## 修复方向（用户禁止改代码，仅建议，未实施）
1. PCD 超时调大（如 30s）或计时起点改为「实际开始下载」而非 load() 调用；
2. 降低 PCD 预取并发（±1 窗口 / 限制同时在途路数），缓解 6 连接排队；
3. 区分「排队等待」与「下载」两段超时。

## Round 4 证据（localhost-1796261809522.log，快速连点下一帧）
- 该日志为**计时插桩前**版本（无 enter/t/inflight 字段，HMR t=1796261004262）。
- PCD FAIL ×44，全部 reason=timeout / GT_PCD_TIMEOUT，跨帧 101~112 × front_long/left/right。
- GT FAIL ×1：realIndex=112 path=…262266432000.json reason=timeout / **GT_JSON_TIMEOUT**。
- **决定性**：同一 path …262266432000.json 既有 FAIL(timeout) 又有 http1 **status:200**
  → 资源存在且最终下载成功，但响应头到达 >10s（被并发 PCD 大传输堵在连接队尾）→ 超时先触发。
  直接坐实「队头阻塞 / 排队延迟」，排除 key/404/CORS/schema/STS。
- 加剧因素：GtFrameLoader 超时**不 abort** 在途请求（仅 PCD abort）→ 超时 GT 请求继续占连接，恶化拥塞。

## 最终根因（CONFIRMED，GT+PCD 统一）
快速连点下一帧 → 每次 seek 触发 ±2 预取（5 GT + 5×N PCD），seek 不取消陈旧在途请求
→ 在途请求远超浏览器同 origin 6 连接上限 → 3MB PCD Range GET 长时间占连接，
小 GT JSON 与队尾 PCD 排队 >10s → 10s 超时 race（计时从 load() 起）先触发
→ GT_JSON_TIMEOUT / GT_PCD_TIMEOUT → failedFrames 哨兵 + 聚合 toast「N 帧 GT/点云 加载失败」。
慢速/静止并发少 → 全 200；快速连点 → 高频超时。与全部现象吻合。

## Round 5 量化证据（localhost-1796262031542.log，含计时字段）
- **inflight 峰值 = 59**（浏览器同 origin 上限 6）；166 个采样中 132 个 >6 → 严重排队。
- GT JSON：19 enter / 19 最终 resp **全 200** / 10 FAIL timeout。
  失败帧 enter→resp = 9983~10779ms（均 >10s）且 status=200 → 文件存在且下载成功，仅因排队超 10s 被判超时。
  GT enter→resp：min 162ms / max 10779ms / avg 8654ms。
- PCD：64 enter / 64 resp / 52 FAIL timeout；失败 enter→resp ≈ 10002ms（恰为 10s 超时），ok=false（超时 abort→空字节）。
  enter 时 inflight 随连点递增 5→28→59 → 陈旧预取不取消、请求堆积实锤。

## 量化结论
队头阻塞 + 连接饱和 + 10s 超时从 load() 计时，三者叠加完全坐实。
GT 全 200 但 10 帧排队 >10s 超时；PCD 52 帧恰在 10s 被 abort。inflight 59 ≫ 6。

## 状态
progress_status: root-cause-confirmed-quantified（证据闭环；插桩临时 console.log，待用户决定修复/清理）
