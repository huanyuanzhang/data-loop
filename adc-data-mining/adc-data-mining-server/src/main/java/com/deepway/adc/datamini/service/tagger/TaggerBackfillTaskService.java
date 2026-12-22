package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.config.TaggerProperties;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerBackfillProgressRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerErrorCodes;
import com.deepway.adc.datamini.dal.dataobject.TaggerBackfillSegmentDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagGapDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDispatchBatchDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerTaggingTaskDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerVersionDO;
import com.deepway.adc.datamini.repository.TaggerBackfillSegmentRepository;
import com.deepway.adc.datamini.repository.TaggerRepository;
import com.deepway.adc.datamini.repository.TaggerVersionRepository;
import com.deepway.adc.datamini.enums.TaggerDispatchBatchStatusEnum;
import com.deepway.adc.datamini.enums.TaggerSegmentStatusEnum;
import com.deepway.adc.datamini.enums.TaggerStatusEnum;
import com.deepway.adc.datamini.enums.TaggerTaskEndReasonEnum;
import com.deepway.adc.datamini.enums.TaggerTaskStatusEnum;
import com.deepway.adc.datamini.enums.TaggerTriggerModeEnum;
import com.deepway.adc.datamini.enums.TaggerTriggerTypeEnum;
import com.deepway.adc.datamini.repository.TaggerClipTagGapRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagHistoryRepository;
import com.deepway.adc.datamini.repository.TaggerDispatchBatchRepository;
import com.deepway.adc.datamini.repository.TaggerPipelineRunRefRepository;
import com.deepway.adc.datamini.repository.TaggerTaggingTaskRepository;
import com.deepway.adc.datamini.service.dto.tagger.TaggerBackfillHistoryStatsBO;
import com.deepway.adc.datamini.service.dto.tagger.TaggerFailedGapGroupBO;
import com.deepway.adc.datamini.service.support.TaggerVersionCompare;
import com.deepway.adc.framework.common.exception.ServiceException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.IntSupplier;
import java.util.stream.Collectors;

/**
 * 补扫作业编排服务（BACKFILL / RETAG / RETRY 作业行，D-04 / D-05 / D-06）。
 * <p>
 * 职责：创建作业行时冻结分母（固定输入范围）、按稳定序游标扫描单次发起、发起前逐项版本校验、
 * 版本落后任务级批量终结、暂停/恢复/结束生命周期与自动终态判定；
 * 另承担统一失败重跑引擎——每轮每 tagger 扫一页 FAILED 行（含滞留行）直接认领发起，
 * 版本不符滞留行批删、挂终态任务行释放，fail_count 达上限行转人工处理。
 * <p>
 * 关键不变量：
 * <ul>
 *   <li>D-04 分母固定：创建时 {@code selectMinClaimableId} / {@code selectMaxClaimableId} 冻结区间
 *       [seq_from, seq_to]，初始游标 = seq_from − 1 配合扫描条件 id > cursor 开区间使首扫从 seq_from 起；
 *       运行期只扫区间内无主行，新数据（更大 id）进下一代任务；游标只表位置，进度取自 history/批次记录。</li>
 *   <li>D-04 游标推进前置：每项本任务最多发起一次；持久推进游标前工作项（gap 认领 + batch）必已可靠保存——
 *       claim 与 batch 各自提交后再推进游标，崩溃重放依赖 batch 幂等键去重，故分提交安全。</li>
 *   <li>D-06 发起前版本校验：target_version 落库不可改；落后于当前 ACTIVE 即任务级批量终结，不逐项空转。</li>
 *   <li>D-05 五态：RUNNING/PAUSED 可续跑，COMPLETED/COMPLETED_WITH_ERRORS/CLOSED 不可逆；
 *       终态释放名下非在途未达成项执行权（§11.1），在途项不移交。</li>
 * </ul>
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class TaggerBackfillTaskService {

    private static final Set<String> JOB_TASK_TYPES = Set.of(
            TaggerTriggerTypeEnum.BACKFILL.name(),
            TaggerTriggerTypeEnum.RETAG.name(),
            TaggerTriggerTypeEnum.RETRY.name());

    private final TaggerProperties taggerProperties;
    private final TaggerTaggingTaskRepository taggingTaskRepository;
    private final TaggerClipTagGapRepository clipTagGapRepository;
    private final TaggerClipTagHistoryRepository clipTagHistoryRepository;
    private final TaggerBackfillSegmentRepository backfillSegmentRepository;
    private final TaggerPipelineRunRefRepository pipelineRunRefRepository;
    private final TaggerDispatchBatchRepository dispatchBatchRepository;
    private final TaggerRepository taggerRepository;
    private final TaggerVersionRepository taggerVersionRepository;
    private final TaggerDispatchService dispatchService;
    private final TaggerJobLifecycleService jobLifecycleService;

    // ============ 创建（D-04 冻结分母 + 单分段） ============

    /**
     * 创建补扫作业行（D-04 / D-06）。target_version 一律取创建时点当前 ACTIVE，保证与 §6 发起防线一致；
     * 落库后不可修改。按 {@code selectMaxClaimableId} 冻结分母上界（无可认领缺口则任务立即完成）。
     *
     * @param taggerId          目标 tagger
     * @param taskType          BACKFILL / RETAG / RETRY
     * @param triggerMode       触发模式（MANUAL / SCHEDULED / EVENT）
     * @param batchSize         单页发起 clip 数（null 取默认）
     * @param rateLimit         分批节奏子预算（D-08，可空）
     * @param dispatchTimeoutSec 回调超时阈值（null 取默认）
     * @param createdBy         创建人留痕
     * @return 新建作业行 ID
     */
    @Transactional(rollbackFor = Exception.class)
    public Long createBackfillTask(Long taggerId, String taskType, String triggerMode, Integer batchSize,
                                   Integer rateLimit, Integer dispatchTimeoutSec, String createdBy) {
        if (taggerId == null || taskType == null || !JOB_TASK_TYPES.contains(taskType)) {
            throw new ServiceException(TaggerErrorCodes.PARAM_INVALID,
                    "补扫作业类型非法（须为 BACKFILL/RETAG/RETRY）: " + taskType);
        }
        TaggerDO tagger = validateTaggerForJob(taggerId);

        // D-04 冻结分母：创建时点该 (tagger, target_version) 无主缺口的最大 gap id 为上界 seq_to（含），
        // 最小 gap id 为下界 seq_from（含）；初始游标 = seq_from − 1，配合扫描条件 id > cursor 开区间使首扫从 seq_from 起
        Long seqTo = clipTagGapRepository.selectMaxClaimableId(taggerId, tagger.getVersionNo());
        Long seqFrom = null;
        if (seqTo != null) {
            Long minClaimableId = clipTagGapRepository.selectMinClaimableId(taggerId, tagger.getVersionNo());
            // 极端并发兜底：两次取数间无主缺口已全部消解时退回正整数域起点（gap id 为 bigserial 恒 ≥ 1，
            // 此时 seqFrom=1/cursor=0 等价旧哨兵语义，扫描自然为空、分段随页空路径收敛）
            seqFrom = minClaimableId != null ? minClaimableId : 1L;
        }
        return createJobTaskInternal(tagger, taskType, triggerMode, batchSize,
                rateLimit, dispatchTimeoutSec, createdBy, seqFrom, seqTo);
    }

    /**
     * 创建补扫作业行（条件导入扇出重载，D-04 冻结分母）：taskType 固定 BACKFILL，
     * 分母跨度由调用方传入——本批 insertIgnore 新插入缺口的 gap id 跨度 [seqFrom, seqTo]（含端点，
     * gap id 单调≈生成时间，即"本批缺口生成时间窗"的 id 区间表达），冻结为单分段。
     * target_version 仍取创建时点当前 ACTIVE（调用方须保证跨度内缺口版本与之相符，否则发起时由 D-06 兜底）。
     *
     * @param taggerId          目标 tagger
     * @param triggerMode       触发模式（MANUAL / SCHEDULED / EVENT）
     * @param batchSize         单页发起 clip 数（null 取默认）
     * @param rateLimit         分批节奏子预算（D-08，可空）
     * @param dispatchTimeoutSec 回调超时阈值（null 取默认）
     * @param createdBy         创建人留痕
     * @param seqFrom           分段下界（含，本批新插入缺口最小 gap id）
     * @param seqTo             分段上界（含，本批新插入缺口最大 gap id）
     * @return 新建作业行 ID
     */
    @Transactional(rollbackFor = Exception.class)
    public Long createBackfillTaskWithGapSpan(Long taggerId, String triggerMode, Integer batchSize,
                                              Integer rateLimit, Integer dispatchTimeoutSec, String createdBy,
                                              long seqFrom, long seqTo) {
        if (taggerId == null) {
            throw new ServiceException(TaggerErrorCodes.PARAM_INVALID, "taggerId 不能为空");
        }
        TaggerDO tagger = validateTaggerForJob(taggerId);
        return createJobTaskInternal(tagger, TaggerTriggerTypeEnum.BACKFILL.name(), triggerMode, batchSize,
                rateLimit, dispatchTimeoutSec, createdBy, seqFrom, seqTo);
    }

    /** 作业创建前置校验：tagger 存在 + ONLINE + 已绑 pipeline + 有 ACTIVE 版本（返回已加载 tagger） */
    private TaggerDO validateTaggerForJob(Long taggerId) {
        TaggerDO tagger = taggerRepository.selectById(taggerId);
        if (tagger == null) {
            throw new ServiceException(TaggerErrorCodes.TAGGER_NOT_FOUND, "tagger 不存在: " + taggerId);
        }
        if (!TaggerStatusEnum.ONLINE.name().equals(tagger.getStatus())) {
            throw new ServiceException(TaggerErrorCodes.TAGGER_STATE_INVALID, "tagger 未上线: " + tagger.getTaggerCode());
        }
        if (tagger.getPipelineId() == null) {
            throw new ServiceException(TaggerErrorCodes.ONLINE_CHECK_FAILED, "tagger 未绑定流水线: " + tagger.getTaggerCode());
        }
        if (tagger.getVersionNo() == null) {
            throw new ServiceException(TaggerErrorCodes.ONLINE_CHECK_FAILED, "tagger 无 ACTIVE 版本: " + tagger.getTaggerCode());
        }
        return tagger;
    }

    /**
     * 创建作业行公共内核（insertJobTask + 冻结分段，事务由公开入口开启）：
     * seqFrom/seqTo 均非空时建单分段（cursor = seq_from − 1）；任一为空表示无可认领缺口，
     * 无分段直接自然完成（COMPLETED）。
     */
    private Long createJobTaskInternal(TaggerDO tagger, String taskType, String triggerMode, Integer batchSize,
                                       Integer rateLimit, Integer dispatchTimeoutSec, String createdBy,
                                       Long seqFrom, Long seqTo) {
        TaggerTaggingTaskDO task = new TaggerTaggingTaskDO();
        task.setTaskType(taskType);
        task.setTriggerMode(triggerMode);
        task.setStatus(TaggerTaskStatusEnum.RUNNING.name());
        task.setBatchSize(batchSize != null ? batchSize : taggerProperties.getDefaultBatchSize());
        task.setDispatchTimeoutSec(dispatchTimeoutSec != null ? dispatchTimeoutSec : taggerProperties.getDispatchTimeoutSec());
        task.setTaggerId(tagger.getId());
        task.setTargetVersion(tagger.getVersionNo());
        task.setRateLimit(rateLimit);
        task.setCreatedBy(createdBy);
        taggingTaskRepository.insertJobTask(task);
        Long taskId = task.getId();

        if (seqFrom == null || seqTo == null) {
            // 无可认领缺口：无分段，任务直接自然完成（COMPLETED）
            taggingTaskRepository.finish(taskId, TaggerTaskStatusEnum.RUNNING.name(), TaggerTaskStatusEnum.COMPLETED.name());
            log.info("[TaggerBackfillTaskService] 创建作业行无可认领缺口，直接完成, taskId={}, taggerId={}, version={}",
                    taskId, tagger.getId(), tagger.getVersionNo());
            return taskId;
        }

        TaggerBackfillSegmentDO segment = new TaggerBackfillSegmentDO();
        segment.setTaskId(taskId);
        segment.setSegmentNo(1);
        segment.setSeqFrom(seqFrom);
        segment.setSeqTo(seqTo);
        segment.setCursor(seqFrom - 1);
        segment.setStatus(TaggerSegmentStatusEnum.PENDING.name());
        backfillSegmentRepository.insertIgnore(segment);
        log.info("[TaggerBackfillTaskService] 创建补扫作业行, taskId={}, taggerId={}, version={}, seqFrom={}, seqTo={}, batchSize={}",
                taskId, tagger.getId(), tagger.getVersionNo(), seqFrom, seqTo, task.getBatchSize());
        return taskId;
    }

    // ============ 游标扫描单次发起（D-04 / D-06） ============

    /**
     * 推进作业行一页（D-04 游标扫描单次发起）：取下一待跑分段 → 扫 (cursor, seqTo] 一批 → 逐项 CAS 认领 →
     * 单页发起 → 认领与批次持久后推进游标。发起前 dispatchJobPage 完成版本校验（D-06）与逐项复核。
     * 每次调用最多处理一页；由调度器循环驱动。仅处理 RUNNING 作业行（PAUSED/终态跳过）。
     *
     * @return true 表示本次处理了一页（消耗一份限速额度）；false 表示本轮无更多可处理（页空/完成/终结/非 RUNNING）
     */
    public boolean scanAndDispatchOnce(Long taskId) {
        TaggerTaggingTaskDO task = taggingTaskRepository.selectById(taskId);
        if (task == null || !TaggerTaskStatusEnum.RUNNING.name().equals(task.getStatus())) {
            return false;
        }
        TaggerBackfillSegmentDO segment = backfillSegmentRepository.selectNextRunnable(taskId);
        if (segment == null) {
            // 全部分段已 DONE（或无分段的 RETRY 任务），尝试终态判定
            jobLifecycleService.tryComplete(task);
            return false;
        }
        if (TaggerSegmentStatusEnum.PENDING.name().equals(segment.getStatus())) {
            backfillSegmentRepository.updateStatus(segment.getId(), TaggerSegmentStatusEnum.RUNNING.name());
        }
        long pageStartCursor = segment.getCursor() != null ? segment.getCursor() : 0L;
        long seqTo = segment.getSeqTo();

        List<TaggerClipTagGapDO> candidates = clipTagGapRepository.scanClaimableForJob(
                task.getTaggerId(), task.getTargetVersion(), pageStartCursor, seqTo, task.getBatchSize());
        if (candidates.isEmpty()) {
            // (cursor, seqTo] 内已无无主缺口：分段扫描到末尾
            advanceCursor(segment, seqTo, seqTo, task);
            return false;
        }
        long pageMaxId = candidates.stream().mapToLong(TaggerClipTagGapDO::getId).max().orElse(pageStartCursor);

        // 逐项 CAS 认领：并发下部分可能已被认领，仅收集认领成功项
        List<TaggerClipTagGapDO> claimed = new java.util.ArrayList<>(candidates.size());
        for (TaggerClipTagGapDO gap : candidates) {
            if (clipTagGapRepository.claimById(gap.getId(), taskId) == 1) {
                gap.setTaskId(taskId);
                claimed.add(gap);
            }
        }
        if (claimed.isEmpty()) {
            // 整页被并发认领：仅推进游标越过本页，避免重复扫描
            advanceCursor(segment, pageMaxId, seqTo, task);
            return true;
        }

        // 单页发起（batchSeq 取本页起始游标，同页重放得同幂等键，去重安全，D-04 游标推进前置）
        int batchSeq = (int) Math.min(pageStartCursor, Integer.MAX_VALUE);
        TaggerDispatchService.JobDispatchOutcome outcome = dispatchService.dispatchJobPage(task, claimed, batchSeq);
        if (outcome == TaggerDispatchService.JobDispatchOutcome.VERSION_SUPERSEDED) {
            jobLifecycleService.terminateVersionSuperseded(task);
            return false;
        }
        // DISPATCHED / NOTHING_DISPATCHABLE / CONFIG_REJECTED：本页项均已一次性处理，推进游标
        advanceCursor(segment, pageMaxId, seqTo, task);
        return true;
    }

    /** 推进分段游标；达到 seq_to 则标 DONE 并尝试终态判定 */
    private void advanceCursor(TaggerBackfillSegmentDO segment, long newCursor, long seqTo, TaggerTaggingTaskDO task) {
        backfillSegmentRepository.updateCursor(segment.getId(), newCursor);
        if (newCursor >= seqTo) {
            backfillSegmentRepository.updateStatus(segment.getId(), TaggerSegmentStatusEnum.DONE.name());
            jobLifecycleService.tryComplete(task);
        }
    }

    // ============ 终态判定与版本落后批量终结（D-04 / D-05 §11.1 / D-06） ============
    // 已抽出到 TaggerJobLifecycleService（独立事务 Bean），避免同类自调用绕过 Spring AOP 导致 @Transactional 失效。

    // ============ 生命周期：暂停 / 恢复 / 结束（D-05） ============

    /** 暂停（D-05）：RUNNING → PAUSED，记录操作人。非 RUNNING 抛状态非法。 */
    public void pause(Long taskId, String pausedBy) {
        if (taggingTaskRepository.pause(taskId, pausedBy) == 0) {
            throw new ServiceException(TaggerErrorCodes.TASK_STATE_INVALID, "任务非 RUNNING，无法暂停: " + taskId);
        }
    }

    /**
     * 恢复（D-05）：PAUSED → RUNNING，进度续算。若 target_version 已落后于当前 ACTIVE，
     * 恢复操作不进入 RUNNING，而是触发任务级批量终结（D-06 规则 4）。非 PAUSED 抛状态非法。
     */
    @Transactional(rollbackFor = Exception.class)
    public void resume(Long taskId) {
        TaggerTaggingTaskDO task = taggingTaskRepository.selectById(taskId);
        if (task == null) {
            throw new ServiceException(TaggerErrorCodes.TASK_STATE_INVALID, "任务不存在: " + taskId);
        }
        if (!TaggerTaskStatusEnum.PAUSED.name().equals(task.getStatus())) {
            throw new ServiceException(TaggerErrorCodes.TASK_STATE_INVALID, "任务非 PAUSED，无法恢复: " + taskId);
        }
        TaggerVersionDO active = taggerVersionRepository.selectActiveByTaggerId(task.getTaggerId());
        if (active != null && TaggerVersionCompare.compare(task.getTargetVersion(), active.getVersion()) < 0) {
            log.warn("[TaggerBackfillTaskService] 恢复时版本已落后，转批量终结, taskId={}, target={}, active={}",
                    taskId, task.getTargetVersion(), active.getVersion());
            jobLifecycleService.terminateVersionSuperseded(task);
            return;
        }
        if (taggingTaskRepository.resume(taskId) == 0) {
            throw new ServiceException(TaggerErrorCodes.TASK_STATE_INVALID, "任务非 PAUSED，无法恢复: " + taskId);
        }
    }

    /**
     * 人工结束（D-05）：仅 PAUSED 可结束（RUNNING 须先暂停，保证人工确认入口）。
     * 结束前释放名下非在途未达成项执行权（task_id → NULL 保留 last_task_id），在途项不移交；再 CAS 置 CLOSED。
     */
    @Transactional(rollbackFor = Exception.class)
    public void close(Long taskId) {
        close(taskId, null);
    }

    /**
     * 人工结束 + 定向移交（D-05 定向原子协议）：释放执行权后，若指定了 receiveTaskId，
     * 同事务内将刚释放的行 CAS 认领到接收方任务（须 RUNNING/PAUSED），保证「释放 + 移交 + CLOSED」原子。
     * receiveTaskId 为 null 时退化为默认释放为无主。
     *
     * @param taskId        要结束的任务（须 PAUSED）
     * @param receiveTaskId 接收方任务 ID（可选；非空时做定向移交）
     */
    @Transactional(rollbackFor = Exception.class)
    public void close(Long taskId, Long receiveTaskId) {
        TaggerTaggingTaskDO task = taggingTaskRepository.selectById(taskId);
        if (task == null) {
            throw new ServiceException(TaggerErrorCodes.TASK_STATE_INVALID, "任务不存在: " + taskId);
        }
        if (TaggerTaskStatusEnum.CLOSED.name().equals(task.getStatus())) {
            return;
        }
        if (!TaggerTaskStatusEnum.PAUSED.name().equals(task.getStatus())) {
            throw new ServiceException(TaggerErrorCodes.TASK_STATE_INVALID, "任务非 PAUSED，无法结束: " + taskId);
        }
        // 1) 释放名下非在途未达成项执行权
        int released = clipTagGapRepository.releaseNonInflightByTask(taskId);
        // 2) 定向移交：将刚释放的行 CAS 认领到接收方
        int transferred = 0;
        if (receiveTaskId != null) {
            TaggerTaggingTaskDO receiver = taggingTaskRepository.selectById(receiveTaskId);
            if (receiver == null) {
                throw new ServiceException(TaggerErrorCodes.TASK_STATE_INVALID,
                        "接收方任务不存在: " + receiveTaskId);
            }
            if (TaggerTaskStatusEnum.COMPLETED.name().equals(receiver.getStatus())
                    || TaggerTaskStatusEnum.COMPLETED_WITH_ERRORS.name().equals(receiver.getStatus())
                    || TaggerTaskStatusEnum.CLOSED.name().equals(receiver.getStatus())) {
                throw new ServiceException(TaggerErrorCodes.TASK_STATE_INVALID,
                        "接收方任务已终结，无法移交: " + receiveTaskId);
            }
            transferred = clipTagGapRepository.claimReleasedByLastTask(taskId, receiveTaskId);
        }
        // 3) CAS PAUSED → CLOSED
        if (taggingTaskRepository.close(taskId, TaggerTaskEndReasonEnum.MANUAL_CLOSED.name()) == 0) {
            throw new ServiceException(TaggerErrorCodes.TASK_STATE_INVALID, "任务非 PAUSED，无法结束: " + taskId);
        }
        if (receiveTaskId != null) {
            log.info("[TaggerBackfillTaskService] 作业行人工结束（定向移交）, taskId={}, receiveTaskId={}, released={}, transferred={}",
                    taskId, receiveTaskId, released, transferred);
        } else {
            log.info("[TaggerBackfillTaskService] 作业行人工结束, taskId={}, released={}", taskId, released);
        }
    }

    // ============ 详情查询 ============

    /** 作业行详情（任务行 + 分段列表），供 Controller 组装 VO */
    public TaggerTaggingTaskDO getTask(Long taskId) {
        return taggingTaskRepository.selectById(taskId);
    }

    /** 作业行名下全部分段（按 segment_no 升序） */
    public List<TaggerBackfillSegmentDO> listSegments(Long taskId) {
        return backfillSegmentRepository.selectByTaskId(taskId);
    }

    /** 处于 RUNNING 的作业行（补扫调度器巡检推进，按 id 升序 = 等待时间从长到短，D-08 最长等待优先） */
    public List<TaggerTaggingTaskDO> listRunningJobs(int limit) {
        return taggingTaskRepository.selectRunningJobs(limit);
    }

    /**
     * 作业行分页列表（管理端补扫任务列表页；固定排除 REALTIME 实例行，创建时间倒序）。
     * statuses / taskTypes 传空集合表示不过滤；pageNum 从 1 起，pageSize 钳制到 [1, 100]。
     */
    public List<TaggerTaggingTaskDO> pageJobs(List<String> statuses, Long taggerId, String targetVersion,
                                              List<String> taskTypes, int pageNum, int pageSize) {
        int size = Math.min(Math.max(pageSize, 1), 100);
        int offset = Math.max(pageNum - 1, 0) * size;
        return taggingTaskRepository.selectJobPage(statuses, taggerId, targetVersion, taskTypes, size, offset);
    }

    /** 作业行分页总数（与 pageJobs 同条件，不带分页）。 */
    public long pageJobsCount(List<String> statuses, Long taggerId, String targetVersion,
                              List<String> taskTypes) {
        return taggingTaskRepository.selectJobPageCount(statuses, taggerId, targetVersion, taskTypes);
    }

    /** tagger 显示名（详情单条回填；taggerId 为空或 tagger 已不存在返回 null） */
    public String getTaggerName(Long taggerId) {
        if (taggerId == null) {
            return null;
        }
        TaggerDO tagger = taggerRepository.selectById(taggerId);
        return tagger == null ? null : tagger.getTaggerName();
    }

    /** tagger 名称批量映射 id → 显示名（列表页一次 IN 查询防 N+1；不存在的 id 无映射） */
    public Map<Long, String> mapTaggerNames(List<Long> taggerIds) {
        List<Long> ids = taggerIds.stream().filter(Objects::nonNull).distinct().collect(Collectors.toList());
        if (ids.isEmpty()) {
            return Map.of();
        }
        return taggerRepository.selectByIds(ids).stream()
                .collect(Collectors.toMap(TaggerDO::getId, TaggerDO::getTaggerName, (a, b) -> a));
    }

    // ============ 进度查询（进度展示 API） ============

    /**
     * 作业行进度综合视图：任务基本信息 + 分段扫描进度 + 缺口处理统计 + 在途 run 与批次状态。
     * 游标位置仅表示扫描位置，不等于已处理条数（D-04）；进度百分比基于游标位置近似估算。
     *
     * @return 进度 VO；任务不存在返回 null
     */
    public TaggerBackfillProgressRespVO getProgress(Long taskId) {
        TaggerTaggingTaskDO task = taggingTaskRepository.selectById(taskId);
        if (task == null) {
            return null;
        }
        List<TaggerBackfillSegmentDO> segments = backfillSegmentRepository.selectByTaskId(taskId);

        TaggerBackfillProgressRespVO vo = new TaggerBackfillProgressRespVO();
        // 任务基本信息
        vo.setTaskId(task.getId());
        vo.setTaskType(task.getTaskType());
        vo.setTriggerMode(task.getTriggerMode());
        vo.setStatus(task.getStatus());
        vo.setTaggerId(task.getTaggerId());
        vo.setTargetVersion(task.getTargetVersion());
        vo.setEndReason(task.getEndReason());
        vo.setCreatedAt(task.getCreatedAt());
        vo.setFinishedAt(task.getFinishedAt());

        // 分段扫描进度
        vo.setTotalSegments(segments.size());
        int doneCount = 0;
        List<TaggerBackfillProgressRespVO.SegmentProgress> segVOs = new java.util.ArrayList<>(segments.size());
        for (TaggerBackfillSegmentDO seg : segments) {
            TaggerBackfillProgressRespVO.SegmentProgress sp = new TaggerBackfillProgressRespVO.SegmentProgress();
            sp.setId(seg.getId());
            sp.setSegmentNo(seg.getSegmentNo());
            sp.setSeqFrom(seg.getSeqFrom());
            sp.setSeqTo(seg.getSeqTo());
            sp.setCursor(seg.getCursor());
            sp.setStatus(seg.getStatus());
            sp.setProgressPercent(calcSegmentProgress(seg));
            segVOs.add(sp);
            if (TaggerSegmentStatusEnum.DONE.name().equals(seg.getStatus())) {
                doneCount++;
            }
        }
        vo.setSegments(segVOs);
        vo.setCompletedSegments(doneCount);

        // 缺口处理统计
        vo.setRemainingGapCount(clipTagGapRepository.countByTaskId(taskId));
        vo.setInflightRunCount(pipelineRunRefRepository.countInflightByTask(taskId));

        // 进度统计（D-04：取自 history 事实载体，非 gap 当前数/游标估算）——按 source_task_id 聚合累计尝试/成功/失败
        TaggerBackfillHistoryStatsBO stats = clipTagHistoryRepository.selectStatsBySourceTaskId(taskId);
        if (stats != null) {
            vo.setCumulativeAttemptCount(stats.getAttemptCount());
            vo.setCumulativeSuccessCount(stats.getSuccessCount());
            vo.setCumulativeFailedCount(stats.getFailedCount());
        }

        // 批次统计
        List<TaggerDispatchBatchDO> batches = dispatchBatchRepository.selectByTaskId(taskId);
        vo.setDispatchedBatchCount(batches.size());
        vo.setSettledBatchCount((int) batches.stream()
                .filter(b -> TaggerDispatchBatchStatusEnum.SETTLED.name().equals(b.getStatus()))
                .count());

        return vo;
    }

    /**
     * 分段扫描进度近似估算（纯逻辑便于单测）：基于 (cursor - seqFrom) / (seqTo - seqFrom) 百分比。
     * DONE 段返回 100；PENDING 段返回 0；区间长度为 0 返回 100（空段视同完成）。
     */
    static Double calcSegmentProgress(TaggerBackfillSegmentDO seg) {
        if (TaggerSegmentStatusEnum.DONE.name().equals(seg.getStatus())) {
            return 100.0;
        }
        if (TaggerSegmentStatusEnum.PENDING.name().equals(seg.getStatus())) {
            return 0.0;
        }
        long from = seg.getSeqFrom() != null ? seg.getSeqFrom() : 0L;
        long to = seg.getSeqTo() != null ? seg.getSeqTo() : 0L;
        long cursor = seg.getCursor() != null ? seg.getCursor() : from;
        long range = to - from;
        if (range <= 0) {
            return 100.0;
        }
        double pct = (double) (cursor - from) / range * 100;
        return Math.min(100.0, Math.max(0.0, Math.round(pct * 10) / 10.0));
    }

    // ============ 统一失败重跑（RETRY 调度轮接管 FAILED 域 + 超时） ============

    /** 统一失败重跑调度轮操作人留痕 */
    private static final String SYSTEM_RETRY_OPERATOR = "system-retry";

    /** FAILED 分组单轮扫描上限（单 tagger 分组基数 = 版本数，天然有界；未处理分组下轮继续） */
    private static final int FAILED_GROUP_SCAN_LIMIT = 100;

    /** 批删/批释放单批行数（循环批量写，避免大事务长锁；原 sweep writeBatchSize 语义） */
    private static final int WRITE_BATCH = 1000;

    /**
     * 统一失败重跑单轮（RETRY 调度轮）：遍历 ONLINE tagger（version_no 非空），每个 tagger 独立处理、
     * 失败不阻断——
     * <ol>
     *   <li>版本不符删行：滞留 FAILED 分组中 target_version 低于当前 ACTIVE，或数值相等但字符串不同
     *       （如 1.0 / v1.0）的分组无条件批删（认领谓词要求版本字符串精确相等，这些行永不被作业承接），
     *       删除后由数仓每日全量重刷按当前 ACTIVE 重新生成缺口；版本高于 ACTIVE（异常数据）warn 跳过；</li>
     *   <li>版本=ACTIVE 滞留分组：全部行超限（eligible_count==0）warn 滞留日志；held_count&gt;0 批量释放
     *       终态任务挂住的行（转无主后进入下方扫描）；</li>
     *   <li>扫一页 FAILED 行（无主、版本=ACTIVE、fail_count 未达上限）认领进新建 RETRY 任务直接发起。</li>
     * </ol>
     * 非事务编排：批删/批释放每批独立提交，RETRY 任务按 tagger 独立事务，最终一致（失败下轮重试）。
     */
    public void dispatchFailedRetryOnce() {
        TaggerProperties.RetryScheduler cfg = taggerProperties.getRetryScheduler();
        List<TaggerDO> taggers = taggerRepository.selectByStatus(TaggerStatusEnum.ONLINE.name());
        for (TaggerDO tagger : taggers) {
            if (tagger.getVersionNo() == null) {
                continue;
            }
            try {
                dispatchFailedRetryForTagger(tagger, cfg);
            } catch (Exception e) {
                log.error("[TaggerBackfillTaskService] 统一失败重跑单 tagger 处理失败, taggerId={}",
                        tagger.getId(), e);
            }
        }
    }

    /** 单 tagger 失败重跑轮（包级可见便于单测）：滞留分组前置处理 + 扫一页认领发起 */
    void dispatchFailedRetryForTagger(TaggerDO tagger, TaggerProperties.RetryScheduler cfg) {
        Long taggerId = tagger.getId();
        String activeVersion = tagger.getVersionNo();
        List<TaggerFailedGapGroupBO> groups = clipTagGapRepository.scanFailedGroups(
                cfg.getMaxRetriesPerEntity(), List.of(taggerId), FAILED_GROUP_SCAN_LIMIT);
        for (TaggerFailedGapGroupBO group : groups) {
            int cmp = TaggerVersionCompare.compare(group.getTargetVersion(), activeVersion);
            if (cmp > 0) {
                log.warn("[TaggerBackfillTaskService] FAILED 分组版本高于当前 ACTIVE（异常数据跳过）, "
                                + "taggerId={}, groupVersion={}, active={}, failedCount={}",
                        taggerId, group.getTargetVersion(), activeVersion, group.getFailedCount());
                continue;
            }
            if (cmp < 0 || !group.getTargetVersion().equals(activeVersion)) {
                // 版本不符（落后，或数值相等但字符串不同）：认领按字符串精确匹配，永不可被作业承接，批删承接
                long deleted = drainBatches(WRITE_BATCH, () -> clipTagGapRepository
                        .batchDeleteStrandedFailed(taggerId, group.getTargetVersion(), WRITE_BATCH));
                log.info("[TaggerBackfillTaskService] FAILED 分组版本不符批删, taggerId={}, groupVersion={}, deleted={}",
                        taggerId, group.getTargetVersion(), deleted);
                continue;
            }
            // 版本=ACTIVE：全部超限 warn 滞留（转人工处理）；挂终态任务的行释放执行权转无主
            if (group.getEligibleCount() == 0 && group.getFailedCount() > 0) {
                log.warn("[TaggerBackfillTaskService] FAILED 分组全部超限滞留（转人工处理）, taggerId={}, "
                                + "version={}, failedCount={}, maxFailCount={}",
                        taggerId, activeVersion, group.getFailedCount(), cfg.getMaxRetriesPerEntity());
            }
            if (group.getHeldCount() > 0) {
                long released = drainBatches(WRITE_BATCH, () -> clipTagGapRepository
                        .batchReleaseStrandedFailed(taggerId, activeVersion, WRITE_BATCH));
                log.info("[TaggerBackfillTaskService] FAILED 分组滞留释放, taggerId={}, version={}, released={}",
                        taggerId, activeVersion, released);
            }
        }
        // (c) 扫一页 FAILED 行认领进新 RETRY 任务直接发起
        createRetryTaskForTagger(taggerId, activeVersion,
                cfg.getMaxFailedPerTaggerPerCycle(), cfg.getMaxRetriesPerEntity());
    }

    /**
     * 为单个 tagger 扫一页 FAILED 行（无主、版本=ACTIVE、fail_count 未达上限）创建并发起 RETRY 任务。
     * 扫描为空（无待重跑行）不建任务；认领经滞留谓词 CAS 与人工入口互斥。
     */
    @Transactional(rollbackFor = Exception.class)
    public void createRetryTaskForTagger(Long taggerId, String activeVersion,
                                         int maxFailedPerCycle, int maxFailCount) {
        List<TaggerClipTagGapDO> rows = clipTagGapRepository.scanFailedForRetry(
                taggerId, activeVersion, maxFailCount, maxFailedPerCycle);
        if (rows.isEmpty()) {
            return;
        }
        createAndDispatchRetryTask(taggerId, rows, TaggerTriggerModeEnum.SCHEDULED.name(), SYSTEM_RETRY_OPERATOR);
    }

    /**
     * 统一核心：建 RETRY 任务 + 逐行滞留谓词认领 + 单页发起 + 收敛（调度轮与人工重试共用）。
     * rows 为候选 FAILED 行（可含挂终态任务的滞留行）：逐行 {@code claimStrandedById} 认领——
     * 无主或挂终态任务均可认领，在途 / 已消解 / 已被并发认领拒认领，原归属保留 last_task_id 追溯。
     * 空认领 → 任务直接 COMPLETED；outcome != DISPATCHED（未真正发起）→ tryComplete 终态判定；
     * DISPATCHED → 在途 run 由巡检/回调收敛，完成态由补扫调度器 tryComplete 判定。
     *
     * @return 新建 RETRY 任务 ID
     */
    @Transactional(rollbackFor = Exception.class)
    public Long createAndDispatchRetryTask(Long taggerId, List<TaggerClipTagGapDO> rows,
                                           String triggerMode, String createdBy) {
        TaggerDO tagger = validateTaggerForJob(taggerId);
        TaggerTaggingTaskDO task = new TaggerTaggingTaskDO();
        task.setTaskType(TaggerTriggerTypeEnum.RETRY.name());
        task.setTriggerMode(triggerMode);
        task.setStatus(TaggerTaskStatusEnum.RUNNING.name());
        task.setBatchSize(taggerProperties.getDefaultBatchSize());
        task.setDispatchTimeoutSec(taggerProperties.getDispatchTimeoutSec());
        task.setTaggerId(taggerId);
        task.setTargetVersion(tagger.getVersionNo());
        task.setCreatedBy(createdBy);
        taggingTaskRepository.insertJobTask(task);
        Long taskId = task.getId();

        List<TaggerClipTagGapDO> claimed = new java.util.ArrayList<>(rows.size());
        for (TaggerClipTagGapDO gap : rows) {
            if (clipTagGapRepository.claimStrandedById(gap.getId(), taskId) == 1) {
                gap.setTaskId(taskId);
                claimed.add(gap);
            }
        }
        if (claimed.isEmpty()) {
            // 全部被并发认领：本任务空转，直接完成
            taggingTaskRepository.finish(taskId, TaggerTaskStatusEnum.RUNNING.name(), TaggerTaskStatusEnum.COMPLETED.name());
            return taskId;
        }
        TaggerDispatchService.JobDispatchOutcome outcome = dispatchService.dispatchJobPage(task, claimed, 1);
        log.info("[TaggerBackfillTaskService] RETRY 任务发起, taskId={}, taggerId={}, version={}, claimed={}, "
                        + "triggerMode={}, createdBy={}, outcome={}",
                taskId, taggerId, task.getTargetVersion(), claimed.size(), triggerMode, createdBy, outcome);
        if (outcome != TaggerDispatchService.JobDispatchOutcome.DISPATCHED) {
            // 未真正发起（无可发起/配置不通过）：无在途 run，直接判定终态
            jobLifecycleService.tryComplete(task);
        }
        return taskId;
    }

    /**
     * 人工重试统一入口（跨 tagger 单任务，一次性放一起跑）：建 MANUAL RETRY 作业行
     * （类似 REALTIME 实例行的跨 tagger 形态，tagger_id / target_version 均 NULL，不按 tagger 拆分）
     * + 逐行滞留谓词 CAS 认领 + 单页直接发起（多 tagger 按 pipeline 分组，与 REALTIME 关窗发起同链路）。
     * rows 为候选 FAILED 行：无主或挂终态任务均可认领，在途 / 已消解 / 已被并发认领拒认领。
     * 空认领 → 任务直接 COMPLETED；outcome != DISPATCHED → tryComplete 终态判定；
     * DISPATCHED → 在途 run 由巡检/回调收敛（整页发起失败已在发起侧就地收尾终态）。
     *
     * @return 新建 RETRY 任务 ID
     */
    @Transactional(rollbackFor = Exception.class)
    public Long createAndDispatchManualRetryTask(List<TaggerClipTagGapDO> rows, String createdBy) {
        TaggerTaggingTaskDO task = new TaggerTaggingTaskDO();
        task.setTaskType(TaggerTriggerTypeEnum.RETRY.name());
        task.setTriggerMode(TaggerTriggerModeEnum.MANUAL.name());
        task.setStatus(TaggerTaskStatusEnum.RUNNING.name());
        task.setBatchSize(taggerProperties.getDefaultBatchSize());
        task.setDispatchTimeoutSec(taggerProperties.getDispatchTimeoutSec());
        task.setCreatedBy(createdBy);
        taggingTaskRepository.insertJobTask(task);
        Long taskId = task.getId();

        List<TaggerClipTagGapDO> claimed = new java.util.ArrayList<>(rows.size());
        for (TaggerClipTagGapDO gap : rows) {
            if (clipTagGapRepository.claimStrandedById(gap.getId(), taskId) == 1) {
                gap.setTaskId(taskId);
                claimed.add(gap);
            }
        }
        if (claimed.isEmpty()) {
            // 全部被并发认领：本任务空转，直接完成
            taggingTaskRepository.finish(taskId, TaggerTaskStatusEnum.RUNNING.name(), TaggerTaskStatusEnum.COMPLETED.name());
            return taskId;
        }
        TaggerDispatchService.JobDispatchOutcome outcome = dispatchService.dispatchManualRetryTask(task, claimed);
        log.info("[TaggerBackfillTaskService] MANUAL RETRY 任务发起, taskId={}, candidate={}, claimed={}, "
                        + "triggerMode={}, createdBy={}, outcome={}",
                taskId, rows.size(), claimed.size(), TaggerTriggerModeEnum.MANUAL.name(), createdBy, outcome);
        if (outcome != TaggerDispatchService.JobDispatchOutcome.DISPATCHED) {
            // 未真正发起（校验后无可发起项）：无在途 run，直接判定终态
            jobLifecycleService.tryComplete(task);
        }
        return taskId;
    }

    /** 单批限量循环执行到本批不满（清空），返回累计影响行数 */
    private static long drainBatches(int batchSize, IntSupplier batch) {
        long total = 0;
        int affected;
        do {
            affected = batch.getAsInt();
            total += affected;
        } while (affected >= batchSize);
        return total;
    }
}

