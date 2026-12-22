package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.config.TaggerProperties;
import com.deepway.adc.datamini.dal.dataobject.ClipDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagGapDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagStatusDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerTaggingTaskDO;
import com.deepway.adc.datamini.enums.TaggerGapTypeEnum;
import com.deepway.adc.datamini.enums.TaggerTaskStatusEnum;
import com.deepway.adc.datamini.enums.TaggerTriggerModeEnum;
import com.deepway.adc.datamini.enums.TaggerTriggerTypeEnum;
import com.deepway.adc.datamini.repository.TaggerClipTagGapRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagStatusRepository;
import com.deepway.adc.datamini.repository.TaggerTaggingTaskRepository;
import com.deepway.adc.datamini.service.dto.tagger.RequirementMatchItem;
import com.deepway.adc.datamini.service.dto.tagger.RequirementResolveResult;
import com.deepway.adc.datamini.service.support.TaggerAccumulateWindowLock;
import com.deepway.adc.datamini.service.support.TaggerVersionCompare;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * 缺口记账事务服务（模块 C 判定 / 写入 / 认领的持久化段）。
 * <p>
 * 两段各自独立提交（跨 bean 调用保证 REQUIRES_NEW 代理生效；缺口是事实，不随认领 / 发起失败回滚）：
 * <ol>
 *   <li>{@link #recordGaps}：判定 + 缺口写入，先于窗口锁提交</li>
 *   <li>{@link #claimIntoOpenTask}：找/建 READY 实例 + CAS 认领，必须在
 *       {@link TaggerAccumulateWindowLock} 窗口锁内调用——事务提交先于锁释放，
 *       关窗方的锁内快照必含全部已认领缺口（§5.3 并发防护）</li>
 * </ol>
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class TaggerGapLedgerService {

    private final RequirementResolver requirementResolver;
    private final TaggerClipTagGapRepository clipTagGapRepository;
    private final TaggerClipTagStatusRepository clipTagStatusRepository;
    private final TaggerTaggingTaskRepository taggingTaskRepository;
    private final TaggerProperties taggerProperties;

    /**
     * 缺口写入（独立事务）：判定（命中即候选缺口）→ 剔除已达标的命中项 → insertIgnore 写入
     * （UK(clip_no, tagger_id) 兜底重复事件，task_id 初始 NULL）。
     *
     * @return 待归入命中项（空 = 本事件不产生缺口）
     */
    @Transactional(rollbackFor = Exception.class, propagation = Propagation.REQUIRES_NEW)
    public List<RequirementMatchItem> recordGaps(ClipDO clip, LocalDateTime clipCreatedAt) {
        // Step 1：判定（命中即候选缺口）
        RequirementResolveResult resolved = requirementResolver.resolve(clip);
        if (resolved.getMatched().isEmpty()) {
            log.info("[TaggerGapLedgerService] clip 无命中 tagger, clipNo={}, unmatched={}", clip.getClipNo(),
                    resolved.getUnmatched());
            return List.of();
        }
        // Step 1.5：剔除已成功执行过的 (tagger, 目标版本)——账本达成态已达标的不再算缺口
        List<RequirementMatchItem> pending = filterCovered(clip.getClipNo(), resolved.getMatched());
        if (pending.isEmpty()) {
            log.info("[TaggerGapLedgerService] clip 命中 tagger 均已成功执行（版本达标），不产生缺口, clipNo={}",
                    clip.getClipNo());
            return List.of();
        }
        // Step 2：缺口写入（幂等：ON CONFLICT DO NOTHING）
        boolean anyInserted = false;
        for (RequirementMatchItem match : pending) {
            TaggerClipTagGapDO gap = new TaggerClipTagGapDO();
            gap.setClipNo(clip.getClipNo());
            gap.setTaggerId(match.getTaggerId());
            gap.setGapType(TaggerGapTypeEnum.MISSING.name());
            gap.setTargetVersion(match.getTargetVersion());
            gap.setSourceType(clip.getSourceType());
            gap.setClipCreatedAt(clipCreatedAt);
            anyInserted |= clipTagGapRepository.insertIgnore(gap) > 0;
        }
        if (!anyInserted) {
            // 全部已存在：可能是重复事件，仍继续走认领（首次事件可能建行后认领前崩溃，此处兜底归入）
            log.info("[TaggerGapLedgerService] clip 缺口已全部存在（重复事件）, clipNo={}", clip.getClipNo());
        }
        return pending;
    }

    /**
     * 攒批归入认领（独立事务，必须在窗口锁内调用）：找/建 READY 实例 → 逐命中项 CAS 认领。
     * 事务提交先于锁释放，保证关窗方的锁内快照包含本次认领（§5.3）。
     * <p>
     * 锁内关窗不可能并发插入（关窗方持同一把锁），claim 返回 0 仅为缺口已被前序实例认领——
     * 缺口留在原 task_id 上随原实例流转。
     *
     * @return 归入的实例 taskId
     */
    @Transactional(rollbackFor = Exception.class, propagation = Propagation.REQUIRES_NEW)
    public Long claimIntoOpenTask(String clipNo, List<RequirementMatchItem> pending) {
        Long taskId = findOrCreateReadyTask();
        for (RequirementMatchItem match : pending) {
            int claimed = clipTagGapRepository.claim(clipNo, match.getTaggerId(), taskId);
            if (claimed == 0) {
                // 已被前序实例认领——缺口留在原 task_id 上随原实例流转
                log.info("[TaggerGapLedgerService] 缺口认领跳过（已归入）, clipNo={}, taggerId={}",
                        clipNo, match.getTaggerId());
            }
        }
        return taskId;
    }

    /**
     * 剔除已成功执行过的命中项：tagger_clip_tag_status 达成态 achieved_version ≥ 目标版本
     * 即视为已闭环（与回调缺口消解同源语义，§4.4：入账成功且版本达标才删行）。
     * 版本不足（STALE）仍保留缺口——tagger 升级目标版本后需重新打标。
     */
    private List<RequirementMatchItem> filterCovered(String clipNo, List<RequirementMatchItem> matched) {
        Map<Long, TaggerClipTagStatusDO> statusByTagger = clipTagStatusRepository.selectByClipNo(clipNo).stream()
                .collect(Collectors.toMap(TaggerClipTagStatusDO::getTaggerId, s -> s, (a, b) -> a));
        List<RequirementMatchItem> pending = new ArrayList<>(matched.size());
        for (RequirementMatchItem match : matched) {
            TaggerClipTagStatusDO status = statusByTagger.get(match.getTaggerId());
            if (isCovered(status, match.getTargetVersion())) {
                log.info("[TaggerGapLedgerService] 已成功执行且版本达标，跳过缺口, clipNo={}, taggerId={}, "
                                + "achievedVersion={}, targetVersion={}",
                        clipNo, match.getTaggerId(), status.getAchievedVersion(), match.getTargetVersion());
                continue;
            }
            pending.add(match);
        }
        return pending;
    }

    /**
     * 达标判定（纯逻辑便于单测）：达成态已 ≥ 目标版本 = 已成功执行过，不再算缺口。
     */
    static boolean isCovered(TaggerClipTagStatusDO status, String targetVersion) {
        return status != null && status.getAchievedVersion() != null
                && TaggerVersionCompare.compare(status.getAchievedVersion(), targetVersion) >= 0;
    }

    /**
     * 找当前开放实例；不存在则建行（REALTIME + EVENT，建行即 READY，N / 超时阈值落定到行上）。
     * 并发建行由 uk_tagging_task_open_realtime 部分唯一索引兜底，冲突后重查。
     */
    private Long findOrCreateReadyTask() {
        TaggerTaggingTaskDO open = taggingTaskRepository.selectOpenRealtime();
        if (open != null) {
            return open.getId();
        }
        TaggerTaggingTaskDO task = new TaggerTaggingTaskDO();
        task.setTaskType(TaggerTriggerTypeEnum.REALTIME.name());
        task.setTriggerMode(TaggerTriggerModeEnum.EVENT.name());
        task.setStatus(TaggerTaskStatusEnum.READY.name());
        task.setBatchSize(taggerProperties.getDefaultBatchSize());
        task.setDispatchTimeoutSec(taggerProperties.getDispatchTimeoutSec());
        task.setCreatedBy(taggerProperties.getCreator());
        try {
            taggingTaskRepository.insert(task);
            log.info("[TaggerGapLedgerService] 新建攒批实例, taskId={}, batchSize={}, timeoutSec={}",
                    task.getId(), task.getBatchSize(), task.getDispatchTimeoutSec());
            return task.getId();
        } catch (DuplicateKeyException e) {
            // 并发建行撞部分唯一索引：取对方建的实例
            TaggerTaggingTaskDO winner = taggingTaskRepository.selectOpenRealtime();
            if (winner == null) {
                throw e;
            }
            return winner.getId();
        }
    }
}
