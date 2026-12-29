# 06 — 数据流（knn-search）

> 路径约定见 [AGENT.md](AGENT.md)。

## 1. 全景数据流

```mermaid
graph TB
    subgraph 上游[BOS 对象存储]
        P1[adc-data-process-prod<br/>clips/l4/日期/车号/clip/<br/>clip_standardization/批次/parsed/camera/front_wide_camera/<br/>payload.tar 或 data.tar + index.parquet]
        P2[adc-data-asset-prod<br/>datasets/DS-CLIP-ANNOTATION-*/v1/items.parquet<br/>标注清单 storage_uri]
    end
    subgraph 模型服务[阿里云 NLB :8000 公司机器学习平台]
        EMB[qwen3-vl-embedding-8b<br/>/embed /embed/base64 /embed/url]
        VLM[qwen4-35b-a3b<br/>/v1/chat/completions vLLM json_schema]
    end
    subgraph 灌库[scripts/ Python 管线]
        MP[mining_pipeline.py 契约 SSOT]
        ING[ingest_front_wide_day / ingest_clip_csv / ingest_annotation_items]
        CAP[caption_front_wide 描述补写]
        BEH[ingest_clip_behavior Clip 行为]
        BF[backfill_text_vec 占位回填]
    end
    subgraph 数据面[SelectDB Doris 4.x]
        FT[dwd_mining_clip_frame_di<br/>帧: image_vec+text_vec+caption+tags+scene]
        CT[dwd_mining_clip_di<br/>Clip: text_vec+行为描述+scene]
    end
    subgraph 在线[knn-search 后端 18090]
        BE[SearchApplicationService]
        PG[(PG mining_*<br/>配置+历史)]
    end
    P1 --> ING & CAP & BEH
    P2 --> ING
    ING --> EMB & VLM
    CAP --> EMB & VLM
    BEH --> EMB & VLM
    BF --> EMB
    ING --> FT
    BEH --> CT
    CAP --> FT
    BF --> FT
    FT --> BE
    CT --> BE
    BE --> PG
    BE -- 查询向量 batch=1 同口径 --> EMB
    BE -- 帧图 Range GET --> P1
    FE[knn-search-fe / 门户] --> BE
    MB[数据挖掘后端内网] -- /api/internal/semantic/recall --> BE
```

## 2. 数据来源

| 来源 | 内容 | 证据 |
|---|---|---|
| BOS `adc-data-process-prod` | 路采 clip 标准化产物：`clips/l4/<yyyyMMdd>/<vehicle>/<clip_id>/clip_standardization/<数字批次>/parsed/camera/front_wide_camera/{payload.tar|data.tar, index.parquet}`；多批次取最新（resolve_camera 按批次名倒序） | `S/ingest_front_wide_day.py` L112-132、`S/mining_pipeline.py` BUCKET/CAMERA_DIR 常量 |
| BOS `adc-data-asset-prod` | 标注数据集清单 items.parquet（storage_uri 指回 process 桶 clip 目录） | `S/ingest_annotation_items.py` DEFAULT_URI |
| CSV 清单 | 「Clip 编号」「Clip 路径」两列 | `S/ingest_clip_csv.py` load_rows L40 |
| Embedding 服务 | Qwen3-VL-Embedding-8B，原生 4096 维 MRL 截断 1024，L2 归一化；空闲 ~5 分钟让出显卡，冷启动 503 | `docs/qwen3-vl-embedding-8b-api.md` |
| VLM 服务 | Qwen4-35B-A3B（vLLM，temperature 0.2，enable_thinking=false，json_schema strict） | `S/mining_pipeline.py` CHAT_URL/CHAT_MODEL/call_vlm_structured L721 |
| 早期样例 | ingest_front_wide_sample.py 读 viewer 缩略图、只算 image_vec、text_vec 写占位单位向量 | `S/ingest_front_wide_sample.py` 头注释 |

> clip 标准化产物由采集/管理链路（adc-data-collection / adc-data-management）产出到 BOS；本仓只消费，不生产原始数据。

## 3. 数据去向

| 去向 | 写入方 | 内容 |
|---|---|---|
| SelectDB `dwd_mining_clip_frame_di` | ingest_front_wide_day / ingest_clip_csv / ingest_annotation_items / caption_front_wide / backfill_text_vec | 帧行（22 列，含双向量） |
| SelectDB `dwd_mining_clip_di` | ingest_clip_behavior / ingest_clip_csv | Clip 行为行（21 列，text_vec） |
| PG `mining_search_history` | 后端 recordHistory | 每次检索（含策略快照/延迟分解/userId） |
| PG `mining_*` 配置 6 表 | ConfigApplicationService / DefaultSelectDbBootstrap / bootstrap_local.sh | 基建配置（凭据 AES-GCM 密文） |
| SelectDB `ad_mining_poc` / Milvus `ad_mining_poc` | POC 脚本 | 512 维 mock 验证数据（非生产） |

## 4. 灌库管线（函数级）

### 4.1 契约 SSOT：`S/mining_pipeline.py`

原先散在 4 个脚本的契约收口一处（文件头注释）：
- **常量**：BUCKET/CAMERA_DIR/CAMERA_VIEW=front_wide、INTERVAL_NS=2s、DIM=1024、EMBEDDING_VER=qwen3-vl-emb-8b-1024d、FRAME_TABLE/CLIP_TABLE、NLB_BASE（MINING_MODEL_NLB 可覆盖）、三句 instruction（IMAGE_EMBED_INSTRUCTION / FRAME_TEXT_INSTRUCTION / CLIP_TEXT_INSTRUCTION，与后端注册值逐字一致）。
- **进程互斥锁** `acquire_write_lock`(L155)：fcntl.flock LOCK_EX|LOCK_NB 于 /tmp/knn_mining_write.lock，写入 pid+时间；并发双写直接 RuntimeError（DUPLICATE KEY 表无唯一约束，防重复帧）。
- **clip 解析** `parse_clip`(L184)：60/66 字符编号 → (vehicle, start, end) 东八区。
- **BOS 全内存读取**：`index_map`(L236) 读 index.parquet（frame_id→offset/length，线程锁缓存）；`read_jpeg`(L263) Range GET + JPEG 魔数校验；不落本地临时文件。
- **SelectDB 连接**：`connect`(L279) pymysql autocommit 重试 5 次指数退避；`run_sql`(L313) 断连自动重连 4 次；`sql_quote`(L327) 完整转义反斜杠+单引号。
- **VLM 结构化输出**：`call_vlm_structured`(L721) json_schema strict + 解析失败重试（parse_attempts≥3 放弃）；`parse_caption_payload`(L548) 统一解析入口——严格 JSON（load_json_strict 检重复键）→ salvage_caption 兜底（并列字符串/乱序 tags/尾部截断判失败）→ salvage_scene 逐键抢救 → drop_negative_clauses 否定分句清洗（SAFE_WU_TERMS 白名单免杀「无人机/无保护左转/无云」等）→ clean_tags（去引号去重≤12/14 个）→ `validate_caption_output`(L537) 落库门禁（空 caption/残留 JSON 字符/clip 空 scene 拒写）。
- **统一编码**：`embed_image_one`(L634)/`embed_text_one`(L676) **batch=1** + BoundedSemaphore（EMBED_INFLIGHT 默认 16，对应 8 副本×2 在途；CAPTION_INFLIGHT 默认 8）；`_validate_vector` 长度=1024 ∧ 模长∈(0.95,1.05)；`embed_ready`/`wait_until_embed_ready`(L608/619) /health 探活（model_loaded ∧ ¬draining ∧ ¬loading）。

### 4.2 帧灌库：`S/ingest_front_wide_day.py`

```mermaid
graph LR
    A[main --date] --> L[acquire_write_lock]
    L --> B[existing_clips 查已入库]
    B --> C[list_prefixes 遍历 clips/l4/date/车号/clip]
    C --> D[process_clip]
    D --> D1[parse_clip 编号→车/起止]
    D --> D2[resolve_camera 最新标准化批次]
    D --> D3[index.parquet parse_ok 行 → pick_every_two_seconds 2s 抽帧]
    D --> D4[ThreadPool 8 Range GET 帧 JPEG]
    D --> D5[embed_images 图向量]
    D --> D6[describe_images 帧描述+tags]
    D --> D7[embed_texts caption→text_vec]
    D --> D8[insert_clip 逐帧 INSERT]
    D8 -- 异常 --> DEL[DELETE 该 clip 全部帧再抛]
```

- `process_clip`(L174)：缺 parsed 目录 → "missing"；parse_ok 空 → "empty"；`insert_clip`(L135) 拼 22 列 INSERT（frame_uri=`bos://…/data.tar#data/<frame_id>.jpg`，offset_ms=帧 ns−clip 起 ns，ego_speed=0.00/has_takeover=false/labeled=false 占位，scene='{}'）。
- 幂等：已入库 clip 跳过（existing_clips L69 SELECT DISTINCT clip_id）；失败回滚删整 clip 帧。
- `ingest_clip_csv.py`：CSV 每段先帧灌库（复用 process_clip）再立刻 `ingest_clip_behavior.process_clip` 生成 Clip 行为；两表各自跳过已存在。
- `ingest_annotation_items.py`：items.parquet → clip 前缀清单，workers=8 并发 process_clip；embed 服务宕机 wait_until_embed_ready(1h) 重试 4 趟。

### 4.3 帧描述补写：`S/caption_front_wide.py`

- 目标行：caption_zh='' 或命中 `BAD_FRAME_CAPTION_SQL`（mining_pipeline L139：空/「无施工/无异常/无行人/未发现」/JSON 残留字符）。
- `describe_one`(L88) 单帧 VLM（PROMPT 五句结构：天气光照/道路结构/信号标志/参与者/风险）→ `embed_text_one`(新 caption, FRAME_TEXT_INSTRUCTION)。
- **`rewrite_row`(L182)：DUPLICATE KEY 不能 UPDATE → 按四列主键 DELETE 再 INSERT**，image_vec 原样透传、text_vec 用新 caption 重算（描述与词向量永不脱节）；INSERT 失败回写空描述原行兜底。
- --keys TSV 清单模式（失败重试≤3 次）；--bad-only 刷完坏行退出；无新行时检查 /tmp/knn_ingest_parsed.pid 灌库进程是否还在跑（在跑则等待续刷）。

### 4.4 Clip 行为灌库：`S/ingest_clip_behavior.py`

1. `list_candidate_clips`(L189)：帧表 GROUP BY clip_id 按起始时间倒序；--only-empty-scene 走 `EMPTY_CLIP_SCENE_SQL`（CAST(scene AS STRING) IN ('{}','')）。
2. `process_clip`(L274)：`fetch_clip_frames`(L220) 按 frame_ts/frame_offset_ms 升序取全部帧 → `read_jpeg` 逐帧取图 → `describe_clip`(L129)：resize_jpeg(960px，ffmpeg 优先 sips 兜底) → 多图单请求（每帧前标 `t=X.Xs:`）+ CLIP_PROMPT（五到六句时序行为描述 + 8~14 tags + scene 四键必填）→ call_vlm_structured(CLIP_RESPONSE_FORMAT, max_tokens=1100, timeout=300)。
3. `embed_text`(caption, CLIP_TEXT_INSTRUCTION="Represent this driving clip behavior description for retrieval.")。
4. `write_clip_row`(L236)：封面=中间帧；duration_ms=clip 起止差（0 则用帧偏移差）；ego_speed=帧均速；has_takeover/labeled=帧 ANY；caption_model=Qwen4-35B-A3B；--rewrite 先 DELETE 再 INSERT。

### 4.5 占位向量回填：`S/backfill_text_vec.py`

- 默认筛行：caption_zh≠'' ∧ `CAST(text_vec AS STRING) LIKE '[1, 0, 0, 0, 0, 0%'`（占位前缀，刷完不再匹配 → 天然幂等）；--keys TSV 按四列主键逐行捐行绕过筛子。
- **默认 dry-run**：算向量 → 校验（不同描述数=不同向量数、模长∈(0.95,1.05)）→ 产出 `scripts/outputs/text_vec_backfill/backfill_<stamp>.sql`（DELETE+INSERT 成对）+ `备份原行_<stamp>.json`；--apply 才写库（10 秒可中止，写前/写后复核全表行数与去重数）。
- **batch=1 铁律**（L135-142 注释）：同一句话单条调用逐位可复现，批量结果会变（最大差 0.0024）；后端查询侧永远 batch=1，灌库必须同口径否则库内向量与查询向量不同空间。

## 5. Embedding 口径契约（两侧对称，改动会毁掉检索一致性）

| 维度 | 灌库侧（S/mining_pipeline.py） | 查询侧（后端） |
|---|---|---|
| 模型/维度 | Qwen3-VL-Embedding-8B，dimension=1024，normalize=true | 索引绑定模型 qwen3-vl-emb-8b-1024d（DefaultSelectDbBootstrap 注册 1024/true） |
| batch | 严格 1（embed_*_one） | Qwen3VlEmbeddingClient `List.of(item)` 单条 |
| 帧图 instruction | "Represent this front wide camera frame for retrieval." | 模型 defaultImageInstruction（注册同句） |
| 帧文 instruction | "Retrieve front wide driving camera frames matching this scene description." | 模型 defaultTextInstruction（注册同句；backfill_text_vec.TEXT_INSTR 同句） |
| Clip 文 instruction | "Represent this driving clip behavior description for retrieval." | searchClips 缺省 "Retrieve driving clips matching this behavior and scene description."（查询/入库成对） |
| 版本锚 | embedding_ver=qwen3-vl-emb-8b-1024d 写入每行 | 索引 embeddingVerFilter 同值，ScalarFilter.withEmbeddingVerIfBlank 自动过滤 |
| 归一化 | 写入前 L2（_validate_vector 模长校验） | inner_product ≡ cosine（ANN metric_type=inner_product） |

## 6. 与 adc-data-mining / 数仓的关系（可证部分）

1. **对内召回契约**：`REST/InternalSemanticController` 类注释「面向数据闭环门户（数据挖掘后端内网调用）」；固定索引、clip 维度出参、X-Mining-User-Id 隔离历史。adc-data-mining 当前快照中**未见直接调用代码**（grep 无 internal/semantic/knn-search 引用），契约以本仓控制器为准；全局图谱 `../CROSS-PROJECT-MAP.md` 将 MINING→KNN 标为待确证虚线。
2. **时间口径对齐**：`REST/ClipTimeWindow` 注释明确「与数据挖掘后端 DtRangeResolver（取 ISO 串日期部分）保持一致」——东八区日历日、不做时区换算；DtRangeResolver 存在于 adc-data-mining（其测试多处引用）。
3. **同库不同表**：本仓 SelectDB 表 dwd_mining_clip_frame_di / dwd_mining_clip_di 由本仓脚本灌库；adc-data-mining 读的是数仓视图（v_dwd_clip_tag_date / ads_dm_clip_artifact 等，外部 ETL 产出）。两者共享 SelectDB 实例（连接键 SELECTDB_* 同名约定），但数据面互不写入。
4. **clip 业务键同值**：clip_id 即采集链路 clip 编号（clip_<车号>_<日期>_<起>_<止>[_label]），与 adc-data-mining 的 clip_no 同源（编号解析规则见 mining_pipeline.CLIP_NAME）。
5. **门户鉴权同源**：token 核验走 adc-portal `/rpc-api/system/oauth2/token/check`，与公司 adc-spring-boot-starter-security 同口径但不引该 starter（HttpPortalTokenVerifier 注释：避免 Feign/web/tenant 依赖与本仓 ApiResponse 契约冲突）。
6. **配置中心同 MSE 实例**：profile 引导文件注释明确 namespace 沿用/参照 adc-data-mining（test 同命名空间、online 取自其 application-ali-adc-online.yaml）；但 AK/SK 只从环境变量注入，不抄其明文默认值做法。