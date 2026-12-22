package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerErrorCodes;
import com.deepway.adc.datamini.enums.ProcessStatusEnum;
import com.deepway.adc.datamini.enums.TaggerDispatchBatchStatusEnum;
import com.deepway.adc.datamini.enums.TaggerDispatchStateEnum;
import com.deepway.adc.datamini.enums.TaggerRunStatusEnum;
import com.deepway.adc.datamini.enums.TaggerSettleStatusEnum;
import com.deepway.adc.datamini.enums.TaggerTaskStatusEnum;
import com.deepway.adc.datamini.enums.TaggerStatusEnum;
import com.deepway.adc.datamini.dal.dataobject.ClipDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagGapDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagStatusDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDispatchBatchDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerPipelineRunRefDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerVersionDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerTaggingTaskDO;
import com.deepway.adc.datamini.repository.TaggerRepository;
import com.deepway.adc.datamini.repository.TaggerVersionRepository;
import com.deepway.adc.datamini.framework.util.IdempotencyKeyBuilder;
import com.deepway.adc.datamini.repository.ClipRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagGapRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagStatusRepository;
import com.deepway.adc.datamini.repository.TaggerDispatchBatchRepository;
import com.deepway.adc.datamini.repository.TaggerPipelineRunRefRepository;
import com.deepway.adc.datamini.repository.TaggerTaggingTaskRepository;
import com.deepway.adc.datamini.framework.util.JsonUtils;
import com.deepway.adc.datamini.service.support.DispatchGroupAssembler;
import com.deepway.adc.datamini.service.support.TaggerAccumulateWindowLock;
import com.deepway.adc.datamini.service.support.TaggerVersionCompare;
import com.deepway.adc.datamini.service.tagger.platform.HttpPipelinePlatformClient;
import com.deepway.adc.framework.common.exception.ServiceException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * 发起服务（设计文档 §5.2 发起动作、§5.3 幂等与并发，模块 D）
 * <p>
 * 关窗流程（攒批窗口锁 + CAS READY→RUNNING 双重防护，§5.3）：
 * <ol>
 *   <li>窗口锁内（与缺口归入互斥，{@link TaggerAccumulateWindowLock}）：关窗独立事务立即提交
 *       （claim 的 EXISTS(READY) 守卫即刻生效，后续归入自动改投新实例）→ 批快照——
 *       已提交认领必在快照中，不存在滞留已关实例的孤儿缺口</li>
 *   <li>锁释放后发起：平台调用不持窗口锁，缺口归入不被发起耗时阻塞</li>
 *   <li>取名下缺口；逐 tagger 配置校验（ONLINE + ACTIVE 版本 + 已绑定流水线），不通过缺口释放回池并告警</li>
 *   <li>发起时点以当前 ACTIVE 版本为准，与缺口 target_version 对齐（§6）</li>
 *   <li>按 pipeline 分组（{@link DispatchGroupAssembler}）→ 确定性幂等键 → 批次落库（ON CONFLICT 幂等）</li>
 *   <li>每组调平台一次 run → run_ref 落库（声明版本 JSON 落行供防线②核对）→ 账本置 DISPATCHED</li>
 *   <li>批次收态：全部组失败 → FAILED（缺口保留在 task_id 上待重试）；否则 DISPATCHED</li>
 * </ol>
 * 主流程异常回滚时补偿重开窗口（RUNNING→READY 独立事务），交由超时兜底 / 人工重试重新发起；
 * 平台按幂等键去重，重发安全（§5.3）。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class TaggerDispatchService {

    private final TaggerTaggingTaskRepository taggingTaskRepository;
    private final ClipRepository clipRepository;
    private final TaggerClipTagGapRepository clipTagGapRepository;
    private final TaggerRepository taggerRepository;
    private final TaggerVersionRepository taggerVersionRepository;
    private final TaggerDispatchBatchRepository dispatchBatchRepository;
    private final TaggerPipelineRunRefRepository pipelineRunRefRepository;
    private final TaggerClipTagStatusRepository clipTagStatusRepository;
    private final HttpPipelinePlatformClient platformClient;
    private final TaggerTaskStateTxService taskStateTxService;
    private final TaggerAccumulateWindowLock accumulateWindowLock;

    /** 关窗结果：实例行 + 关窗时点的缺口快照（本批全量） */
    private record DispatchWindow(TaggerTaggingTaskDO task, List<TaggerClipTagGapDO> gaps) {
    }

    /**
     * 关窗并发起一个攒批实例（攒满 N / 超时 T 兜底触发 / 人工触发共用入口）
     */
    @Transactional(rollbackFor = Exception.class)
    public void dispatchInstance(Long taskId) {
        // 1. 窗口锁（强锁重试，§5.3）：与缺口归入互斥，锁内完成关窗提交 + 批快照
        DispatchWindow window = accumulateWindowLock.executeLocked(() -> {
            TaggerTaggingTaskDO current = taggingTaskRepository.selectById(taskId);
            if (current == null) {
                throw new ServiceException(TaggerErrorCodes.TASK_STATE_INVALID, "任务不存在: " + taskId);
            }
            if (!TaggerTaskStatusEnum.READY.name().equals(current.getStatus())) {
                // 快速跳过：并发发起 / 重放触发在锁内读已提交状态即返回，不在行锁上排队
                log.info("[TaggerDispatchService] 实例非 READY，跳过发起, taskId={}, status={}",
                        taskId, current.getStatus());
                return null;
            }
            // 2. CAS 关窗（§5.3 并发防护：多个触发同时到达仅一个生效）——独立事务立即提交，
            //    此后 claim 的 EXISTS(READY) 校验即刻生效，后续归入自动改投新建实例
            if (!taskStateTxService.closeReadyWindow(taskId)) {
                log.info("[TaggerDispatchService] 实例非 READY（并发已关窗），跳过发起, taskId={}", taskId);
                return null;
            }
            try {
                // 3. 锁内快照：所有已提交认领必在此快照中；此后归入不再进入本实例
                return new DispatchWindow(current, clipTagGapRepository.selectByTaskId(taskId));
            } catch (RuntimeException e) {
                // 关窗已独立提交，快照失败同样补偿重开窗口，避免缺口滞留已关实例
                log.error("[TaggerDispatchService] 批快照失败，补偿重开攒批窗口, taskId={}", taskId, e);
                taskStateTxService.reopenWindow(taskId);
                throw e;
            }
        });
        if (window == null) {
            return;
        }
        try {
            // 4. 锁外发起（窗口锁已释放，平台调用不阻塞缺口归入）
            dispatchClosedTask(window);
        } catch (RuntimeException e) {
            // 关窗已独立提交，主流程异常回滚时补偿重开窗口（READY），交由超时兜底 / 人工重试重新发起；
            // 平台按幂等键去重，重发安全（§5.3）
            log.error("[TaggerDispatchService] 发起流程异常，补偿重开攒批窗口, taskId={}", taskId, e);
            taskStateTxService.reopenWindow(taskId);
            throw e;
        }
    }

    /** 关窗后的发起主体（外层事务内；配置校验 → 幂等批次 → 分组发起 → 收态） */
    private void dispatchClosedTask(DispatchWindow window) {
        TaggerTaggingTaskDO task = window.task();
        Long taskId = task.getId();
        List<TaggerClipTagGapDO> gaps = window.gaps();
        // 1. 配置校验（发起时点把关）：不通过的缺口释放回池，缺口不被消费
        ValidatedConfig validated = validateAndAlign(gaps);
        Map<Long, String> activeVersionByTagger = validated.activeVersionByTagger();
        List<TaggerClipTagGapDO> dispatchable = gaps.stream()
                .filter(g -> activeVersionByTagger.containsKey(g.getTaggerId()))
                .collect(Collectors.toList());
        if (dispatchable.isEmpty()) {
            log.warn("[TaggerDispatchService] 校验后无可发起缺口，实例直接收尾, taskId={}, released={}", taskId,
                    gaps.size());
            taggingTaskRepository.finish(taskId, TaggerTaskStatusEnum.RUNNING.name(), TaggerTaskStatusEnum.COMPLETED.name());
            return;
        }
        // 2. 幂等批次落库（同任务重放不产生重复 run）
        String idempotencyKey = IdempotencyKeyBuilder.buildBatchKey(task.getTaskType(), taskId, 1);
        TaggerDispatchBatchDO batch = getOrCreateBatch(task, dispatchable, idempotencyKey);
        if (batch == null) {
            // 幂等命中且批次已在途/已结算：跳过重复发起
            return;
        }
        // 3. 分组 + 发起（组结构稳定，重试可复现；分组键 = tagger 宿主流水线 tagger.pipeline_id）
        List<DispatchGroupAssembler.PipelineGroup> groups = DispatchGroupAssembler.assemble(dispatchable,
                validated.pipelineIdByTagger(), activeVersionByTagger);
        // 3.1 获取发送权（整个 batch 只调一次，多 pipeline group 共享；修复：循环内调会导致第 2 个 group 起失败）
        if (dispatchBatchRepository.markDispatchSending(batch.getId()) == 0) {
            log.warn("[TaggerDispatchService] 批次未取得发送权，跳过重复发起, batchId={}", batch.getId());
            return;
        }
        int succeeded = 0;
        for (DispatchGroupAssembler.PipelineGroup group : groups) {
            if (dispatchGroup(task, batch, group, validated.taggerKeyByTagger())) {
                succeeded++;
            }
        }
        // 4. 批次收态
        if (succeeded == groups.size()) {
            dispatchBatchRepository.updateStatus(batch.getId(), TaggerDispatchBatchStatusEnum.BUILDING.name(),
                    TaggerDispatchBatchStatusEnum.DISPATCHED.name());
            dispatchBatchRepository.markDispatchState(batch.getId(), TaggerDispatchStateEnum.ACCEPTED.name(), null);
        } else if (succeeded == 0) {
            TaggerDispatchBatchDO latestBatch = dispatchBatchRepository.selectById(batch.getId());
            if (latestBatch != null && TaggerDispatchStateEnum.UNKNOWN.name().equals(latestBatch.getDispatchState())) {
                log.error("[TaggerDispatchService] 发起受理未知，保留 RUNNING 等待异常巡检, taskId={}, batchId={}",
                        taskId, batch.getId());
                return;
            }
            dispatchBatchRepository.updateStatus(batch.getId(), TaggerDispatchBatchStatusEnum.BUILDING.name(),
                    TaggerDispatchBatchStatusEnum.FAILED.name());
            for (TaggerClipTagGapDO gap : dispatchable) {
                clipTagGapRepository.markFailedById(gap.getId());
            }
            taggingTaskRepository.finish(taskId, TaggerTaskStatusEnum.RUNNING.name(),
                    TaggerTaskStatusEnum.COMPLETED_WITH_ERRORS.name());
            log.error("[TaggerDispatchService] 全部分组发起失败，批次与任务已收尾，需求保留为 FAILED gap, taskId={}, batchId={}",
                    taskId, batch.getId());
        } else {
            dispatchBatchRepository.updateStatus(batch.getId(), TaggerDispatchBatchStatusEnum.BUILDING.name(),
                    TaggerDispatchBatchStatusEnum.DISPATCHED.name());
            // 显式收口 partial 态：组内失败写入的 UNKNOWN/FAILED 只是中间留证，最终态由外层统一判定，
            // 避免终值随分组顺序漂移（partial 批次已有 run_ref，发起异常巡检不会误收尾）
            dispatchBatchRepository.markDispatchState(batch.getId(), TaggerDispatchStateEnum.PARTIAL.name(),
                    "部分分组发起失败: 成功 " + succeeded + "/" + groups.size());
            log.error("[TaggerDispatchService] 部分分组发起失败, taskId={}, batchId={}, 成功 {}/{}", taskId,
                    batch.getId(), succeeded, groups.size());
        }
    }

    /**
     * 逐 tagger 配置校验：ONLINE + ACTIVE 版本 + 已绑定流水线；通过的返回 taggerId → ACTIVE 版本、
     * 宿主流水线与平台 taggerKey。REALTIME 发起以当前 ACTIVE 版本拼入报文，gap.target_version 只读不改写（D-06/§5.4）。
     */
    private ValidatedConfig validateAndAlign(List<TaggerClipTagGapDO> gaps) {
        Map<Long, List<TaggerClipTagGapDO>> gapsByTagger = gaps.stream()
                .collect(Collectors.groupingBy(TaggerClipTagGapDO::getTaggerId));
        Map<Long, String> result = new LinkedHashMap<>();
        Map<Long, String> taggerKeyByTagger = new LinkedHashMap<>();
        Map<Long, String> pipelineIdByTagger = new LinkedHashMap<>();
        for (Map.Entry<Long, List<TaggerClipTagGapDO>> entry : gapsByTagger.entrySet()) {
            Long taggerId = entry.getKey();
            List<TaggerClipTagGapDO> taggerGaps = entry.getValue();
            TaggerDO tagger = taggerRepository.selectById(taggerId);
            String rejectReason = null;
            if (tagger == null || !TaggerStatusEnum.ONLINE.name().equals(tagger.getStatus())) {
                rejectReason = "tagger 不存在或已下线";
            } else {
                TaggerVersionDO active = taggerVersionRepository.selectActiveByTaggerId(taggerId);
                if (active == null) {
                    rejectReason = "无 ACTIVE 版本";
                } else {
                    if (tagger.getPipelineId() == null) {
                        rejectReason = "未绑定流水线";
                    } else {
                        result.put(taggerId, active.getVersion());
                        taggerKeyByTagger.put(taggerId, tagger.getTaggerCode());
                        pipelineIdByTagger.put(taggerId, tagger.getPipelineId());
                        // REALTIME 以当前 ACTIVE 版本拼入报文；gap.target_version 落库后只读（D-06/§5.4），
                        // 不在此原地改写——成功回调按 (clip, tagger) 消解，不依赖存量版本被同步
                    }
                }
            }
            if (rejectReason != null) {
                log.warn("[TaggerDispatchService] 配置校验不通过，缺口释放回池, taggerId={}, reason={}, clips={}", taggerId,
                        rejectReason, taggerGaps.stream().map(TaggerClipTagGapDO::getClipNo).collect(Collectors.toList()));
                for (TaggerClipTagGapDO gap : taggerGaps) {
                    clipTagGapRepository.release(gap.getClipNo(), taggerId, gap.getTaskId());
                }
            }
        }
        return new ValidatedConfig(result, taggerKeyByTagger, pipelineIdByTagger);
    }

    /** 配置校验结果：taggerId → 发起时点 ACTIVE 版本 / 宿主流水线 / 平台 taggerKey（报文 taggers[].taggerKey） */
    private record ValidatedConfig(Map<Long, String> activeVersionByTagger, Map<Long, String> taggerKeyByTagger,
                                   Map<Long, String> pipelineIdByTagger) {
    }

    /**
     * 幂等批次获取：插入冲突（同幂等键已有批次）时——
     * FAILED（可复用重试）返回已有批次继续发起；其余状态（BUILDING/DISPATCHED/SETTLED）视为幂等命中返回 null。
     */
    private TaggerDispatchBatchDO getOrCreateBatch(TaggerTaggingTaskDO task, List<TaggerClipTagGapDO> gaps, String idempotencyKey) {
        TaggerDispatchBatchDO batch = new TaggerDispatchBatchDO();
        batch.setSourceTaskId(task.getId());
        // gap 是 (clip, tagger) 组合粒度，同一 clip 会被多个 tagger 计入，clipCount 与 clipNoRef 均按 clip 去重
        List<String> clipNos = gaps.stream().map(TaggerClipTagGapDO::getClipNo).distinct()
                .collect(Collectors.toList());
        batch.setClipCount(clipNos.size());
        batch.setClipNoRef(JsonUtils.toJson(clipNos));
        batch.setTriggerType(task.getTaskType());
        batch.setTriggerMode(task.getTriggerMode());
        batch.setStatus(TaggerDispatchBatchStatusEnum.BUILDING.name());
        batch.setIdempotencyKey(idempotencyKey);
        dispatchBatchRepository.insertIgnore(batch);
        if (batch.getId() != null) {
            return batch;
        }
        // 冲突：取已有批次判定
        TaggerDispatchBatchDO existing = dispatchBatchRepository.selectByIdempotencyKey(idempotencyKey);
        if (existing == null) {
            log.error("[TaggerDispatchService] 批次插入冲突但查不到已有批次（异常状态）, taskId={}", task.getId());
            return null;
        }
        if (TaggerDispatchBatchStatusEnum.FAILED.name().equals(existing.getStatus())) {
            log.info("[TaggerDispatchService] 命中 FAILED 批次，复用重试, batchId={}, taskId={}", existing.getId(),
                    task.getId());
            return existing;
        }
        log.info("[TaggerDispatchService] 批次幂等命中，跳过重复发起, batchId={}, status={}, taskId={}", existing.getId(),
                existing.getStatus(), task.getId());
        return null;
    }

    /**
     * 发起一组（一个 pipeline 一次 run）；成功返回 true 并完成 run_ref 落库 + 账本置 DISPATCHED
     */
    private boolean dispatchGroup(TaggerTaggingTaskDO task, TaggerDispatchBatchDO batch,
                                  DispatchGroupAssembler.PipelineGroup group,
                                  Map<Long, String> taggerKeyByTagger) {
        Map<Long, String> declaredVersions = group.getItems().stream()
                .collect(Collectors.toMap(DispatchGroupAssembler.GroupItem::getTaggerId,
                        DispatchGroupAssembler.GroupItem::getVersion, (a, b) -> a));
        List<String> clipNos = new ArrayList<>(group.mergedClipNos());
        // 平台报文任务项：clip → vin + tagger 清单；vin 允许缺失（新 clip 未落库），缺 taggerKey 整组失败
        Map<String, String> vinByClipNo = clipRepository.selectByClipNos(clipNos).stream()
                .filter(c -> c.getVehicleId() != null)
                .collect(Collectors.toMap(ClipDO::getClipNo, ClipDO::getVehicleId, (a, b) -> a));
        List<DispatchGroupAssembler.TaskItem> tasks = DispatchGroupAssembler.buildTaskItems(group,
                taggerKeyByTagger, vinByClipNo);
        if (tasks == null) {
            log.error("[TaggerDispatchService] 报文任务项组装失败（tagger 缺 taggerKey），整组失败, "
                    + "pipelineId={}, batchId={}, clips={}", group.getPipelineId(), batch.getId(), clipNos);
            return false;
        }
        // 组内 tagger_code 清单（发起时点去重，逗号分隔留证 run_ref.tagger_codes）
        List<String> taggerCodes = group.getItems().stream()
                .map(item -> taggerKeyByTagger.get(item.getTaggerId()))
                .distinct().collect(Collectors.toList());
        // 缺 vin 告警：ClipCreated 消息先于 dm_clip 落库时属正常时序，按空值发起，执行失败后重试闭环
        List<String> missingVinClips = clipNos.stream()
                .filter(c -> !vinByClipNo.containsKey(c))
                .collect(Collectors.toList());
        if (!missingVinClips.isEmpty()) {
            log.warn("[TaggerDispatchService] 部分 clip 缺 vin（可能未落库），按空值发起, pipelineId={}, batchId={}, clips={}",
                    group.getPipelineId(), batch.getId(), missingVinClips);
        }
        HttpPipelinePlatformClient.DispatchRequest request = new HttpPipelinePlatformClient.DispatchRequest(
                group.getPipelineId(), taggerCodes, tasks, batch.getIdempotencyKey());
        // markDispatchSending 已在外层 dispatchClosedTask 循环前调用，此处不再重复获取发送权
        HttpPipelinePlatformClient.DispatchResult result;
        try {
            result = platformClient.dispatch(request);
        } catch (Exception e) {
            dispatchBatchRepository.markDispatchState(batch.getId(), TaggerDispatchStateEnum.UNKNOWN.name(), abbreviate(e.getMessage()));
            log.error("[TaggerDispatchService] 平台调用异常，等待发起异常巡检收尾, pipelineId={}, batchId={}",
                    group.getPipelineId(), batch.getId(), e);
            return false;
        }
        if (!result.isSuccess() || result.getPipelineRunId() == null) {
            String state = TaggerDispatchStateEnum.UNKNOWN.name().equals(result.getAcceptance())
                                ? TaggerDispatchStateEnum.UNKNOWN.name() : TaggerDispatchStateEnum.FAILED.name();
            dispatchBatchRepository.markDispatchState(batch.getId(), state, abbreviate(result.getErrorMessage()));
            log.error("[TaggerDispatchService] 发起{}，pipelineId={}, batchId={}, error={}",
                    TaggerDispatchStateEnum.UNKNOWN.name().equals(state) ? "受理未知，等待巡检收尾" : "失败", group.getPipelineId(),
                    batch.getId(), result.getErrorMessage());
            return false;
        }
        // run 跟踪落库（声明版本 JSON 落行：防线②入账核对依据，§6）；
        // clip_count 记预期入账结果总数 = Σ(tagger 任务项 clip 数)，与逐对入账的 history 行数对应
        int expectedResults = group.getItems().stream().mapToInt(i -> i.getClipNos().size()).sum();
        TaggerPipelineRunRefDO runRef = new TaggerPipelineRunRefDO();
        runRef.setBatchId(batch.getId());
        runRef.setPipelineId(group.getPipelineId());
        runRef.setPipelineRunId(result.getPipelineRunId());
        runRef.setTaggerCodes(String.join(",", taggerCodes));
        runRef.setDeclaredVersions(JsonUtils.toJson(declaredVersions));
        runRef.setClipCount(expectedResults);
        runRef.setTriggerType(task.getTaskType());
        runRef.setTriggerMode(task.getTriggerMode());
        // 发起成功即记 SUCCESS（run 状态 = 发起结果；逐 clip 执行事实由 history/status 跟踪）
        runRef.setRunStatus(TaggerRunStatusEnum.SUCCESS.name());
        runRef.setStartedAt(LocalDateTime.now());
        runRef.setSettleStatus(TaggerSettleStatusEnum.PENDING.name());
        pipelineRunRefRepository.insert(runRef);
        // dispatch_state 终值由外层循环结束后统一收口（全成 ACCEPTED / 部分 PARTIAL / 全败按组内写入的
        // UNKNOWN 判定保留巡检）；组内失败仅落 UNKNOWN/FAILED + error 留证，供全败分支判定与排查
        // 账本置 DISPATCHED（仅写尝试态；无行插入 / 同版本已 SUCCESS 不降级，§8.1）
        for (DispatchGroupAssembler.GroupItem item : group.getItems()) {
            for (String clipNo : item.getClipNos()) {
                clipTagStatusRepository.upsertDispatched(clipNo, item.getTaggerId(), item.getVersion(),
                        result.getPipelineRunId());
            }
        }
        log.info("[TaggerDispatchService] 分组发起成功, pipelineId={}, runId={}, clipCount={}, batchId={}",
                group.getPipelineId(), result.getPipelineRunId(), clipNos.size(), batch.getId());
        return true;
    }

    // ============ 补扫作业单页发起（D-04 游标扫描单次发起 / D-06 发起前版本校验） ============

    /** 作业行单页发起结果：DISPATCHED 已发起；VERSION_SUPERSEDED 版本落后应批量终结；
     *  NOTHING_DISPATCHABLE 本页复核后无可发起项；CONFIG_REJECTED 配置不通过（tagger 下线/无 ACTIVE/未绑流水线） */
    public enum JobDispatchOutcome {
        DISPATCHED, VERSION_SUPERSEDED, NOTHING_DISPATCHABLE, CONFIG_REJECTED
    }

    /**
     * 补扫作业行单页发起（BACKFILL/RETAG/RETRY，D-04）：入参为本页已 CAS 认领到该作业行的缺口。
     * <ol>
     *   <li>配置校验：tagger ONLINE + 有 ACTIVE + 已绑定流水线（不通过整页释放回池，返回 CONFIG_REJECTED）</li>
     *   <li>发起前版本校验（D-06）：task.target_version 落后于当前 ACTIVE 即不发起，返回 VERSION_SUPERSEDED
     *       （调用方触发任务级批量终结）；不改写 target_version</li>
     *   <li>逐项复核（D-04）：已达成（achieved ≥ target_version）项跳过并消解缺口</li>
     *   <li>幂等批次 + 单流水线分组发起（声明版本 = task.target_version = 当前 ACTIVE，兼容 §6 发起防线）；
     *       任务不在此收尾（作业行多页续跑，终态由巡检判定）</li>
     * </ol>
     */
    @Transactional(rollbackFor = Exception.class)
    public JobDispatchOutcome dispatchJobPage(TaggerTaggingTaskDO task, List<TaggerClipTagGapDO> claimedGaps,
                                              int batchSeq) {
        Long taggerId = task.getTaggerId();
        TaggerDO tagger = taggerRepository.selectById(taggerId);
        if (tagger == null || !TaggerStatusEnum.ONLINE.name().equals(tagger.getStatus())
                || tagger.getPipelineId() == null) {
            releaseClaimed(claimedGaps, task.getId());
            log.warn("[TaggerDispatchService] 作业行配置不通过，整页释放, taskId={}, taggerId={}", task.getId(), taggerId);
            return JobDispatchOutcome.CONFIG_REJECTED;
        }
        TaggerVersionDO active = taggerVersionRepository.selectActiveByTaggerId(taggerId);
        if (active == null) {
            releaseClaimed(claimedGaps, task.getId());
            return JobDispatchOutcome.CONFIG_REJECTED;
        }
        // D-06 发起前版本校验：任务声明版本落后于当前 ACTIVE → 不发起，交由调用方批量终结
        if (TaggerVersionCompare.compare(task.getTargetVersion(), active.getVersion()) < 0) {
            log.warn("[TaggerDispatchService] 作业行版本落后于 ACTIVE，应批量终结, taskId={}, target={}, active={}",
                    task.getId(), task.getTargetVersion(), active.getVersion());
            return JobDispatchOutcome.VERSION_SUPERSEDED;
        }
        // D-04 逐项复核：已达标项跳过并消解缺口（入账已达标，按主键删本版本行）
        List<TaggerClipTagGapDO> dispatchable = new ArrayList<>(claimedGaps.size());
        for (TaggerClipTagGapDO gap : claimedGaps) {
            TaggerClipTagStatusDO st = clipTagStatusRepository.selectByClipNoAndTaggerId(gap.getClipNo(), taggerId);
            if (st != null && st.getAchievedVersion() != null
                    && TaggerVersionCompare.compare(st.getAchievedVersion(), task.getTargetVersion()) >= 0) {
                clipTagGapRepository.deleteById(gap.getId());
                continue;
            }
            dispatchable.add(gap);
        }
        if (dispatchable.isEmpty()) {
            return JobDispatchOutcome.NOTHING_DISPATCHABLE;
        }
        // 幂等批次（作业行每页一个新序号）
        String idempotencyKey = IdempotencyKeyBuilder.buildBatchKey(task.getTaskType(), task.getId(), batchSeq);
        TaggerDispatchBatchDO batch = getOrCreateBatch(task, dispatchable, idempotencyKey);
        if (batch == null) {
            return JobDispatchOutcome.DISPATCHED;
        }
        // 声明版本 = task.target_version（= 当前 ACTIVE，已通过版本校验），兼容 §6 发起防线
        Map<Long, String> versionByTagger = Map.of(taggerId, task.getTargetVersion());
        Map<Long, String> pipelineByTagger = Map.of(taggerId, tagger.getPipelineId());
        Map<Long, String> taggerKeyByTagger = Map.of(taggerId, tagger.getTaggerCode());
        List<DispatchGroupAssembler.PipelineGroup> groups = DispatchGroupAssembler.assemble(dispatchable,
                pipelineByTagger, versionByTagger);
        // 获取发送权（整个 batch 只调一次，多 pipeline group 共享）
        if (dispatchBatchRepository.markDispatchSending(batch.getId()) == 0) {
            log.warn("[TaggerDispatchService] 作业行批次未取得发送权，跳过重复发起, batchId={}", batch.getId());
            return JobDispatchOutcome.DISPATCHED;
        }
        int succeeded = 0;
        for (DispatchGroupAssembler.PipelineGroup group : groups) {
            if (dispatchGroup(task, batch, group, taggerKeyByTagger)) {
                succeeded++;
            }
        }
        if (succeeded == groups.size()) {
            dispatchBatchRepository.updateStatus(batch.getId(), TaggerDispatchBatchStatusEnum.BUILDING.name(),
                    TaggerDispatchBatchStatusEnum.DISPATCHED.name());
            dispatchBatchRepository.markDispatchState(batch.getId(), TaggerDispatchStateEnum.ACCEPTED.name(), null);
        } else if (succeeded == 0) {
            TaggerDispatchBatchDO latest = dispatchBatchRepository.selectById(batch.getId());
            if (latest != null && TaggerDispatchStateEnum.UNKNOWN.name().equals(latest.getDispatchState())) {
                log.error("[TaggerDispatchService] 作业行发起受理未知，等待异常巡检, taskId={}, batchId={}",
                        task.getId(), batch.getId());
                return JobDispatchOutcome.DISPATCHED;
            }
            dispatchBatchRepository.updateStatus(batch.getId(), TaggerDispatchBatchStatusEnum.BUILDING.name(),
                    TaggerDispatchBatchStatusEnum.FAILED.name());
            // 发起失败保留为 FAILED gap（归属不变，随任务终态释放；真实执行失败不进本页重发）
            for (TaggerClipTagGapDO gap : dispatchable) {
                clipTagGapRepository.markFailedById(gap.getId());
            }
            log.error("[TaggerDispatchService] 作业行整页发起失败，缺口保留 FAILED, taskId={}, batchId={}",
                    task.getId(), batch.getId());
        } else {
            dispatchBatchRepository.updateStatus(batch.getId(), TaggerDispatchBatchStatusEnum.BUILDING.name(),
                    TaggerDispatchBatchStatusEnum.DISPATCHED.name());
            // 显式收口 partial 态（与 dispatchClosedTask 同口径）
            dispatchBatchRepository.markDispatchState(batch.getId(), TaggerDispatchStateEnum.PARTIAL.name(),
                    "部分分组发起失败: 成功 " + succeeded + "/" + groups.size());
            log.error("[TaggerDispatchService] 作业行部分分组发起失败, taskId={}, batchId={}, 成功 {}/{}",
                    task.getId(), batch.getId(), succeeded, groups.size());
        }
        return JobDispatchOutcome.DISPATCHED;
    }

    /**
     * MANUAL RETRY 人工重试发起（跨 tagger 单任务，一次性放一起跑）：与 REALTIME 关窗发起同链路——
     * 逐 tagger 配置校验（不通过释放回池）→ 幂等批次 → 按 pipeline 分组发起（{@link DispatchGroupAssembler}
     * 多 tagger 装配）→ 批次收态。与关窗流程的差异：无窗口锁与 READY 关窗（人工入口已前置滞留谓词 CAS 认领），
     * task 为跨 tagger 作业行（tagger_id / target_version 均 NULL），发起以各 tagger 当前 ACTIVE 版本拼报文
     * （D-06 同源，gap.target_version 只读不改写）。
     * 整页发起失败就地收尾任务终态（同 REALTIME 关窗口径，缺口保留 task_id 随终态可再认领）；
     * 返回 DISPATCHED 表示批次流程已走完，仅校验后无可发起项返回 CONFIG_REJECTED（交调用方 tryComplete）。
     */
    @Transactional(rollbackFor = Exception.class)
    public JobDispatchOutcome dispatchManualRetryTask(TaggerTaggingTaskDO task, List<TaggerClipTagGapDO> claimedGaps) {
        // 1. 逐 tagger 配置校验：不通过的缺口释放回池（人工入口已前置校验，此为防御性兜底）
        ValidatedConfig validated = validateAndAlign(claimedGaps);
        Map<Long, String> activeVersionByTagger = validated.activeVersionByTagger();
        List<TaggerClipTagGapDO> dispatchable = claimedGaps.stream()
                .filter(g -> activeVersionByTagger.containsKey(g.getTaggerId()))
                .collect(Collectors.toList());
        if (dispatchable.isEmpty()) {
            log.warn("[TaggerDispatchService] MANUAL RETRY 校验后无可发起缺口, taskId={}, released={}",
                    task.getId(), claimedGaps.size());
            return JobDispatchOutcome.CONFIG_REJECTED;
        }
        // 2. 幂等批次落库（单页直接发起，序号固定 1；同任务重放不产生重复 run）
        String idempotencyKey = IdempotencyKeyBuilder.buildBatchKey(task.getTaskType(), task.getId(), 1);
        TaggerDispatchBatchDO batch = getOrCreateBatch(task, dispatchable, idempotencyKey);
        if (batch == null) {
            return JobDispatchOutcome.DISPATCHED;
        }
        // 3. 按 pipeline 分组发起（组结构稳定，重试可复现）
        List<DispatchGroupAssembler.PipelineGroup> groups = DispatchGroupAssembler.assemble(dispatchable,
                validated.pipelineIdByTagger(), activeVersionByTagger);
        // 发送权整个 batch 只调一次，多 pipeline group 共享
        if (dispatchBatchRepository.markDispatchSending(batch.getId()) == 0) {
            log.warn("[TaggerDispatchService] MANUAL RETRY 批次未取得发送权，跳过重复发起, batchId={}", batch.getId());
            return JobDispatchOutcome.DISPATCHED;
        }
        int succeeded = 0;
        for (DispatchGroupAssembler.PipelineGroup group : groups) {
            if (dispatchGroup(task, batch, group, validated.taggerKeyByTagger())) {
                succeeded++;
            }
        }
        // 4. 批次收态（同 REALTIME 关窗发起口径）
        if (succeeded == groups.size()) {
            dispatchBatchRepository.updateStatus(batch.getId(), TaggerDispatchBatchStatusEnum.BUILDING.name(),
                    TaggerDispatchBatchStatusEnum.DISPATCHED.name());
            dispatchBatchRepository.markDispatchState(batch.getId(), TaggerDispatchStateEnum.ACCEPTED.name(), null);
        } else if (succeeded == 0) {
            TaggerDispatchBatchDO latestBatch = dispatchBatchRepository.selectById(batch.getId());
            if (latestBatch != null && TaggerDispatchStateEnum.UNKNOWN.name().equals(latestBatch.getDispatchState())) {
                log.error("[TaggerDispatchService] MANUAL RETRY 发起受理未知，保留 RUNNING 等待异常巡检, "
                        + "taskId={}, batchId={}", task.getId(), batch.getId());
                return JobDispatchOutcome.DISPATCHED;
            }
            dispatchBatchRepository.updateStatus(batch.getId(), TaggerDispatchBatchStatusEnum.BUILDING.name(),
                    TaggerDispatchBatchStatusEnum.FAILED.name());
            for (TaggerClipTagGapDO gap : dispatchable) {
                clipTagGapRepository.markFailedById(gap.getId());
            }
            taggingTaskRepository.finish(task.getId(), TaggerTaskStatusEnum.RUNNING.name(),
                    TaggerTaskStatusEnum.COMPLETED_WITH_ERRORS.name());
            log.error("[TaggerDispatchService] MANUAL RETRY 全部分组发起失败，任务已收尾，缺口保留 FAILED, "
                    + "taskId={}, batchId={}", task.getId(), batch.getId());
        } else {
            dispatchBatchRepository.updateStatus(batch.getId(), TaggerDispatchBatchStatusEnum.BUILDING.name(),
                    TaggerDispatchBatchStatusEnum.DISPATCHED.name());
            // 显式收口 partial 态：组内失败写入的 UNKNOWN/FAILED 只是中间留证，最终态由外层统一判定，
            // 避免终值随分组顺序漂移（partial 批次已有 run_ref，发起异常巡检不会误收尾）
            dispatchBatchRepository.markDispatchState(batch.getId(), TaggerDispatchStateEnum.PARTIAL.name(),
                    "部分分组发起失败: 成功 " + succeeded + "/" + groups.size());
            log.error("[TaggerDispatchService] MANUAL RETRY 部分分组发起失败, taskId={}, batchId={}, 成功 {}/{}",
                    task.getId(), batch.getId(), succeeded, groups.size());
        }
        return JobDispatchOutcome.DISPATCHED;
    }

    private void releaseClaimed(List<TaggerClipTagGapDO> gaps, Long taskId) {
        for (TaggerClipTagGapDO gap : gaps) {
            clipTagGapRepository.release(gap.getClipNo(), gap.getTaggerId(), taskId);
        }
    }

    private static String abbreviate(String value) {
        if (value == null) {
            return "未知发起异常";
        }
        return value.length() <= 512 ? value : value.substring(0, 512);
    }
}
