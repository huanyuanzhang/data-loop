# 打标流程 · 会话交接状态快照

> **用途**：新建对话时先读本文，再读 [验证指南](./tag-flow-verification-guide.md)，即可无损接续，无需重新排查。
> **快照时间**：2026-11-23（Asia/Shanghai）
> **一句话状态**：同键多值反馈丢失修复已上线并验证；「保存草稿」500 故障已定位并修复（用户 UI 验证通过）；171 条测试用例指南已交付，**绝大部分用例尚未执行**；梳理中发现的 R1~R14 风险**均未修复，等用户决策**。

---

## 1. 已完成事项（勿重做）

| # | 事项 | 产物 / 证据 |
|---|------|-------------|
| 1 | 同键多值反馈丢失修复（后端裁决 + 前端旧值传递 + DB V2 删表重建） | 设计文档 [tag-feedback-multivalue-fix-design.md](./tag-feedback-multivalue-fix-design.md)、DDL [tag_modify_record_v2.sql](./tag_modify_record_v2.sql)；后端 commit **`b93c853`**「增加已打标签的修改和删除操作！」 |
| 2 | 打标流程全景梳理 + 分场景预期结果测试矩阵（**171 条用例**，12 组 A~L） | [tag-flow-verification-guide.md](./tag-flow-verification-guide.md)；studio commit **`739f279`**「标签打标的设计文档」。**2026-11-23 追加更新（未提交）**：§7 新增 R15、§8.3 补记修复与冒烟结果 |
| 3 | 「保存草稿」返回 `{"code":500,"msg":"系统异常"}` 根因定位 + 修复 | 后端 commit **`011ff05`**「标签修改-保存接口报错，bugfix」；详见本文 §2 |
| 4 | 修复后重新打包 + 重启 + 真实 Mapper 调用验证 + **用户 UI 验证通过** | 用户原话：「我验证过了，刚才的问题已经解决了」 |

**git 状态**：后端仓干净（HEAD `011ff05`）；前端/文档仓有**未提交的文档改动**（本快照新增 + 指南 §7/§8.3 更新），代码无改动。

- 前端 / 文档仓：`/Users/deepway/workshop/gitcode/cloud_viewer_item/clip-viewer`，HEAD `739f279`
- 后端仓：`/Users/deepway/workshop/gitcode/adc-data-mining`，HEAD `011ff05`，分支 `zhy/clipstudio_main`

---

## 2. 本次修复：submit 500 的根因（重要教训，勿再踩）

**现象**：`POST /admin-api/mining/tag-modify/submit` 返回 `{"code":500,"msg":"系统异常"}`，记录表 **0 行**（说明失败发生在 insert 之前）。

**根因**：[TagModifyRecordMapper.java](file:///Users/deepway/workshop/gitcode/adc-data-mining/adc-data-mining-server/src/main/java/com/deepway/adc/datamini/dal/mapper/tag/TagModifyRecordMapper.java) 的咨询锁方法用 `void` 接收 `@Select` 结果：

```java
@Select("SELECT pg_advisory_xact_lock(hashtextextended(#{key}, 0))")
void lockTargetKey(@Param("key") String key);   // ❌ 旧写法
```

- PG 的 `pg_advisory_xact_lock` 返回 **void 类型**，pgjdbc 读出来是**空串 String**（不报错）。
- MyBatis 把 `void` 当 resultType 去实例化 → `ExecutorException: No constructor found in void matching [java.lang.String]`。
- 该异常**不是 ServiceException** → 走全局兜底 → 500「系统异常」。
- 触发点是六步裁决的**第 4 步「目标键升序加咨询锁」**，在 insert 之前，故整批回滚且无落库。

**修复**：`void` → `String`（返回值无业务含义，调用方忽略）。

```java
@Select("SELECT pg_advisory_xact_lock(hashtextextended(#{key}, 0))")
String lockTargetKey(@Param("key") String key);  // ✅ 现写法
```

- [TagModifyRecordRepository.java#L126-L128](file:///Users/deepway/workshop/gitcode/adc-data-mining/adc-data-mining-server/src/main/java/com/deepway/adc/datamini/repository/tag/TagModifyRecordRepository.java#L126-L128) 是 `void` 包装、忽略返回值，**无需改动**，编译不受影响。
- 备选可行写法：`Integer` + `SELECT 1 FROM (SELECT pg_advisory_xact_lock(...)) s`。
- **`Long` 不可行**：实测 `PSQLException: 不良的类型值 long`。
- 引入提交是 **`88e2e8b`「增加打标的功能」**，**不是**本次多值修复（`b93c853`）造成的回归。
- 已用 MyBatis 3.5.19 与 MyBatis-Plus 3.5.16 **双重实证复现**，修复后真实 Mapper 调用成功。

**通用规则**：MyBatis `@Select` 方法**永远不要声明 `void`**，即使调用方不关心返回值；PG 返回 void 的函数一律用 `String` 接。

---

## 3. 运行环境（新对话必读，避免重复摸索）

### 3.1 进程与端口

| 服务 | PID | 端口 | 日志 |
|------|-----|------|------|
| 后端 adc-data-mining（dev profile） | **36778** | **8080** | `/tmp/adc_run.log` |
| 前端 cloud_viewer（vite dev） | 29952 | **5182** | 用户终端 |
| 门户 adc-portal-admin（vite dev） | 17899 | 5173 | 用户终端 |

> 后端由助手后台拉起，**不再挂在用户终端**；用户自己在终端重启时命令见下（不需要 `-D` 参数）。

### 3.2 后端构建与启动（含沙箱绕行，已验证可用）

```bash
# 构建：只构建 server 模块，不要带 -am
#（带 -am 会因 adc-data-mining-api/target/maven-archiver/pom.properties
#  Operation not permitted 失败，解除沙箱仍被 TRAE Sandbox 拦）
mvn -pl adc-data-mining-server package -DskipTests

# 启动（cwd = /Users/deepway/workshop/gitcode/adc-data-mining）
java -Dnacos.logging.path=/tmp/adclogs/nacos -DJM.LOG.PATH=/tmp/adclogs \
     -jar adc-data-mining-server/target/adc-data-mining-server.jar \
     --spring.profiles.active=dev
```

- **两个 `-D` 参数是助手沙箱专用绕行**：默认 logback 写 `/Users/deepway/logs/nacos/*.log` 会 `Operation not permitted` 导致进程启动即退出；重定向到 `/tmp/adclogs` 后正常。**用户自己在终端启动不需要这两个参数。**
- 构建日志历史：`/tmp/adc_build.log`、`/tmp/adc_build2.log`。

### 3.3 配置与数据库

- dev profile → Nacos（阿里云 MSE）拉 `adc-data-mining-dev.yaml` → 连 **`adc_test`** 库。
- Nacos 本地快照（含 DB 凭据，占位符 `${DB_USERNAME:adc_test}` 需取默认值）：
  `/Users/deepway/nacos/config/Config-fixed-cd8d3aee-f0b1-4017-b854-8787a7a5ef98-2bb6d2dfaeb16b6ecef6561b007d97ec_nacos/snapshot-tenant/cd8d3aee-f0b1-4017-b854-8787a7a5ef98/DEFAULT_GROUP/adc-data-mining-dev.yaml`
- DB：`pgm-bp1763qy26k5l3j5.pg.rds.aliyuncs.com:5432` / `adc_test` / PostgreSQL **18.3**（阿里云 RDS）。
- 本机 **psql 未安装**，**psycopg2 可用** → 只读核对一律走 Python + psycopg2。
- 🚫 **测试库只读红线：用户严令禁止任何写操作**（DDL 变更须用户手工执行）。

### 3.4 前端接口开关

- [tagModifyApi.ts#L20](file:///Users/deepway/workshop/gitcode/cloud_viewer_item/clip-viewer/studio/cloud_viewer/src/services/tagModifyApi.ts#L20) `const MOCK = false` —— **已切真实接口**，勿再改回。

---

## 4. 待办与决策点（新对话的候选任务）

### 4.1 等用户决策的风险（指南 §7 R1~R14，均未修复；**R15 已修复**见 §2）

| 编号 | 级别 | 一句话 |
|------|------|--------|
| **R1** | **P0 待确认** | 前端请求 `tagSummary/byFullGroupKey`，后端只有 `byNo`/`frames`，vite 无 rewrite → 若网关部署同分支则「已打标签」链路全断（B/K 组用例阻断）。**先确认网关实际部署版本** |
| **R2** | **P0** | 摘要 `TagGroupVO` 无 `targetId` → 帧级目标标签反馈丢 targetId → 后端 30141 拒绝 |
| R3 | P1 | 摘要 `level` 可为 null，前端 `level.toLowerCase()` 可能 TypeError |
| R4 | P1 | `TagModifyRecordController` 无 `@PreAuthorize`（用户 2026-11-13 拍板本期先不加） |
| R5 | P1 | 已保存列表固定第 1 页 20 条无翻页；在途固定前 100 条 |
| **R14** | P1 | remark 前端 `maxLength=1000` / DB `VARCHAR(512)` / 后端无校验 → 513~1000 字整批回滚报「系统异常」 |
| R6~R13 | P2 为主 | 保存中切 clip、confirm/cancel 未实现、valueless 折叠、数仓视图延迟、反馈默认即删除、`cancelTask` 无 UI 入口、CREATE 异值覆盖无审计、死代码 |

### 4.2 测试执行进度

- ✅ 已完成：后端 `mvn compile`、前端 `tsc` + `vite build`、V2 结构核对、DB 索引与 CHECK 语义直测 **6/6 PASS**、**submit 冒烟（用户 UI 验证通过，等价 D01）**。
- ⏳ **未执行**：指南 §4 的 171 条用例绝大部分。建议按 §8.1 三轮推进：
  - 第 0 轮通路冒烟：**R1 确认** → B01/B02 → A02 → D01 → J04
  - 第 1 轮核心语义（P0）：**H 组多值并存专项**（本次修复的回归重点）、E/F/G 组关键项
  - 第 2 轮分支边界（P1/P2）+ §6 全部只读 SQL 核对
- ✅ **R15 已补录进指南（2026-11-23）**：§7 新增 R15 行（P0 阻断·已修复，含根因/修复/备选写法/引入提交）、§7 导语标注修复状态、§8.3 补记「R15 修复 + submit 冒烟通过（等价 D01）+ D/E/F/H/I 组阻断解除 + B/K 组仍待 R1 确认」。
- ⏳ 助手曾提议、**用户尚未表态**：跑 H 组多值并存用例（DB 只读核对）。

### 4.3 下一阶段功能（未实现，勿误判为 bug）

- **confirm（确认写回结果表）**：无端点、无 Service 方法，`source_snapshot`/`confirm_time` 零写入。
- **cancel（撤销）**：状态 3 只有枚举与 DDL 定义，无产生路径。
- ⇒ 当前所有打标操作**都不改变 `infra_tag_result`**，只往 `infra_tag_modify_record` 追加/废弃。

---

## 5. 关键文件索引

### 前端（`studio/cloud_viewer/src/`）

| 文件 | 作用 / 关键点 |
|------|---------------|
| `hooks/useTagDrafts.ts` | 草稿池；`saveAll` 映射含 `tagValueOld: d.oldValue` |
| `hooks/useTaggingTasks.ts` | 面板任务状态机；`chipKey = tagCode::tagValue`；起>止自动交换；`cancelTask` 已实现但**全仓无 UI 调用方** |
| `services/tagModifyApi.ts` | submit/page；`MOCK = false` |
| `services/clipTagSummaryApi.ts` | **L93 请求 `tagSummary/byFullGroupKey`（R1）** |
| `services/tagPanelApi.ts` | `/collection/tagging/plan/page?planStatus=2`、`/detail/{id}` |
| `pages/ViewerPage/components/workbench/TagSummaryList.tsx` | 已打标签表格 + 反馈表单；L210-211 `level.toLowerCase()`（R3）；L572 `maxLength={1000}`（R14）；表单默认 `value=''` 即删除（R10） |
| `.../workbench/TagModifyList.tsx` | 打标记录（草稿 + 已保存混排，按 createTime 倒序） |
| `.../workbench/components/GroupCard.tsx` | chip 三态 title |
| `.../workbench/WorkbenchPanel.tsx`、`TagPanelContent.tsx` | 右栏「标签」Tab 与三子页签容器 |

### 后端（`adc-data-mining-server/src/main/java/com/deepway/adc/datamini/`）

| 文件 | 作用 / 关键点 |
|------|---------------|
| `service/impl/TagModifyRecordServiceImpl.java` | **六步裁决核心**。⚠️ 当前磁盘版本用 `parseTagValueConfig` / `tagValueConfig` 命名（早期会话曾读到 `parseValueConfigOptions`，**以磁盘为准**） |
| `dal/mapper/tag/TagModifyRecordMapper.java` | 咨询锁 `String lockTargetKey`（本次修复点） |
| `repository/tag/TagModifyRecordRepository.java` | L126-128 void 包装，忽略返回值 |
| `dal/dataobject/tag/TagModifyRecordDO.java` | `@TenantIgnore` + `@KeySequence("infra_tag_modify_record_seq")` |
| `dal/dataobject/tag/TagResultDO.java` | 字段与 DB 列完全一致（已核对） |
| `controller/admin/ClipDetailController.java` | **只有 `/tagSummary/byNo` 与 `/tagSummary/frames`，全仓无 byFullGroupKey（R1）** |
| `controller/vo/clip/ClipTagSummaryRespVO.java` | **TagGroupVO 无 targetId（R2）** |
| `enums/ErrorCodeConstants.java` | 30135~30141 |

### 文档（`studio/docs/`）

- [tag-flow-verification-guide.md](./tag-flow-verification-guide.md) —— **主执行清单**（171 用例 + 契约 + SQL + 风险）
- [tag-feedback-multivalue-fix-design.md](./tag-feedback-multivalue-fix-design.md) —— 多值修复设计（已实施）
- [tag_modify_record_v2.sql](./tag_modify_record_v2.sql) —— V2 DDL（已在测试库执行）
- [tag-modify-backend-design.md](./tag-modify-backend-design.md) —— 后端总体设计 v5.1
- [clipstudio打标工作台方案设计.md](./clipstudio打标工作台方案设计.md) —— 工作台方案
- [tag-feedback-draft-handoff.md](./tag-feedback-draft-handoff.md) —— 上一轮草稿交接

---

## 6. 核心语义速记（防遗忘，详见指南 §1/§3）

**两段式**：submit 落库（✅）→ confirm 写回 / cancel 撤销（❌ 均未实现）。

**五种身份键**

| 键 | 构成 | 用途 |
|----|------|------|
| 目标键 targetKey | clip + tag + target（**不含值**） | CREATE 分组/裁决、咨询锁键 |
| 废弃键 supersedeKey | 目标键 + **区间全等** + `tagValueOld` | UPDATE/DELETE 裁决 |
| 摘要组键 groupKey | `tagCode｜level｜targetId｜tagValue｜resultSource` | 前端整组覆盖/删除、行状态派生 |
| identity_hash | op + 键 + 旧值 + 新值 的 SHA-256 | 在途幂等唯一索引 |
| 在途 inflight | `record_status=1 AND deleted=0` | 所有裁决只看在途 |

**裁决铁律**

1. CREATE 按区间**重叠**判冲突（**异值也覆盖**）；UPDATE/DELETE 按区间**全等 + 旧值**。
2. **最新优先整条废弃**（status=4）+ 写 `updater/updaterName`，不是区间裁剪。
3. CREATE 与 op2/3 裁决**互不互通**。
4. 批内 CREATE：同值重叠→并集合并；异值重叠→后者覆盖（**无审计**）；op2/3 同废弃键**只留数组最后一条**。
5. **整批原子**：单事务，任一条失败整批回滚，**前端草稿全保留**。
6. 第 6 步**先废弃再插入**（顺序不可反，否则撞部分唯一索引）。

**值类型**：ENUM 按值拆组；NUMBER/BOOL/JSON 摘要值折叠（`tagValue=null`）、旧值归一 `''`；STRING/JSON 不支持人工打标（但 JSON 删除可落库）。

**错误码**：30135 超 500 条／30136 单条校验失败／30137 数据已存在／30139 未登录／30140 查询参数非法／**30141 原标签记录不存在或已变更**；**30138 永久退役**。

**V2 DDL 要点**：新增 `tag_value_old`/`tag_value_num_old`/`updater_name`；3 个部分唯一索引（`uk_modify_inflight_hash`/`_create`/`_modify`，谓词 `record_status=1 AND deleted=0`）；CHECK `ck_infra_tag_modify_record_old_value`；旧索引 `uk_modify_inflight_target` 已删。

**其他约定**：时间戳**纳秒字符串**传输（毫秒 <1e15 自动 ×10^6 归一）；帧号**双域**（播放器 0-based / 展示与标注 1-based）；`@TenantIgnore` 跳过租户拦截器。

---

## 7. 协作红线（务必遵守）

1. 🚫 **测试库 `adc_test` 只读**，用户严令禁止任何写操作。
2. 🚫 **用户明确批准前不得写代码**（曾未经批准提前创建 SQL 文件被严厉纠正）。分析类请求若带「禁止修改代码」，全程只读。
3. 🚫 **`cloud_viewer_backend` 是已废弃项目，永远不要做任何修改**；真实后端是 `adc-data-mining`。
4. 改文件前**必须以当前磁盘内容为准**重新 Read（曾因依据早期会话文本做 Edit 而失败）。
5. 帧号双域转换集中在 `useAnnotation.ts`，新代码勿自行 ±1。

---

## 8. 新对话开场话术（复制即用）

```text
接续打标流程验证任务。请先读这两份文档建立上下文：
1. studio/docs/tag-flow-status-handoff.md（状态快照：已完成/环境/待办/红线）
2. studio/docs/tag-flow-verification-guide.md（171 条用例的执行清单）
读完后用 5 行以内告诉我你理解的当前状态与下一步建议，等我确认后再动手。
注意：测试库只读；未经我批准不要改代码。
```
