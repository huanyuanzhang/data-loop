package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagGapDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerFailedGapRowDO;
import com.deepway.adc.datamini.service.dto.tagger.TaggerFailedGapGroupBO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 缺口明细 Mapper（PostgreSQL clip_tag_gap，设计文档 §4.4，派生索引）
 * <p>
 * 核心约束：UK(clip_no, tagger_id, target_version) 事件幂等（需求单位含目标版本，D-06/§5.4，
 * 同 (clip, tagger) 可有多个版本行）；task_id CAS 认领防并发重复发起；
 * 闭环删行与账本入账同事务（§5.3）。闭环 / 失败标记一律按 gap 主键精确到版本行，
 * 不得按 (clip, tagger) 粗粒度删改（否则误伤其他版本需求行）。
 */
@Mapper
public interface TaggerClipTagGapMapper {

    /**
     * 事件驱动写入 MISSING 缺口：ON CONFLICT (clip_no, tagger_id, target_version) DO NOTHING
     * （重复事件幂等，task_id 初始 NULL；ACTIVE 变化则新增版本行）
     */
    int insertIgnore(TaggerClipTagGapDO gap);

    /**
     * 页级批量幂等写入（ON CONFLICT DO NOTHING RETURNING）：只返回真正插入的行（含 id），UK 冲突行不返回；
     * 调用方须先按 UK 去重。
     */
    List<TaggerClipTagGapDO> insertIgnoreReturning(@Param("gaps") List<TaggerClipTagGapDO> gaps);

    /**
     * CAS 原子认领（§4.4）：task_id IS NULL → 置为实例 id；
     * 仅当实例仍处于 READY（攒批中）才允许标记归入（§5.3 并发防护）。
     * 影响行数 0 = 已被认领或实例已关窗。
     */
    int claim(@Param("clipNo") String clipNo,
              @Param("taggerId") Long taggerId,
              @Param("taskId") Long taskId);

    /**
     * 释放认领（发起前配置校验不通过：缺口不被消费，置回 NULL 由下一实例 / 兜底捡起）
     */
    int release(@Param("clipNo") String clipNo,
                @Param("taggerId") Long taggerId,
                @Param("taskId") Long taskId);

    /**
     * 实例名下全部缺口（触发发起时取批）
     */
    List<TaggerClipTagGapDO> selectByTaskId(@Param("taskId") Long taskId);

    /**
     * 已归入 clip 数（按 clip_no 去重，攒满 N 判定，§4.5）
     */
    long countByTaskId(@Param("taskId") Long taskId);

    /**
     * 最早一条归入时间（超时 T 判定）
     */
    LocalDateTime selectEarliestClaimedAt(@Param("taskId") Long taskId);

    /**
     * 扫描已超时（最早归入超过 T 秒）的 READY 实例（攒批兜底触发）
     */
    List<Long> selectTimeoutReadyTaskIds(@Param("windowSec") int windowSec,
                                         @Param("limit") int limit);

    /**
     * 某 (clip, tagger) 的全部缺口行（含各 target_version，按版本升序）。
     * UK 含 target_version 后同 (clip, tagger) 可有多行，回调消解须逐行按版本判定（D-06/§5.4）。
     */
    List<TaggerClipTagGapDO> selectByClipNoAndTaggerId(@Param("clipNo") String clipNo,
                                                       @Param("taggerId") Long taggerId);

    /**
     * 闭环删行（按主键精确到版本行）：达成态已覆盖该行 target_version 才删；与账本入账同事务（§4.4 / §5.3）
     */
    int deleteById(@Param("id") Long id);

    /**
     * 失败保留（按主键精确到版本行）：gap_type 置 FAILED（task_id 归集不变，§4.4 生命周期）
     */
    int markFailedById(@Param("id") Long id);

    // ============ 补扫作业（BACKFILL/RETAG/RETRY 作业行）D-04/D-05/D-06 ============

    /**
     * 冻结分母上界（D-04）：任务创建时点某 (tagger, target_version) 无主缺口的最大 gap id。
     * 无可认领缺口返回 null。运行期只扫 id ≤ 该上界的行，新数据（更大 id）进下一代任务。
     */
    Long selectMaxClaimableId(@Param("taggerId") Long taggerId,
                             @Param("targetVersion") String targetVersion);

    /**
     * 冻结分母下界（D-04）：任务创建时点某 (tagger, target_version) 无主缺口的最小 gap id，
     * 作为分段 seq_from（区间起点，含）。与 {@link #selectMaxClaimableId} 同谓词对称，
     * 须在同一创建事务内成对调用；无行返回 null。
     */
    Long selectMinClaimableId(@Param("taggerId") Long taggerId,
                              @Param("targetVersion") String targetVersion);

    /**
     * 游标扫描取批（D-04）：某 (tagger, target_version) 无主（task_id IS NULL）非 FAILED 缺口，
     * id ∈ (cursor, seqTo]，按 id 升序取 limit 条（单次发起前的候选，取后逐项复核）。
     * 排除 FAILED 行：失败域由统一失败重跑（RETRY 调度轮）承接，BACKFILL/RETAG 不再消费失败行。
     */
    List<TaggerClipTagGapDO> scanClaimableForJob(@Param("taggerId") Long taggerId,
                                                 @Param("targetVersion") String targetVersion,
                                                 @Param("cursor") Long cursor,
                                                 @Param("seqTo") Long seqTo,
                                                 @Param("limit") int limit);

    /**
     * 作业行 CAS 认领（D-04）：task_id IS NULL → 置为作业行 id（按 gap 主键认领，不依赖 READY 实例）。
     * 影响行数 0 = 已被并发认领 / 已消解。
     */
    int claimById(@Param("id") Long id, @Param("taskId") Long taskId);

    /**
     * 结束/终态收尾释放执行权（D-05 / §11.1）：释放本任务名下「非在途」未达成缺口——
     * task_id → NULL、保留 last_task_id 追溯；仅释放无 DISPATCHED 在途尝试态的行（在途项不移交）。
     */
    int releaseNonInflightByTask(@Param("taskId") Long taskId);

    /**
     * 版本落后批量终结（D-06 规则 4）：本任务名下「非在途」未发起项一次性置 FAILED、
     * 打执行权释放标记（保留 last_task_id）；版本变更失败不进重试路径
     * （落后行由统一失败重跑调度轮按版本不符批删承接）。
     */
    int batchMarkFailedNonInflightByTask(@Param("taskId") Long taskId);

    /**
     * 超时结算统一失败落域（D-04 / §8.4）：超时只是一类失败原因——按 (clip, tagger) 释放在途已发起项
     * （task_id → NULL、保留 last_task_id 追溯）并直接置 FAILED，交由统一失败重跑（RETRY 调度轮）承接。
     * 仅命中该 (clip, tagger) 当前有主（task_id 非空）的那一行。
     */
    int markFailedByEntity(@Param("clipNo") String clipNo,
                           @Param("taggerId") Long taggerId);

    /**
     * 定向移交原子认领（D-05 定向原子协议）：将刚释放的行（task_id IS NULL 且 last_task_id = fromTaskId）
     * CAS 认领到接收方任务，保留 last_task_id 追溯。与 {@link #releaseNonInflightByTask} 在同一事务内调用，
     * 保证「释放 + 定向认领 + CLOSED」原子。
     *
     * @param fromTaskId    源任务（刚释放的那个）
     * @param receiveTaskId 接收方任务（须处于 RUNNING/PAUSED）
     * @return 认领成功行数
     */
    int claimReleasedByLastTask(@Param("fromTaskId") Long fromTaskId,
                                @Param("receiveTaskId") Long receiveTaskId);

    // ============ 增量对账导入 D-02 / D-03 ============

    /**
     * 某 clip 的全部缺口行（含各 target_version）：供对账复核判定「新增新版本行」与「无主多余行」清理
     * （UK 含 target_version 后同 (clip, tagger) 可有多行，故按 clip 取全量，D-02 规则 2 / D-03）。
     */
    List<TaggerClipTagGapDO> selectByClipNo(@Param("clipNo") String clipNo);

    /**
     * 多 clip 批量取全部缺口行（含各 target_version）：页级复核用，调用方按 clip_no 分组，
     * 替代循环内逐 clip {@link #selectByClipNo} 的 N+1。
     */
    List<TaggerClipTagGapDO> selectByClipNos(@Param("clipNos") List<String> clipNos);

    /**
     * 对账清理无主多余行（D-02 规则 5 / D-03）：仅删除无主（task_id IS NULL）的行——
     * 归属与在途保护由 SQL 层 task_id IS NULL 兜底，已认领项执行权只由任务闭环释放，对账不得直接改写。
     * 调用方须先经本地复核确认该行确已不再适用（不在当前 Requirement 需求集内）。
     *
     * @return 影响行数（0 表示该行已被认领 / 已消解，未删除）
     */
    int deleteOwnerlessById(@Param("id") Long id);

    // ============ 统一失败重跑（RETRY 调度轮：版本不符删行 / 滞留释放 / FAILED 认领发起 + 人工处理） ============
    // 滞留 FAILED = gap_type='FAILED' 且（无主 或 归属任务已终态）且同 (clip, tagger) 无 DISPATCHED 在途。
    // REALTIME 实例收尾只置终态、不释放 gap 归属，故须把"挂在终态任务上"的行纳入。

    /**
     * 统一失败重跑扫描取批（每 tagger 每轮一页）：gap_type='FAILED' 且无主、版本=当前 ACTIVE、
     * 非 DISPATCHED 在途、fail_count 未达上限（status 行缺失视为可重派），按 id 升序。
     */
    List<TaggerClipTagGapDO> scanFailedForRetry(@Param("taggerId") Long taggerId,
                                                @Param("targetVersion") String targetVersion,
                                                @Param("maxFailCount") int maxFailCount,
                                                @Param("limit") int limit);

    /**
     * 人工分页：FAILED 行 join 最新态（fail_count/attempt_status/attempt_error_code）与归属任务态，id 倒序。
     * 动态条件：taggerId / clipNo / targetVersion / attemptStatus / errorCode（均可空不过滤）。
     */
    List<TaggerFailedGapRowDO> pageFailedGaps(@Param("taggerId") Long taggerId,
                                              @Param("clipNo") String clipNo,
                                              @Param("targetVersion") String targetVersion,
                                              @Param("attemptStatus") String attemptStatus,
                                              @Param("errorCode") String errorCode,
                                              @Param("limit") int limit,
                                              @Param("offset") int offset);

    /**
     * 人工分页总数（与 {@link #pageFailedGaps} 同条件，不带分页）
     */
    long countFailedGaps(@Param("taggerId") Long taggerId,
                         @Param("clipNo") String clipNo,
                         @Param("targetVersion") String targetVersion,
                         @Param("attemptStatus") String attemptStatus,
                         @Param("errorCode") String errorCode);

    /**
     * 人工操作守卫复核（批量，替代逐 id 单查）：ids join 最新态与归属任务态（非 FAILED 行不返回）
     */
    List<TaggerFailedGapRowDO> selectFailedGapDetails(@Param("ids") List<Long> ids);

    /**
     * 滞留 FAILED 按主键原子认领（人工重试 / 调度轮共用）：滞留谓词 CAS——无主或挂终态任务均可认领，
     * 在途项拒认领；原归属保留 last_task_id 追溯。
     *
     * @return 影响行数（0 = 非滞留 / 已被并发认领 / 已消解）
     */
    int claimStrandedById(@Param("id") Long id, @Param("taskId") Long taskId);

    /**
     * 滞留 FAILED 按主键删除（人工删除守卫）：滞留谓词 CAS——在途 / 被活跃任务认领拒删。
     *
     * @return 影响行数（0 = 非滞留，拒绝删除）
     */
    int deleteStrandedById(@Param("id") Long id);

    /**
     * 滞留 FAILED 分组扫描：按 (tagger, target_version) 聚合，统计挂在终态任务上的待释放行数 heldCount
     * 与 fail_count 未达上限的可重派行数 eligibleCount（调度轮版本判定前置读取）。
     * 分组基数 = tagger 数 × 版本数天然有界，limit 截断 + 排序保证多轮确定性推进。
     */
    List<TaggerFailedGapGroupBO> scanFailedGroups(@Param("maxFailCount") int maxFailCount,
                                                  @Param("taggerIds") List<Long> taggerIds,
                                                  @Param("limit") int limit);

    /**
     * 删除某 (tagger, target_version) 分组的滞留 FAILED 行（单批限量，循环调用到清空）。
     * 版本不符的行永不被作业认领（认领谓词要求 target_version 精确相等），
     * 删除后由数仓每日全量重刷按当前 ACTIVE 重新生成缺口承接。
     *
     * @return 本批删除行数（< limit 表示本分组已清空）
     */
    int batchDeleteStrandedFailed(@Param("taggerId") Long taggerId,
                                  @Param("targetVersion") String targetVersion,
                                  @Param("limit") int limit);

    /**
     * 释放某 (tagger, target_version) 分组挂在终态任务上的滞留 FAILED 行（单批限量，循环调用到清空）：
     * task_id → NULL、原归属写入 last_task_id 追溯，转为无主后由统一失败重跑扫描认领发起。
     *
     * @return 本批释放行数（< limit 表示本分组已释放完）
     */
    int batchReleaseStrandedFailed(@Param("taggerId") Long taggerId,
                                   @Param("targetVersion") String targetVersion,
                                   @Param("limit") int limit);
}
