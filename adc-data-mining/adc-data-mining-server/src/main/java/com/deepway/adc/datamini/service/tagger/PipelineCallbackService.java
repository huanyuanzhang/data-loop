package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.enums.TaggerDispatchBatchStatusEnum;
import com.deepway.adc.datamini.enums.TaggerErrorCodeEnum;
import com.deepway.adc.datamini.enums.TaggerExecStatusEnum;
import com.deepway.adc.datamini.enums.TaggerRunStatusEnum;
import com.deepway.adc.datamini.enums.TaggerSettleStatusEnum;
import com.deepway.adc.datamini.enums.TaggerTaskStatusEnum;
import com.deepway.adc.datamini.enums.TaggerTaskTypeEnum;
import com.deepway.adc.datamini.enums.TaggerTriggerModeEnum;
import com.deepway.adc.datamini.enums.TaggerTriggerTypeEnum;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagGapDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagHistoryDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagStatusDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDispatchBatchDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerPipelineRunRefDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerTaggingTaskDO;
import com.deepway.adc.datamini.repository.TaggerRepository;
import com.deepway.adc.datamini.framework.util.JsonUtils;
import com.deepway.adc.datamini.mq.message.PipelineCallbackMessage;
import com.deepway.adc.datamini.repository.TaggerClipTagGapRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagStatusRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagHistoryRepository;
import com.deepway.adc.datamini.repository.TaggerDispatchBatchRepository;
import com.deepway.adc.datamini.repository.TaggerPipelineRunRefRepository;
import com.deepway.adc.datamini.repository.TaggerTaggingTaskRepository;
import com.deepway.adc.datamini.service.support.TaggerVersionCompare;
import com.fasterxml.jackson.core.type.TypeReference;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * 平台回调入账服务（设计文档 §8.2、§6 防线②、§3.3 收敛规则、§3.4 错误码分类，模块 E）
 * <p>
 * 单条回调入账（与账本写入同事务，缺口消解在同一事务内）：
 * <ol>
 *   <li>定位 run_ref（非本系统发起的 run：告警忽略）</li>
 *   <li>results[].tagger（tagger_code）→ tagger 定位（未登记的 code：告警留人工），
 *       并核对回调 pipeline 与 tagger 当前绑定（改绑/解绑：告警仍入账留证，实际执行
 *       pipeline 照实落 history；发起事实由 run_ref 佐证）</li>
 *   <li>幂等查重：(run, clip, tagger, attempt) 已入账则忽略</li>
 *   <li>版本核对（§6 防线②）：平台回报 results[].tagger_version（实际运行版本），与发起声明版本
 *       强核对，不一致/缺失按不一致处理，不入账 SUCCESS 记 FAILED(VERSION_MISMATCH) + P1 告警</li>
 *   <li>错误码分类：ALREADY_TAGGED 实际版本达标 / 空 Session（未处理任何 Clip）→ 视同覆盖
 *       （入账 SUCCESS + 缺口删行）；其余失败 → 保留缺口记 FAILED（P0 无自动重试）</li>
 *   <li>账本：history 照实追加 + status 双维度收敛（方案 D：A 组达成态单调前进 +
 *       B 组尝试态按 §3.3 收敛规则更新，防乱序回调）</li>
 *   <li>run 收齐结算：入账数 ≥ run.clip_count → run/batch SETTLED → 实例收尾清点</li>
 * </ol>
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class PipelineCallbackService {

    private final TaggerPipelineRunRefRepository pipelineRunRefRepository;
    private final TaggerRepository taggerRepository;
    private final TaggerClipTagHistoryRepository clipTagHistoryRepository;
    private final TaggerClipTagStatusRepository clipTagStatusRepository;
    private final TaggerClipTagGapRepository clipTagGapRepository;
    private final TaggerDispatchBatchRepository dispatchBatchRepository;
    private final TaggerTaggingTaskRepository taggingTaskRepository;
    private final TaggerJobLifecycleService jobLifecycleService;

    /**
     * 回调消息处理入口。消费者跨 Bean 调用此方法，使一条消息的账本、状态、缺口与结算在同一事务内提交。
     */
    @Transactional(rollbackFor = Exception.class)
    public boolean handleCallback(PipelineCallbackMessage message) {
        if (pipelineRunRefRepository.selectByRun(message.getPipelineId(), message.getPipelineRunId()) == null) {
            return false;
        }
        settleOneResult(message);
        return true;
    }

    /**
     * 超时兜底结算（§5.3，巡检判定回调丢失后调用；无实际执行事实，不写 history）
     * <p>
     * CAS run → TIMEOUT（已收齐结算则跳过）→ 在途 status 尝试态置 FAILED、attempt_error_code
     * 记 TIMEOUT → 名下在途缺口统一失败落域：释放执行权（task_id → NULL、保留 last_task_id）并直接
     * 置 FAILED（超时只是一类失败原因，交由统一失败重跑 RETRY 调度轮按 FAILED 域承接）→ run/batch SETTLED
     * → 实例收尾清点。
     */
    @Transactional(rollbackFor = Exception.class)
    public void settleTimeoutRun(TaggerPipelineRunRefDO runRef) {
        int updated = pipelineRunRefRepository.updateRunStatus(runRef.getId(), TaggerRunStatusEnum.TIMEOUT.name(),
                LocalDateTime.now());
        if (updated == 0) {
            // 回调已先收齐结算（SETTLED），无需兜底
            return;
        }
        // 先取在途行（置 FAILED 后查不到了）
        List<TaggerClipTagStatusDO> inFlightRows = clipTagStatusRepository
                .selectByRunIdAndDispatched(runRef.getPipelineRunId());
        clipTagStatusRepository.updateToFailedByRunId(runRef.getPipelineRunId(), TaggerExecStatusEnum.TIMEOUT.name());
        for (TaggerClipTagStatusDO inFlight : inFlightRows) {
            // 释放 + 置 FAILED 一条 UPDATE：由统一失败重跑（RETRY 调度轮）按 FAILED 域承接
            clipTagGapRepository.markFailedByEntity(inFlight.getClipNo(), inFlight.getTaggerId());
        }
        pipelineRunRefRepository.markSettled(runRef.getId());
        log.error("[PipelineCallbackService] P1 告警: run 超时兜底结算, runId={}, pipelineId={}, batchId={}",
                runRef.getPipelineRunId(), runRef.getPipelineId(), runRef.getBatchId());
        settleBatchAndTaskIfComplete(runRef);
    }

    /**
     * 巡检结算入口（§5.3，平台无 run 反查契约，是否结束只看本地回调事实）：
     * 本 run 全部 clip 的结果已回调收齐（都执行完）→ 正常收齐结算（run 保持发起结果 SUCCESS）；
     * 仍有 clip 未回调（回调丢失）→ 走 {@link #settleTimeoutRun} 超时兜底。
     * <p>
     * 收齐判定与结算 CAS 同事务，与回调路径先到先生效，不重复处理。
     */
    @Transactional(rollbackFor = Exception.class)
    public void settleRunByPatrol(TaggerPipelineRunRefDO runRef) {
        if (settleIfComplete(runRef)) {
            return;
        }
        settleTimeoutRun(runRef);
    }

    /**
     * 手动发起的打标回调入账（不经 tagger 管理平台、直接在流水线平台手动发起的 run）：
     * run_ref 未登记且已超 pending_event 等待窗口时由重放路由调用。
     * 入账前事务内双检 run_ref：等待窗口边界处发起事务可能延迟提交，若已登记则改走正常链路——
     * 两条链路共用幂等键 (pipelineRunId, clipNo, taggerId)，手动先行入账会占掉正常回调的幂等槽，
     * 导致该 run 的 history 计数永远达不到 clipCount、run/batch 只能等巡检超时兜底。
     * 仅入账成功结果（ALREADY_TAGGED / EMPTY_SESSION 视同成功），失败结果不入账；
     * pipeline 与 tagger 当前绑定不一致仍入账（手动可由任意 pipeline 执行，仅告警留证；
     * 与正常链路 fail-closed 不同）；
     * 无 run_ref 发起事实，不 markCallbackReceived、不 settleIfComplete，
     * 缺口消解走 manual 变体（仅 CLOSE，不 MARK_FAILED）。
     * <p>
     * 同版本在途冲突丢弃（规则 1）+ 版本无信息增益丢弃（规则 2，即 shouldAdvanceAchieved
     * 单调前进语义的前置守卫），其余接受入账。
     *
     * @return true = 已处理完毕（重放路由 markDone 终结）；
     *         false = 存在未登记 tagger_code，整条留人工（人工登记后授权重放，幂等键防双计）
     */
    @Transactional(rollbackFor = Exception.class)
    public boolean settleManualResult(PipelineCallbackMessage msg) {
        // 双检：run_ref 已登记（发起事务晚于等待窗口判定提交）→ 转正常链路，保证 run 收齐结算不被幂等槽占用破坏
        if (pipelineRunRefRepository.selectByRun(msg.getPipelineId(), msg.getPipelineRunId()) != null) {
            log.info("[PipelineCallbackService] 手动入账双检发现 run_ref 已登记，转正常链路入账, pipelineId={}, runId={}",
                    msg.getPipelineId(), msg.getPipelineRunId());
            settleOneResult(msg);
            return true;
        }
        List<PipelineCallbackMessage.TaggerResult> results = msg.getResults();
        if (results == null || results.isEmpty()) {
            results = buildItemFailedResults(msg);
        }
        if (results.isEmpty()) {
            // 兜底结果全为失败（或无兜底主体），失败不入账 → 无事可做，终结
            log.info("[PipelineCallbackService] 手动回调无 results 可入账, pipelineId={}, runId={}, clipNo={}",
                    msg.getPipelineId(), msg.getPipelineRunId(), msg.getClipNo());
            return true;
        }
        boolean hasUnregistered = false;
        for (PipelineCallbackMessage.TaggerResult result : results) {
            // 前置校验：未登记 tagger_code 无法定位入账主体（与正常链路"跳过继续"不同：
            // 手动无 run_ref 佐证，宁留人工），整条按 false 返回交由重放路由隔离
            TaggerDO tagger = taggerRepository.selectByCode(result.getTagger());
            if (tagger == null) {
                log.error("[PipelineCallbackService] P1 告警: 手动回调 tagger_code 未登记，整条留人工, "
                                + "pipelineId={}, runId={}, clipNo={}, taggerCode={}",
                        msg.getPipelineId(), msg.getPipelineRunId(), msg.getClipNo(), result.getTagger());
                hasUnregistered = true;
                continue;
            }
            // pipeline 归属校验（放宽）：手动发起可能由非当前绑定 pipeline 执行（人工在其他流水线跑该 tagger），
            // 结果仍可信、照常入账；仅告警留证，实际执行 pipeline 照实落 history（版本单调守卫规则 1/2 兜底过期结果）。
            // 正常链路（settleTaggerResult）同为放行仅告警：两侧均有发起/佐证事实，版本单调守卫兜底过期结果
            if (tagger.getPipelineId() == null || !msg.getPipelineId().equals(tagger.getPipelineId())) {
                log.warn("[PipelineCallbackService] 手动回调 pipeline 与 tagger 当前绑定不一致（仍入账留证）, "
                                + "pipelineId={}, boundPipelineId={}, clipNo={}, taggerCode={}", msg.getPipelineId(),
                        tagger.getPipelineId(), msg.getClipNo(), result.getTagger());
            }
            // 幂等查重（重放 / 授权重放双计防护）
            if (clipTagHistoryRepository.countByIdempotency(msg.getPipelineRunId(), msg.getClipNo(),
                    tagger.getId()) > 0) {
                log.info("[PipelineCallbackService] 手动回调重复忽略, runId={}, clipNo={}, taggerId={}",
                        msg.getPipelineRunId(), msg.getClipNo(), tagger.getId());
                continue;
            }
            settleManualOneResult(msg, tagger, result);
        }
        return !hasUnregistered;
    }

    /**
     * 手动回调单结果筛选 + 入账：成功（或视同成功）走规则判定入账，失败结果不入账（仅记日志）
     */
    private void settleManualOneResult(PipelineCallbackMessage msg, TaggerDO tagger,
                                       PipelineCallbackMessage.TaggerResult result) {
        // 结果筛选（核心差异：失败不入账）；版本口径：实际运行版本优先，缺失回退发起报文回带的 inputs 版本
        String actualVersion = trimToNull(result.getTaggerVersion());
        String declaredVersion = resolveDeclaredVersionFromInputs(msg, result.getTagger());
        Outcome outcome;
        if (isPlatformSuccess(result.getStatus())) {
            outcome = buildManualSuccessOutcome(result, actualVersion, declaredVersion, null);
        } else {
            TaggerErrorCodeEnum errorCode = resolveErrorCode(result.getError());
            if (errorCode == TaggerErrorCodeEnum.ALREADY_TAGGED || errorCode == TaggerErrorCodeEnum.EMPTY_SESSION) {
                // 视同成功（errorCode 留证语义保留）
                outcome = buildManualSuccessOutcome(result, actualVersion, declaredVersion, errorCode);
            } else {
                // 其余失败 → 不入账（不写 history、不更新 status）
                log.info("[PipelineCallbackService] 手动回调失败结果不入账, runId={}, clipNo={}, tagger={}, "
                                + "status={}, error={}", msg.getPipelineRunId(), msg.getClipNo(), result.getTagger(),
                        result.getStatus(), result.getError());
                return;
            }
        }
        if (outcome == null) {
            // 版本全缺失（无实际版本且无 inputs 声明版本）→ 跳过
            return;
        }
        settleManualAccepted(msg, tagger, result, declaredVersion, actualVersion, outcome);
    }

    /**
     * 手动成功结论构造（平台报成功 / ALREADY_TAGGED / EMPTY_SESSION 视同成功共用）：
     * 手动无 run_ref 声明版本可强核对（§6 防线②不适用），版本全缺失时返回 null（跳过）
     */
    private static Outcome buildManualSuccessOutcome(PipelineCallbackMessage.TaggerResult result,
                                                     String actualVersion, String declaredVersion,
                                                     TaggerErrorCodeEnum treatAsSuccessErrorCode) {
        if (actualVersion == null && declaredVersion == null) {
            log.warn("[PipelineCallbackService] 手动回调成功但版本全缺失（无实际版本且无 inputs 声明版本），跳过, "
                            + "tagger={}, clipNo={}", result.getTagger(), result.getClipNo());
            return null;
        }
        String coveredVersion = actualVersion != null ? actualVersion : declaredVersion;
        if (treatAsSuccessErrorCode == null) {
            return new Outcome(TaggerExecStatusEnum.SUCCESS, null, null, coveredVersion);
        }
        return new Outcome(TaggerExecStatusEnum.SUCCESS, treatAsSuccessErrorCode.name(), result.getError(),
                coveredVersion);
    }

    /**
     * 手动结果接受路径：规则判定（锁行后内存判定）→ history 照实追加（BACKFILL/MANUAL）→
     * status 双维度收敛 → 缺口消解 manual 变体（仅 CLOSE）
     */
    private void settleManualAccepted(PipelineCallbackMessage msg, TaggerDO tagger,
                                      PipelineCallbackMessage.TaggerResult result,
                                      String declaredVersion, String actualVersion, Outcome outcome) {
        Long taggerId = tagger.getId();
        String callbackVersion = outcome.coveredVersion();
        TaggerClipTagStatusDO current = clipTagStatusRepository
                .selectByClipNoAndTaggerIdForUpdate(msg.getClipNo(), taggerId);
        // 规则 1：同版本在途冲突丢弃（tagger 管理中已有同版本正在执行，保守取舍防并发双打）
        if (current != null && TaggerExecStatusEnum.DISPATCHED.name().equals(current.getAttemptStatus())
                && TaggerVersionCompare.compare(current.getAttemptVersion(), callbackVersion) == 0) {
            log.info("[PipelineCallbackService] 手动回调同版本在途冲突丢弃, runId={}, clipNo={}, taggerId={}, "
                    + "version={}", msg.getPipelineRunId(), msg.getClipNo(), taggerId, callbackVersion);
            return;
        }
        // 规则 2：无信息增益丢弃（已有达成版本且回调版本 ≤ 达成版本）
        if (current != null && current.getAchievedVersion() != null
                && TaggerVersionCompare.compare(callbackVersion, current.getAchievedVersion()) <= 0) {
            log.info("[PipelineCallbackService] 手动回调版本无信息增益丢弃, runId={}, clipNo={}, taggerId={}, "
                            + "version={}, achievedVersion={}", msg.getPipelineRunId(), msg.getClipNo(), taggerId,
                    callbackVersion, current.getAchievedVersion());
            return;
        }
        // 规则 3：接受 → history 照实追加（BACKFILL/MANUAL 表达"手动补漏"，无本系统发起事实）
        TaggerClipTagHistoryDO history = buildManualHistory(msg, tagger, result, declaredVersion, actualVersion,
                outcome);
        clipTagHistoryRepository.insert(history);
        // status 双维度收敛（A 组 advanceAchieved 推进 + B 组 shouldConverge 判定收敛，复用现有链路）
        TaggerClipTagStatusDO status = convergeStatus(msg, outcome, history);
        // 缺口消解 manual 变体：仅 CLOSE（手动从未承接缺口，失败也不记到缺口上）
        resolveGapCloseOnly(msg.getClipNo(), taggerId, status);
    }

    /**
     * 缺口消解 manual 变体：仅 CLOSE（achieved ≥ target 删行），显式绕开 MARK_FAILED 分支
     * （手动从未承接缺口，失败也不记到缺口上）
     */
    private void resolveGapCloseOnly(String clipNo, Long taggerId, TaggerClipTagStatusDO status) {
        if (status == null || status.getAchievedVersion() == null) {
            return;
        }
        List<TaggerClipTagGapDO> gaps = clipTagGapRepository.selectByClipNoAndTaggerId(clipNo, taggerId);
        for (TaggerClipTagGapDO gap : gaps) {
            if (decideGap(gap.getTargetVersion(), status.getAchievedVersion(), null) == GapResolution.CLOSE) {
                clipTagGapRepository.deleteById(gap.getId());
            }
        }
    }

    /**
     * 发起报文回带的 inputs.taggers 中按 taggerKey 定位声明版本（手动回调版本回退取值来源）
     */
    private static String resolveDeclaredVersionFromInputs(PipelineCallbackMessage msg, String taggerKey) {
        if (msg.getInputs() == null || msg.getInputs().getTaggers() == null) {
            return null;
        }
        for (PipelineCallbackMessage.TaggerInput tagger : msg.getInputs().getTaggers()) {
            if (taggerKey != null && taggerKey.equals(tagger.getTaggerKey())) {
                return trimToNull(tagger.getVersion());
            }
        }
        return null;
    }

    /**
     * 手动结果 history 构造：trigger_type = BACKFILL、trigger_mode = MANUAL（复用现有枚举组合
     * 表达"手动补漏"），batchId / sourceTaskId / dispatchedAt = null（无本系统发起事实）；
     * taggerVersion（声明版本）= 回退取到的 inputs 版本，actualCodeVersion = 平台实际版本
     */
    private static TaggerClipTagHistoryDO buildManualHistory(PipelineCallbackMessage msg, TaggerDO tagger,
                                                             PipelineCallbackMessage.TaggerResult result,
                                                             String declaredVersion, String actualVersion,
                                                             Outcome outcome) {
        TaggerClipTagHistoryDO history = new TaggerClipTagHistoryDO();
        history.setClipNo(msg.getClipNo());
        history.setTaggerId(tagger.getId());
        history.setTaggerVersion(declaredVersion);
        history.setPipelineId(msg.getPipelineId());
        // 平台回传的 tagger_code 原样留证
        history.setTaggerCode(result.getTagger());
        history.setPipelineRunId(msg.getPipelineRunId());
        history.setActualCodeVersion(actualVersion);
        history.setTriggerType(TaggerTriggerTypeEnum.BACKFILL.name());
        history.setTriggerMode(TaggerTriggerModeEnum.MANUAL.name());
        history.setBatchId(null);
        history.setSourceTaskId(null);
        history.setExecStatus(outcome.execStatus().name());
        history.setErrorCode(outcome.errorCode());
        history.setErrorMessage(outcome.errorMessage());
        history.setDispatchedAt(null);
        history.setStartedAt(msg.getStartedAt());
        history.setFinishedAt(msg.getFinishedAt());
        if (msg.getStartedAt() != null && msg.getFinishedAt() != null) {
            history.setDurationMs(ChronoUnit.MILLIS.between(msg.getStartedAt(), msg.getFinishedAt()));
        }
        return history;
    }

    /**
     * 单条回调入账（一条消息 = 一个 clip 的逐 tagger 结果，§8.2）：
     * 逐条展开 results[] 为 (clip, tagger) 入账，全部完成后 run 收齐结算；
     * item 级失败（status=FAILED，outputs 为空无 results）按发起回带 inputs.taggers
     * 构造失败结果走统一入账链路，保证缺口保留 FAILED 且 run 收齐判定不受影响。
     * <p>
     * 迟到回调支持（D-01 / §11.1）：run 已被超时结算（TIMEOUT + SETTLED）后到达的回调，
     * 仍走正常入账链路（写 history、收敛 status、消解 gap），修正超时状态，但不再重新结算 run。
     */
    private void settleOneResult(PipelineCallbackMessage msg) {
        // 1. 定位 run（回调先于发起落库到达的乱序场景：找不到即忽略，平台不会回调未发起的 run）
        TaggerPipelineRunRefDO runRef = pipelineRunRefRepository.selectByRun(msg.getPipelineId(), msg.getPipelineRunId());
        if (runRef == null) {
            log.warn("[PipelineCallbackService] 回调无对应 run 记录，忽略, pipelineId={}, runId={}, clipNo={}",
                    msg.getPipelineId(), msg.getPipelineRunId(), msg.getClipNo());
            return;
        }
        // run 已完成防护：允许超时结算后的迟到回调修正状态，其余终态拒绝
        boolean lateCallback = false;
        if (isRunFinished(runRef)) {
            if (isTimeoutSettled(runRef)) {
                lateCallback = true;
                log.info("[PipelineCallbackService] 迟到回调（run 已超时结算），继续入账修正状态, "
                                + "pipelineId={}, runId={}, clipNo={}",
                        msg.getPipelineId(), msg.getPipelineRunId(), msg.getClipNo());
            } else {
                log.warn("[PipelineCallbackService] run 已完成，忽略回调, pipelineId={}, runId={}, clipNo={}, "
                                + "finishedAt={}, settleStatus={}",
                        msg.getPipelineId(), msg.getPipelineRunId(), msg.getClipNo(),
                        runRef.getFinishedAt(), runRef.getSettleStatus());
                return;
            }
        }
        if (!lateCallback) {
            pipelineRunRefRepository.markCallbackReceived(runRef.getId());
        }
        // 2. 逐 tagger 结果入账（幂等键挡重复投递/重放；单条未登记不影响其余结果）
        List<PipelineCallbackMessage.TaggerResult> results = msg.getResults();
        if (results == null || results.isEmpty()) {
            results = buildItemFailedResults(msg);
            if (results.isEmpty()) {
                log.error("[PipelineCallbackService] P1 告警: item 失败回调无 results 且 inputs.taggers 缺失，"
                                + "无法定位入账主体, pipelineId={}, runId={}, clipNo={}",
                        msg.getPipelineId(), msg.getPipelineRunId(), msg.getClipNo());
            }
        }
        for (PipelineCallbackMessage.TaggerResult result : results) {
            settleTaggerResult(msg, runRef, result);
        }
        // 3. 迟到回调不重新结算 run（已 SETTLED）；仅正常回调走收齐结算 + 实例收尾清点
        if (!lateCallback) {
            settleIfComplete(runRef);
        }
    }

    /**
     * item 级失败兜底构造（纯逻辑便于单测）：
     * status=FAILED 且 outputs 为空（无逐 tagger 明细）时，按发起报文回带的 inputs.taggers
     * 构造逐 tagger 失败结果（status 非 SUCCEEDED/SUCCESS 即按失败入账，fail-closed；
     * 平台 error_message 为运行时堆栈，暂不使用，错误详情归 OTHER）
     */
    static List<PipelineCallbackMessage.TaggerResult> buildItemFailedResults(PipelineCallbackMessage msg) {
        List<PipelineCallbackMessage.TaggerResult> failed = new ArrayList<>();
        if (msg.getInputs() == null || msg.getInputs().getTaggers() == null) {
            return failed;
        }
        for (PipelineCallbackMessage.TaggerInput tagger : msg.getInputs().getTaggers()) {
            PipelineCallbackMessage.TaggerResult result = new PipelineCallbackMessage.TaggerResult();
            result.setTagger(tagger.getTaggerKey());
            result.setStatus("failed");
            result.setError("failed，outputs 为空");
            failed.add(result);
        }
        return failed;
    }

    /**
     * 单个 (clip, tagger) 结果入账 = 幂等查重 + 一次账本追加 + 一次收敛判定
     */
    private void settleTaggerResult(PipelineCallbackMessage msg, TaggerPipelineRunRefDO runRef,
                                    PipelineCallbackMessage.TaggerResult result) {
        // tagger_code → tagger（未登记的 tagger_code：无法定位入账主体，告警留人工）
        TaggerDO tagger = taggerRepository.selectByCode(result.getTagger());
        if (tagger == null) {
            log.error("[PipelineCallbackService] P1 告警: 回调 tagger_code 未登记, pipelineId={}, runId={}, "
                            + "clipNo={}, taggerCode={}", msg.getPipelineId(), msg.getPipelineRunId(),
                    msg.getClipNo(), result.getTagger());
            return;
        }
        Long taggerId = tagger.getId();
        // pipeline 归属校验（放宽，与手动链路一致）：入口已凭 run_ref 佐证本系统确向该 pipeline 发起，
        // 改绑/解绑属发起后的绑定变更，实际执行结果仍可信照常入账，实际执行 pipeline 照实落 history 留证。
        // 若拒收会导致该 run history 永不收齐 → 巡检超时兜底记 TIMEOUT 并另起 RETRY 重打，故仅告警不入阻
        if (tagger.getPipelineId() == null || !msg.getPipelineId().equals(tagger.getPipelineId())) {
            log.warn("[PipelineCallbackService] 回调 pipeline 与 tagger 当前绑定不一致（改绑/解绑，仍入账留证）, "
                            + "pipelineId={}, boundPipelineId={}, clipNo={}, taggerCode={}", msg.getPipelineId(),
                    tagger.getPipelineId(), msg.getClipNo(), result.getTagger());
        }
        // 幂等查重（重复投递 / 重放）
        if (clipTagHistoryRepository.countByIdempotency(msg.getPipelineRunId(), msg.getClipNo(), taggerId) > 0) {
            log.info("[PipelineCallbackService] 重复回调忽略, runId={}, clipNo={}, taggerId={}",
                    msg.getPipelineRunId(), msg.getClipNo(), taggerId);
            return;
        }
        // 版本核对（§6 防线②）+ 错误码分类 → 入账结论
        String declaredVersion = parseDeclaredVersion(runRef, taggerId);
        String actualVersion = trimToNull(result.getTaggerVersion());
        Outcome outcome = classify(result, declaredVersion);
        // 账本入账：history 照实追加
        TaggerClipTagHistoryDO history = buildHistory(msg, runRef, taggerId, result.getTagger(), declaredVersion,
                actualVersion, outcome);
        clipTagHistoryRepository.insert(history);
        // status 双维度收敛（方案 D：A 组达成态 + B 组尝试态，§3.3）
        TaggerClipTagStatusDO status = convergeStatus(msg, outcome, history);
        // 缺口消解 / 失败保留（§4.4 生命周期，达标判定同源读达成态，§5.4 收益 4；按版本行逐行判定，D-06）
        resolveGap(msg.getClipNo(), taggerId, status, resolveVersion(history));
    }

    /** 本次入账的尝试版本口径（与 convergeStatus 同源）：实际运行版本优先，缺失回退声明版本 */
    private static String resolveVersion(TaggerClipTagHistoryDO history) {
        return history.getActualCodeVersion() != null ? history.getActualCodeVersion() : history.getTaggerVersion();
    }

    /**
     * 结果归类（纯逻辑便于单测）：
     * results[].status 报成功 → §6 防线②强核对 actual（results[].tagger_version，实际运行版本）
     * vs declared（发起声明版本），一致才入账 SUCCESS；不一致/缺失按不一致处理（fail-closed），
     * 记 FAILED(VERSION_MISMATCH) + P1 告警，缺口保留人工消化；
     * 报失败 → 错误码分类（ALREADY_TAGGED 视同覆盖 SUCCESS，达标版本按平台回报实际版本核对、
     * 缺失回退声明版本，消解阶段再精确核对；空 Session（未处理任何 Clip）视同成功，
     * error 原文留证，版本口径同已打标；其余保留失败）。
     */
    static Outcome classify(PipelineCallbackMessage.TaggerResult result, String declaredVersion) {
        if (isPlatformSuccess(result.getStatus())) {
            String actualVersion = trimToNull(result.getTaggerVersion());
            if (declaredVersion == null || actualVersion == null
                    || TaggerVersionCompare.compare(actualVersion, declaredVersion.trim()) != 0) {
                log.error("[PipelineCallbackService] P1 告警: 版本核对不一致（§6 防线②），不入账 SUCCESS, "
                                + "tagger={}, clipNo={}, declared={}, actual={}", result.getTagger(),
                        result.getClipNo(), declaredVersion, result.getTaggerVersion());
                return new Outcome(TaggerExecStatusEnum.FAILED, TaggerErrorCodeEnum.VERSION_MISMATCH.name(),
                        "声明版本与实际执行版本不一致: declared=" + declaredVersion
                                + ", actual=" + result.getTaggerVersion(), null);
            }
            return new Outcome(TaggerExecStatusEnum.SUCCESS, null, null, declaredVersion);
        }
        // 平台报失败
        TaggerErrorCodeEnum errorCode = resolveErrorCode(result.getError());
        if (errorCode == TaggerErrorCodeEnum.ALREADY_TAGGED) {
            // 已打标视同覆盖：平台回报实际版本时按实际版本核对达标（缺失回退声明版本）
            String actualVersion = trimToNull(result.getTaggerVersion());
            String coveredVersion = actualVersion != null ? actualVersion : declaredVersion;
            return new Outcome(TaggerExecStatusEnum.SUCCESS, TaggerErrorCodeEnum.ALREADY_TAGGED.name(),
                    "已打标视同覆盖: version=" + coveredVersion, coveredVersion);
        }
        if (errorCode == TaggerErrorCodeEnum.EMPTY_SESSION) {
            // 空 Session（未处理任何 Clip）视同成功：无事可做不构成失败，error 原文留证；
            // 版本口径同已打标（平台回报实际版本优先，缺失回退声明版本），达标视同覆盖删行
            String actualVersion = trimToNull(result.getTaggerVersion());
            String coveredVersion = actualVersion != null ? actualVersion : declaredVersion;
            return new Outcome(TaggerExecStatusEnum.SUCCESS, TaggerErrorCodeEnum.EMPTY_SESSION.name(),
                    result.getError(), coveredVersion);
        }
        String errMsg = result.getError() != null ? result.getError() : errorCode.name();
        return new Outcome(TaggerExecStatusEnum.FAILED, errorCode.name(), errMsg, null);
    }

    /**
     * run 已完成判定（纯逻辑便于单测）：finishedAt 非空（已终态）或 settleStatus=SETTLED（已结算）
     * → 不再接受新回调，防止超时兜底结算后迟到回调污染账本。
     * <p>
     * 注意：超时结算后的迟到回调由 {@link #isTimeoutSettled} 另行放行（D-01 / §11.1）。
     */
    static boolean isRunFinished(TaggerPipelineRunRefDO runRef) {
        if (runRef.getFinishedAt() != null) {
            return true;
        }
        return TaggerSettleStatusEnum.SETTLED.name().equals(runRef.getSettleStatus());
    }

    /**
     * 超时结算判定（纯逻辑便于单测）：run 已被超时兜底结算（runStatus=TIMEOUT + settleStatus=SETTLED）。
     * 迟到回调支持：满足此条件的 run 允许后续回调继续入账修正状态（D-01 / §11.1）。
     */
    static boolean isTimeoutSettled(TaggerPipelineRunRefDO runRef) {
        return TaggerRunStatusEnum.TIMEOUT.name().equals(runRef.getRunStatus())
                && TaggerSettleStatusEnum.SETTLED.name().equals(runRef.getSettleStatus());
    }

    /** 去首尾空白，空白串归 null（视为缺失） */
    private static String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    /** 平台逐 tagger 状态归一：succeeded / SUCCESS 视为成功，其余取值（含未知）一律按失败处理（fail-closed）；包级可见供到达记录复用 */
    static boolean isPlatformSuccess(String status) {
        return "SUCCEEDED".equalsIgnoreCase(status == null ? "" : status.trim())
                || "SUCCESS".equalsIgnoreCase(status == null ? "" : status.trim());
    }

    /**
     * 平台失败详情 → 错误码分类：先按 §3.4 标准码名称解析，
     * 再按自由文本关键词归一（如 "clip not found: ..." → CLIP_NOT_FOUND，
     * "没有处理任何 Clip，不能提交空 Session" → EMPTY_SESSION），无法识别归 OTHER；
     * 包级可见供到达记录复用
     */
    static TaggerErrorCodeEnum resolveErrorCode(String rawError) {
        TaggerErrorCodeEnum exact = TaggerErrorCodeEnum.parse(rawError);
        if (exact != TaggerErrorCodeEnum.OTHER) {
            return exact;
        }
        if (rawError != null) {
            String lower = rawError.toLowerCase(Locale.ROOT);
            if (lower.contains("already tagged")) {
                return TaggerErrorCodeEnum.ALREADY_TAGGED;
            }
            if (lower.contains("没有处理任何 clip") || lower.contains("不能提交空 session")
                    || lower.contains("empty session")) {
                return TaggerErrorCodeEnum.EMPTY_SESSION;
            }
            if (lower.contains("clip not found")) {
                return TaggerErrorCodeEnum.CLIP_NOT_FOUND;
            }
            if (lower.contains("输入tagger版本不匹配")) {
                return TaggerErrorCodeEnum.VERSION_MISMATCH;
            }
        }
        return TaggerErrorCodeEnum.OTHER;
    }

    /**
     * status 双维度收敛（方案 D，§6.2）：FOR UPDATE 锁行 →
     * 先推进 A 组·达成态（无条件判定：入账 SUCCESS 且版本更高才前进，失败/发起/超时兜底一律不动），
     * 再按 §3.3 收敛规则更新 B 组·尝试态；两段相互独立——B 组收敛跳过（乱序旧版本成功晚到）
     * 不影响 A 组推进（§5.1 漏洞 1 修复）。
     *
     * @return 收敛后的最新态行（无行场景为新插入行；缺口达标判定同源读取，§5.4 收益 4）
     */
    private TaggerClipTagStatusDO convergeStatus(PipelineCallbackMessage msg, Outcome outcome,
                                                 TaggerClipTagHistoryDO history) {
        TaggerClipTagStatusDO current = clipTagStatusRepository
                .selectByClipNoAndTaggerIdForUpdate(history.getClipNo(), history.getTaggerId());
        String version = resolveVersion(history);
        if (current == null) {
            TaggerClipTagStatusDO status = buildNewStatus(msg, outcome, history, version);
            clipTagStatusRepository.insert(status);
            return status;
        }
        // A 组·达成态：单调前进（与 B 组收敛判定相互独立）
        advanceAchieved(current, outcome, history, version, msg);
        // B 组·尝试态：沿用 §3.3 收敛规则（版本优先、同版本 SUCCESS 终局、同版本失败按时间防乱序）
        if (!shouldConverge(current, outcome.execStatus.name(), version, msg.getFinishedAt())) {
            log.info("[PipelineCallbackService] 尝试态收敛跳过（乱序/旧结果）, clipNo={}, taggerId={}, current={}/{},"
                            + " incoming={}/{}", history.getClipNo(), history.getTaggerId(),
                    current.getAttemptStatus(), current.getAttemptVersion(), outcome.execStatus, version);
            return current;
        }
        current.setAttemptVersion(version);
        current.setAttemptStatus(outcome.execStatus.name());
        current.setAttemptRunId(history.getPipelineRunId());
        current.setAttemptHistoryId(history.getId());
        boolean success = outcome.execStatus == TaggerExecStatusEnum.SUCCESS;
        current.setAttemptErrorCode(success ? null : outcome.errorCode);
        if (success) {
            current.setFailCount(0);
        } else {
            current.setFailCount(current.getFailCount() == null ? 1 : current.getFailCount() + 1);
        }
        clipTagStatusRepository.updateConverged(current);
        return current;
    }

    /**
     * 无行场景构造最新态行（A/B 两组一次写齐）：达成态仅入账 SUCCESS 且版本非 null 时落初值
     */
    private TaggerClipTagStatusDO buildNewStatus(PipelineCallbackMessage msg, Outcome outcome,
                                                 TaggerClipTagHistoryDO history, String version) {
        boolean success = outcome.execStatus == TaggerExecStatusEnum.SUCCESS;
        if (success && version == null) {
            log.warn("[PipelineCallbackService] 成功入账但版本缺失，达成态不推进, clipNo={}, taggerId={}",
                    history.getClipNo(), history.getTaggerId());
        }
        TaggerClipTagStatusDO status = new TaggerClipTagStatusDO();
        status.setClipNo(history.getClipNo());
        status.setTaggerId(history.getTaggerId());
        if (success && version != null) {
            status.setAchievedVersion(version);
            status.setAchievedAt(nowOrDefault(msg));
            status.setAchievedHistoryId(history.getId());
        }
        status.setAttemptVersion(version);
        status.setAttemptStatus(outcome.execStatus.name());
        status.setAttemptErrorCode(success ? null : outcome.errorCode);
        status.setAttemptRunId(history.getPipelineRunId());
        status.setAttemptHistoryId(history.getId());
        status.setFailCount(success ? 0 : 1);
        return status;
    }

    /**
     * A 组·达成态推进（§6.2）：仅入账 SUCCESS 且版本严格更高才前进；
     * 版本 null 显式短路打 WARN（VersionCompare 把 null 视为最小值，若不短路，缺版本的成功会被
     * 静默判为"版本不够高"不推进，复现历史踩坑）
     */
    private void advanceAchieved(TaggerClipTagStatusDO current, Outcome outcome,
                                 TaggerClipTagHistoryDO history, String version,
                                 PipelineCallbackMessage msg) {
        boolean incomingSuccess = TaggerExecStatusEnum.SUCCESS.equals(outcome.execStatus);
        if (!shouldAdvanceAchieved(incomingSuccess, version, current.getAchievedVersion())) {
            if (incomingSuccess && version == null) {
                log.warn("[PipelineCallbackService] 成功入账但版本缺失，达成态不推进, clipNo={}, taggerId={}",
                        history.getClipNo(), history.getTaggerId());
            }
            return;
        }
        LocalDateTime achievedAt = nowOrDefault(msg);
        clipTagStatusRepository.advanceAchieved(history.getClipNo(), history.getTaggerId(), version, achievedAt,
                history.getId());
        // 内存对象同步推进（同事务内缺口达标判定同源读取，§5.4 收益 4）
        current.setAchievedVersion(version);
        current.setAchievedAt(achievedAt);
        current.setAchievedHistoryId(history.getId());
    }

    /**
     * 达成态推进判定（纯逻辑便于单测）：仅入账 SUCCESS 且版本严格更高才前进；
     * incomingVersion 为 null 一律 false（显式短路，不进 VersionCompare）
     */
    static boolean shouldAdvanceAchieved(boolean incomingSuccess, String incomingVersion, String achievedVersion) {
        if (!incomingSuccess || incomingVersion == null) {
            return false;
        }
        return TaggerVersionCompare.compare(incomingVersion, achievedVersion) > 0;
    }

    /**
     * 收敛判定（§3.3 + 成功不降级，纯逻辑便于单测，只作用于 B 组·尝试态）：
     * 新版本更高 → 覆盖；版本相同：当前已 SUCCESS 保持（不被同版本降级/重复覆盖），
     * 新结果为 SUCCESS 覆盖失败，失败仅当时间更晚覆盖失败（乱序防护）。
     */
    static boolean shouldConverge(TaggerClipTagStatusDO current, String incomingExecStatus, String incomingVersion,
                                  LocalDateTime incomingTime) {
        if (current == null) {
            return true;
        }
        int cmp = TaggerVersionCompare.compare(incomingVersion, current.getAttemptVersion());
        if (cmp > 0) {
            return true;
        }
        if (cmp < 0) {
            return false;
        }
        boolean incomingSuccess = TaggerExecStatusEnum.SUCCESS.name().equals(incomingExecStatus);
        boolean currentSuccess = TaggerExecStatusEnum.SUCCESS.name().equals(current.getAttemptStatus());
        if (currentSuccess) {
            // 同版本已 SUCCESS：终局结论，不被任何同版本结果覆盖
            return false;
        }
        if (incomingSuccess) {
            // 同版本失败 → 成功（重试成功覆盖）
            return true;
        }
        // 同版本失败 → 失败：仅时间更晚才覆盖（回调乱序防护）
        return incomingTime != null && current.getUpdatedAt() != null
                && incomingTime.isAfter(current.getUpdatedAt());
    }

    /**
     * 缺口消解（§4.4，方案 D 决策项 2：达标判定与页面展示同源；D-06/§5.4：需求单位含 target_version）：
     * 同 (clip, tagger) 可有多个版本需求行，逐行按版本判定——
     * 达成态已覆盖该行 target_version（achieved_version ≥ target_version）→ 闭环删行（不论本次成败）；
     * 本次尝试版本命中该行 target_version 但未达标 → 保留缺口记 FAILED；
     * 更高版本需求行本次未触及 → 保持原状等待承接。
     */
    private void resolveGap(String clipNo, Long taggerId, TaggerClipTagStatusDO status, String attemptVersion) {
        List<TaggerClipTagGapDO> gaps = clipTagGapRepository.selectByClipNoAndTaggerId(clipNo, taggerId);
        if (gaps.isEmpty()) {
            return;
        }
        // 达成态即"挂在 clip 上的版本"真相（SUCCESS 入账已由 convergeStatus 推进，此处同源读取）
        String achievedVersion = status != null ? status.getAchievedVersion() : null;
        for (TaggerClipTagGapDO gap : gaps) {
            switch (decideGap(gap.getTargetVersion(), achievedVersion, attemptVersion)) {
                case CLOSE -> clipTagGapRepository.deleteById(gap.getId());
                case MARK_FAILED -> clipTagGapRepository.markFailedById(gap.getId());
                default -> { }
            }
        }
    }

    /** 单个版本需求行的消解结论 */
    enum GapResolution {
        /** 达成态已覆盖该行 target_version：闭环删行 */
        CLOSE,
        /** 本次尝试针对该行版本但未达标：保留缺口记 FAILED */
        MARK_FAILED,
        /** 本次尝试未触及该行（更高版本需求）：保持原状 */
        KEEP
    }

    /**
     * 单行消解判定（纯逻辑便于单测）：
     * achieved ≥ target → CLOSE（不论本次成败，达标即闭环）；
     * 否则 attempt ≥ target（本次尝试覆盖该行需求却未达标；attempt 缺失无法定位时保守命中）→ MARK_FAILED；
     * 其余（target 高于本次 attempt，本次未触及）→ KEEP。
     */
    static GapResolution decideGap(String targetVersion, String achievedVersion, String attemptVersion) {
        if (achievedVersion != null && TaggerVersionCompare.compare(achievedVersion, targetVersion) >= 0) {
            return GapResolution.CLOSE;
        }
        if (attemptVersion == null || TaggerVersionCompare.compare(attemptVersion, targetVersion) >= 0) {
            return GapResolution.MARK_FAILED;
        }
        return GapResolution.KEEP;
    }

    /**
     * run 收齐判定 + 结算（run 是否结束的唯一依据：全部 clip 的结果都已回调入账）：
     * 本 run 入账结果数（history 行数，重复回调被幂等挡住）≥ clip_count（预期结果
     * 总数 = Σ tagger 任务项 clip 数，发起时落库）→ run SETTLED（CAS）→ 批次 SETTLED →
     * 实例收尾清点（未结算 run = 0 才置终态）
     *
     * @return 本 run 回调是否已收齐（收齐即视为结束；结算 CAS 被并发回调路径抢先时同样返回 true）
     */
    private boolean settleIfComplete(TaggerPipelineRunRefDO runRef) {
        TaggerPipelineRunRefDO latest = pipelineRunRefRepository.selectById(runRef.getId());
        if (latest == null || latest.getClipCount() == null
                || clipTagHistoryRepository.selectByRunId(latest.getPipelineRunId()).size() < latest.getClipCount()) {
            return false;
        }
        int settled = pipelineRunRefRepository.markSettled(latest.getId());
        if (settled > 0) {
            log.info("[PipelineCallbackService] run 收齐结算, runId={}, batchId={}", latest.getPipelineRunId(),
                    latest.getBatchId());
            settleBatchAndTaskIfComplete(latest);
        }
        return true;
    }

    /**
     * 批次汇总结算：锁定 batch 后重算其全部 run，只有全部结算才推进 batch；
     * 防止同批多个 pipeline 的首个 run 提前结束 batch。
     */
    private void settleBatchAndTaskIfComplete(TaggerPipelineRunRefDO runRef) {
        if (runRef.getBatchId() == null) {
            return;
        }
        TaggerDispatchBatchDO batch = dispatchBatchRepository.selectByIdForUpdate(runRef.getBatchId());
        if (batch == null) {
            return;
        }
        boolean allSettled = pipelineRunRefRepository.selectByBatchId(batch.getId()).stream()
                .allMatch(r -> TaggerSettleStatusEnum.SETTLED.name().equals(r.getSettleStatus()));
        if (!allSettled) {
            return;
        }
        int settled = dispatchBatchRepository.updateStatus(batch.getId(), TaggerDispatchBatchStatusEnum.DISPATCHED.name(),
                TaggerDispatchBatchStatusEnum.SETTLED.name());
        if (settled > 0 || TaggerDispatchBatchStatusEnum.SETTLED.name().equals(batch.getStatus())) {
            finishTaskIfIdle(runRef);
        }
    }

    /**
     * 收尾清点：任务名下未结算 run = 0 时判定终态。REALTIME 攒批实例无分段概念，就地按剩余缺口置终态；
     * 补扫作业行（BACKFILL/RETAG/RETRY）须全部分段 DONE 才可收尾，统一收口到生命周期服务判定——
     * 本页结算先于下一页发起到达时作业行仍有扫描中的分段，缺此收口会把扫描中的作业行提前置终态。
     */
    private void finishTaskIfIdle(TaggerPipelineRunRefDO runRef) {
        if (runRef.getBatchId() == null) {
            return;
        }
        TaggerDispatchBatchDO batch = dispatchBatchRepository.selectById(runRef.getBatchId());
        if (batch == null || batch.getSourceTaskId() == null) {
            return;
        }
        Long taskId = batch.getSourceTaskId();
        if (pipelineRunRefRepository.countInflightByTask(taskId) > 0) {
            return;
        }
        TaggerTaggingTaskDO task = taggingTaskRepository.selectById(taskId);
        if (task == null) {
            return;
        }
        if (!TaggerTaskTypeEnum.REALTIME.name().equals(task.getTaskType())) {
            jobLifecycleService.tryComplete(task);
            return;
        }
        boolean hasRemainingGap = !clipTagGapRepository.selectByTaskId(taskId).isEmpty();
        String finalStatus = hasRemainingGap ? TaggerTaskStatusEnum.COMPLETED_WITH_ERRORS.name()
                : TaggerTaskStatusEnum.COMPLETED.name();
        int finished = taggingTaskRepository.finish(taskId, TaggerTaskStatusEnum.RUNNING.name(), finalStatus);
        if (finished > 0) {
            log.info("[PipelineCallbackService] 实例收尾, taskId={}, finalStatus={}", taskId, finalStatus);
        }
    }

    private String parseDeclaredVersion(TaggerPipelineRunRefDO runRef, Long taggerId) {
        if (runRef.getDeclaredVersions() == null) {
            return null;
        }
        try {
            Map<Long, String> versions = JsonUtils.getMapper()
                    .readValue(runRef.getDeclaredVersions(), new TypeReference<Map<Long, String>>() {
                    });
            return versions.get(taggerId);
        } catch (Exception e) {
            log.error("[PipelineCallbackService] 声明版本 JSON 解析失败, runId={}, declared={}",
                    runRef.getPipelineRunId(), runRef.getDeclaredVersions(), e);
            return null;
        }
    }

    private TaggerClipTagHistoryDO buildHistory(PipelineCallbackMessage msg, TaggerPipelineRunRefDO runRef,
                                          Long taggerId, String taggerCode, String declaredVersion,
                                          String actualVersion, Outcome outcome) {
        TaggerClipTagHistoryDO history = new TaggerClipTagHistoryDO();
        history.setClipNo(msg.getClipNo());
        history.setTaggerId(taggerId);
        history.setTaggerVersion(declaredVersion);
        history.setPipelineId(msg.getPipelineId());
        // 平台回传的 tagger_code 原样留证（回调 results[].tagger = 发起报文 taggers[].taggerKey）
        history.setTaggerCode(taggerCode);
        history.setPipelineRunId(msg.getPipelineRunId());
        // 平台回报的实际运行版本（results[].tagger_version）照实留证（§6 防线②核对依据）；
        // item 失败兜底构造的结果无实际执行为 null（收敛版本回退声明版本）
        history.setActualCodeVersion(actualVersion);
        history.setTriggerType(runRef.getTriggerType());
        history.setTriggerMode(runRef.getTriggerMode());
        history.setBatchId(runRef.getBatchId());
        history.setSourceTaskId(resolveSourceTaskId(runRef));
        history.setExecStatus(outcome.execStatus.name());
        history.setErrorCode(outcome.errorCode);
        history.setErrorMessage(outcome.errorMessage);
        history.setDispatchedAt(runRef.getStartedAt());
        history.setStartedAt(msg.getStartedAt());
        history.setFinishedAt(msg.getFinishedAt());
        if (msg.getStartedAt() != null && msg.getFinishedAt() != null) {
            history.setDurationMs(ChronoUnit.MILLIS.between(msg.getStartedAt(), msg.getFinishedAt()));
        }
        return history;
    }

    private Long resolveSourceTaskId(TaggerPipelineRunRefDO runRef) {
        if (runRef.getBatchId() == null) {
            return null;
        }
        TaggerDispatchBatchDO batch = dispatchBatchRepository.selectById(runRef.getBatchId());
        return batch != null ? batch.getSourceTaskId() : null;
    }

    private static LocalDateTime nowOrDefault(PipelineCallbackMessage msg) {
        return msg.getFinishedAt() != null ? msg.getFinishedAt() : LocalDateTime.now();
    }

    /**
     * 入账结论（classify 输出）：账本 exec_status + 错误码分类 + 视同覆盖时的平台版本
     * （留证；缺口达标判定已改由达成态 achieved_version 同源承担，§5.4 收益 4）（包级可见便于单测）
     */
    record Outcome(TaggerExecStatusEnum execStatus, String errorCode, String errorMessage, String coveredVersion) {
    }
}
