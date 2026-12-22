package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import com.deepway.adc.datamini.config.TaggerProperties;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerErrorCodes;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerGapConditionImportReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerGapConditionImportRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerGapImportDispatchParamsVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerGapImportFilterReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerGapImportPreviewRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerGapReconcileReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerGapReconcileRespVO;
import com.deepway.adc.datamini.dal.dataobject.ClipDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagGapDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagStatusDO;
import com.deepway.adc.datamini.enums.ProcessStatusEnum;
import com.deepway.adc.datamini.enums.TaggerGapTypeEnum;
import com.deepway.adc.datamini.enums.TaggerStatusEnum;
import com.deepway.adc.datamini.enums.TaggerTriggerModeEnum;
import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.repository.ClipRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagGapRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagStatusRepository;
import com.deepway.adc.datamini.repository.TaggerRepository;
import com.deepway.adc.datamini.service.dto.tagger.RequirementMatchItem;
import com.deepway.adc.datamini.service.dto.tagger.RequirementResolveResult;
import com.deepway.adc.datamini.service.dto.tagger.TaggerGapSpanBO;
import com.deepway.adc.datamini.service.dto.tagger.WarehouseGapCandidate;
import com.deepway.adc.datamini.service.support.TaggerVersionCompare;
import com.deepway.adc.framework.common.exception.ServiceException;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.Executor;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * gap 增量对账导入服务（D-02 导入与复核规则 / D-03 字段边界）。
 * <p>
 * 消费数仓 T+1 完整发布的候选清单（clip 列表），应用侧逐项按当前配置复核后增量补入无主待处理缺口。
 * 严格遵守 D-02/D-03 不变量：
 * <ul>
 *   <li>数仓差异清单不是删除指令：仅在应用复核确认当前需求后，才对无主多余行做清理（可选，默认不清理）。</li>
 *   <li>仍有需求且无同 (clip_no, tagger_id, target_version) 行时按 UK 幂等插入 task_id=NULL；
 *       target_version 落库只读——候选版本高于既有行时新增一行，旧版本行不改写、不由导入删除。</li>
 *   <li>已达成、已不适用分别记录跳过原因；clip 缺失 / 读取失败记为待复核，不当成已覆盖或确认删除。</li>
 *   <li>调度字段（task_id / last_task_id / 失败归集）不参与覆盖重算：
 *       全程仅 insertIgnore（ON CONFLICT DO NOTHING，绝不覆盖既有归属）与无主行删除（task_id IS NULL 兜底）。</li>
 *   <li>接受复核与回调之间的残余竞态，不为消除窗口引入跨 HTTP 的库事务或锁；重复导入幂等（insertIgnore）。</li>
 * </ul>
 * 未持久化导入进度（数仓发布载体与进度表为 D-02 剩余实施项）；幂等性由 insertIgnore + 无状态复核保证。
 */
@Slf4j
@Service
public class TaggerGapReconcileService {

    /** 页级复核批大小（resolveAll / 批查 / 遍历按此分块） */
    private static final int RECONCILE_PAGE_SIZE = 1000;

    /** 缺口批量写入单条语句行数（每行 6 个绑定参数，远低于 PG 单语句参数上限） */
    private static final int INSERT_CHUNK_SIZE = 500;

    /** 待复核明细响应截断条数（总数看 needsReview 计数） */
    private static final int NEEDS_REVIEW_DETAIL_LIMIT = 500;

    /** 扇出跳过原因：导入后 ACTIVE 版本已切换（本批旧版本行留无主池由 D-06/数仓对账承接） */
    private static final String SKIP_VERSION_DRIFT = "VERSION_DRIFT";

    /** 扇出跳过原因：tagger 未上线 / 未绑流水线 / 无 ACTIVE 版本 */
    private static final String SKIP_TAGGER_UNAVAILABLE = "TAGGER_UNAVAILABLE";

    /** 扇出跳过原因：建作业异常 */
    private static final String SKIP_CREATE_FAILED = "CREATE_FAILED";

    /** 条件导入终止原因：分页页任务查询 / 复核异常 */
    private static final String ABORT_QUERY_FAILED = "QUERY_FAILED";

    private final ClipRepository clipRepository;
    private final RequirementResolver requirementResolver;
    private final TaggerClipTagGapRepository clipTagGapRepository;
    private final TaggerClipTagStatusRepository clipTagStatusRepository;
    private final TaggerBackfillTaskService backfillTaskService;
    private final TaggerRepository taggerRepository;
    private final TaggerProperties taggerProperties;
    private final Executor taggerGapImportExecutor;

    public TaggerGapReconcileService(ClipRepository clipRepository,
                                     RequirementResolver requirementResolver,
                                     TaggerClipTagGapRepository clipTagGapRepository,
                                     TaggerClipTagStatusRepository clipTagStatusRepository,
                                     TaggerBackfillTaskService backfillTaskService,
                                     TaggerRepository taggerRepository,
                                     TaggerProperties taggerProperties,
                                     @Qualifier("taggerGapImportExecutor") Executor taggerGapImportExecutor) {
        this.clipRepository = clipRepository;
        this.requirementResolver = requirementResolver;
        this.clipTagGapRepository = clipTagGapRepository;
        this.clipTagStatusRepository = clipTagStatusRepository;
        this.backfillTaskService = backfillTaskService;
        this.taggerRepository = taggerRepository;
        this.taggerProperties = taggerProperties;
        this.taggerGapImportExecutor = taggerGapImportExecutor;
    }

    /**
     * 导入一批候选 clip 并做增量对账（D-02 规则 1~5）。逐项独立处理，单项异常记为待复核不阻断整批；
     * 各 insertIgnore / 删除均自动提交（不包裹大事务），支持部分进度与重复重放。
     */
    public TaggerGapReconcileRespVO importCandidates(TaggerGapReconcileReqVO request) {
        if (request == null || request.getClipNos() == null || request.getClipNos().isEmpty()) {
            throw new ServiceException(TaggerErrorCodes.PARAM_INVALID, "对账候选 clipNos 不能为空");
        }
        boolean cleanup = request.getCleanupObsolete() != null && request.getCleanupObsolete();
        TaggerGapReconcileRespVO summary = new TaggerGapReconcileRespVO();
        summary.setSnapshotId(request.getSnapshotId());
        summary.setTotalCandidates(request.getClipNos().size());

        // 批量查询 clip，避免逐条回表
        List<String> validClipNos = request.getClipNos().stream()
                .filter(c -> c != null && !c.isBlank())
                .collect(Collectors.toList());
        Map<String, ClipDO> clipByNo = clipRepository.selectByClipNos(validClipNos).stream()
                .collect(Collectors.toMap(ClipDO::getClipNo, Function.identity(), (a, b) -> a));

        List<ClipDO> standardClips = new ArrayList<>();
        for (String clipNo : validClipNos) {
            ClipDO clip = clipByNo.get(clipNo);
            if (clip == null || !ProcessStatusEnum.STANDARDIZED.name().equals(clip.getProcessStatus())) {
                log.info("[TaggerGapReconcileService] clip 未标准化或不存在，跳过: {}", clipNo);
                summary.incNeedsReview();
                summary.getNeedsReviewClipNos().add(clipNo);
            } else {
                standardClips.add(clip);
            }
        }
        for (int i = 0; i < standardClips.size(); i += RECONCILE_PAGE_SIZE) {
            reconcileClips(standardClips.subList(i, Math.min(i + RECONCILE_PAGE_SIZE, standardClips.size())),
                    cleanup, summary, null);
        }
        log.info("[TaggerGapReconcileService] 对账导入完成, snapshotId={}, summary={}",
                request.getSnapshotId(), summary);
        return summary;
    }

    /**
     * 页级复核与补入（D-02 规则 1~5）：一批 clip 一次判定配置加载、一次既有缺口/账本批查，
     * 逐 clip 复核后页内分块批量 insertIgnore，与逐 clip {@code reconcileOne} 复核语义等价。
     * 页级批量查询失败整页记待复核、单块写入失败整块逐项记待复核，均不阻断其余处理。
     *
     * @param clips   已标准化 clip 页（调用方保证 STANDARDIZED，本方法不再复核）
     * @param cleanup 是否清理无主多余行
     * @param summary 互斥计数累加载体
     * @param spanOut 可空；非 null 时聚合本批新插入缺口按 (taggerId, targetVersion) 的数量与 gap id 跨度，
     *                供条件导入扇出冻结分母（仅真正插入的行参与，UK 冲突行不入跨度）
     */
    public void reconcileClips(List<ClipDO> clips, boolean cleanup,
                               TaggerGapReconcileRespVO summary, Map<String, TaggerGapSpanBO> spanOut) {
        if (clips == null || clips.isEmpty()) {
            return;
        }

        Map<String, RequirementResolveResult> resolvedByNo;
        Map<String, List<TaggerClipTagGapDO>> existingGapsByNo;
        Map<String, Map<Long, TaggerClipTagStatusDO>> statusByNo;
        try {
            resolvedByNo = requirementResolver.resolveAll(clips);
            List<String> pageClipNos = clips.stream().map(ClipDO::getClipNo).collect(Collectors.toList());
            existingGapsByNo = clipTagGapRepository.selectByClipNos(pageClipNos).stream()
                    .collect(Collectors.groupingBy(TaggerClipTagGapDO::getClipNo));
            statusByNo = clipTagStatusRepository.selectByClipNos(pageClipNos).stream()
                    .collect(Collectors.groupingBy(TaggerClipTagStatusDO::getClipNo,
                            Collectors.toMap(TaggerClipTagStatusDO::getTaggerId, s -> s, (a, b) -> a)));
        } catch (Exception e) {
            for (ClipDO clip : clips) {
                summary.incNeedsReview();
                summary.getNeedsReviewClipNos().add(clip.getClipNo());
            }
            log.warn("[TaggerGapReconcileService] 页级批量查询失败，整页记待复核, clipCount={}", clips.size(), e);
            return;
        }

        Map<String, TaggerClipTagGapDO> pendingInserts = new LinkedHashMap<>();
        Set<String> newVersionRowKeys = new HashSet<>();
        for (ClipDO clip : clips) {
            String clipNo = clip.getClipNo();
            try {
                reconcileOne(clip, resolvedByNo.get(clipNo),
                        existingGapsByNo.getOrDefault(clipNo, List.of()),
                        statusByNo.getOrDefault(clipNo, Map.of()),
                        cleanup, summary, pendingInserts, newVersionRowKeys);
            } catch (ServiceException e) {
                // clip 处理失败：待复核，不当成已覆盖或确认删除（D-02 规则 1）
                summary.incNeedsReview();
                summary.getNeedsReviewClipNos().add(clipNo);
                log.info("[TaggerGapReconcileService] 候选待复核, clipNo={}, reason={}", clipNo, e.getMessage());
            } catch (Exception e) {
                summary.incNeedsReview();
                summary.getNeedsReviewClipNos().add(clipNo);
                log.warn("[TaggerGapReconcileService] 候选处理异常，记待复核, clipNo={}", clipNo, e);
            }
        }
        flushInserts(pendingInserts, newVersionRowKeys, summary, spanOut);
    }

    /**
     * 单 clip 复核（判定与既有缺口/账本数据由页级预加载传入）：
     * <ol>
     *   <li>已达成（achieved >= target）跳过；未达成则按缺口类型登记页内待写入，由 {@link #flushInserts} 批量写入；</li>
     *   <li>可选清理：无主且不在当前需求集内的既有行（含旧版本 / 已不适用）删除。</li>
     * </ol>
     */
    private void reconcileOne(ClipDO clip, RequirementResolveResult resolved,
                              List<TaggerClipTagGapDO> existingGaps,
                              Map<Long, TaggerClipTagStatusDO> statusByTagger,
                              boolean cleanup, TaggerGapReconcileRespVO summary,
                              Map<String, TaggerClipTagGapDO> pendingInserts, Set<String> newVersionRowKeys) {
        String clipNo = clip.getClipNo();
        List<RequirementMatchItem> matched = resolved.getMatched();

        if (matched.isEmpty()) {
            // 当前无任何 Requirement：候选但已不适用（D-02 规则 1）
            summary.incNotApplicable();
            if (cleanup) {
                cleanupObsolete(existingGaps, Set.of(), summary);
            }
            return;
        }

        // 仍需处理的需求集（matched 中未达成的 (tagger, target_version)），供插入与清理判定
        Set<String> stillNeeded = new HashSet<>();
        for (RequirementMatchItem match : matched) {
            TaggerClipTagStatusDO status = statusByTagger.get(match.getTaggerId());
            if (TaggerGapLedgerService.isCovered(status, match.getTargetVersion())) {
                // 已成功执行且版本达标：不算缺口，跳过（D-02 规则 1）
                summary.incAlreadyAchieved();
                continue;
            }
            stillNeeded.add(key(match.getTaggerId(), match.getTargetVersion()));

            String gapKey = gapKey(clipNo, match.getTaggerId(), match.getTargetVersion());
            if (pendingInserts.containsKey(gapKey)) {
                // 页内同 UK 重复（候选清单含重复 clip）：首个参与写入，其余按 UK 冲突计
                summary.incAlreadyExists();
                continue;
            }

            // 是否已存在同 (clip, tagger) 更低版本行 → 本次为「新增新版本行」（D-02 规则 2）
            boolean hasLowerVersionRow = existingGaps.stream().anyMatch(g ->
                    g.getTaggerId().equals(match.getTaggerId())
                            && g.getTargetVersion() != null
                            && !g.getTargetVersion().equals(match.getTargetVersion())
                            && TaggerVersionCompare.compare(g.getTargetVersion(), match.getTargetVersion()) < 0);

            TaggerClipTagGapDO gap = new TaggerClipTagGapDO();
            gap.setClipNo(clipNo);
            gap.setTaggerId(match.getTaggerId());
            gap.setGapType(gapType(status));
            gap.setTargetVersion(match.getTargetVersion());
            gap.setSourceType(resolved.getSourceType());
            gap.setClipCreatedAt(resolved.getClipCreatedAt());
            pendingInserts.put(gapKey, gap);
            if (hasLowerVersionRow) {
                newVersionRowKeys.add(gapKey);
            }
        }

        if (cleanup) {
            cleanupObsolete(existingGaps, stillNeeded, summary);
        }
    }

    /**
     * 页内待写入缺口分块批量 insertIgnore：RETURNING 返回的行为新增（区分新版本行）并计入跨度，
     * 未返回的为 UK 冲突（同版本行已存在，归属 / 失败状态 / 在途目标一律不覆盖，D-02 规则 2）；
     * 单块写入失败整块逐项记待复核，不阻断其余块（D-02 部分进度）。
     */
    private void flushInserts(Map<String, TaggerClipTagGapDO> pendingInserts, Set<String> newVersionRowKeys,
                              TaggerGapReconcileRespVO summary, Map<String, TaggerGapSpanBO> spanOut) {
        List<TaggerClipTagGapDO> gaps = new ArrayList<>(pendingInserts.values());
        for (int i = 0; i < gaps.size(); i += INSERT_CHUNK_SIZE) {
            List<TaggerClipTagGapDO> chunk = gaps.subList(i, Math.min(i + INSERT_CHUNK_SIZE, gaps.size()));
            Map<String, Long> insertedIdByKey;
            try {
                insertedIdByKey = clipTagGapRepository.insertIgnoreReturning(chunk).stream()
                        .collect(Collectors.toMap(g -> gapKey(g.getClipNo(), g.getTaggerId(), g.getTargetVersion()),
                                TaggerClipTagGapDO::getId, (a, b) -> a));
            } catch (Exception e) {
                for (TaggerClipTagGapDO gap : chunk) {
                    summary.incNeedsReview();
                    summary.getNeedsReviewClipNos().add(gap.getClipNo());
                }
                log.warn("[TaggerGapReconcileService] 缺口批量写入异常，整块记待复核, chunkSize={}", chunk.size(), e);
                continue;
            }
            for (TaggerClipTagGapDO gap : chunk) {
                String gapKey = gapKey(gap.getClipNo(), gap.getTaggerId(), gap.getTargetVersion());
                Long id = insertedIdByKey.get(gapKey);
                if (id == null) {
                    summary.incAlreadyExists();
                    continue;
                }
                gap.setId(id);
                if (newVersionRowKeys.contains(gapKey)) {
                    summary.incNewVersionRow();
                } else {
                    summary.incInsertedNew();
                }
                recordSpan(spanOut, gap);
            }
        }
    }

    /** 聚合本批新插入缺口的 (tagger, version) → 数量与 gap id 跨度（id 为 bigserial，单调≈生成时间） */
    private static void recordSpan(Map<String, TaggerGapSpanBO> spanOut, TaggerClipTagGapDO gap) {
        if (spanOut == null || gap.getId() == null) {
            return;
        }
        TaggerGapSpanBO span = spanOut.computeIfAbsent(key(gap.getTaggerId(), gap.getTargetVersion()), k -> {
            TaggerGapSpanBO s = new TaggerGapSpanBO();
            s.setTaggerId(gap.getTaggerId());
            s.setTargetVersion(gap.getTargetVersion());
            return s;
        });
        span.setCount(span.getCount() + 1);
        span.setMinId(Math.min(span.getMinId(), gap.getId()));
        span.setMaxId(Math.max(span.getMaxId(), gap.getId()));
    }

    /**
     * 清理无主多余行（D-02 规则 5 / D-03）：既有行中不在当前需求集 {@code stillNeeded} 内的（含旧版本、已不适用），
     * 仅当无主（task_id IS NULL，SQL 层兜底）才删除；已认领 / 在途行执行权由任务闭环释放，对账不改写。
     */
    private void cleanupObsolete(List<TaggerClipTagGapDO> existingGaps, Set<String> stillNeeded,
                                 TaggerGapReconcileRespVO summary) {
        for (TaggerClipTagGapDO gap : existingGaps) {
            if (gap.getTaskId() != null) {
                // 已认领 / 在途：不由对账改写（D-03）
                continue;
            }
            if (stillNeeded.contains(key(gap.getTaggerId(), gap.getTargetVersion()))) {
                continue;
            }
            if (clipTagGapRepository.deleteOwnerlessById(gap.getId()) > 0) {
                summary.incCleaned();
            }
        }
    }

    /** 缺口类型：无达成态 = MISSING；有达成态但版本落后 = STALE（D-06 / §4.4） */
    private static String gapType(TaggerClipTagStatusDO status) {
        if (status == null || status.getAchievedVersion() == null) {
            return TaggerGapTypeEnum.MISSING.name();
        }
        return TaggerGapTypeEnum.STALE.name();
    }

    private static String key(Long taggerId, String targetVersion) {
        return taggerId + "#" + targetVersion;
    }

    /** 缺口行 UK (clip_no, tagger_id, target_version) 的内存键 */
    private static String gapKey(String clipNo, Long taggerId, String targetVersion) {
        return clipNo + "#" + key(taggerId, targetVersion);
    }

    // ============ 数仓结构化候选对接入口（D-02 / D-03） ============

    /**
     * 导入数仓结构化缺口候选清单（D-02 规则 1~5）。
     * <p>
     * 数仓 T+1 发现缺口后以 {@link WarehouseGapCandidate} 列表推送，应用侧按当前配置逐项复核后
     * 增量补入无主待处理缺口。遵守与 {@link #importCandidates} 完全相同的 D-02/D-03 不变量：
     * <ul>
     *   <li>仅 insertIgnore，绝不覆盖既有归属 / 失败 / 在途字段；</li>
     *   <li>已达成项跳过，候选版本高于既有行时新增一行，旧版本行不改写；</li>
     *   <li>clip 不存在 / 读取失败记为待复核，不当成已覆盖或确认删除。</li>
     * </ul>
     * <p>
     * <b>数仓侧实际 SQL 暂未对接（SELECT 查询留空），本方法作为应用侧消费入口先行就绪。</b>
     *
     * @param snapshotId 数仓快照标识（留痕 / 日志）
     * @param candidates 数仓返回的缺口候选列表
     * @param cleanup    是否清理无主多余行（默认 false）
     * @return 互斥处理结论摘要
     */
    public TaggerGapReconcileRespVO importWarehouseCandidates(String snapshotId,
                                                              List<WarehouseGapCandidate> candidates,
                                                              boolean cleanup) {
        if (candidates == null || candidates.isEmpty()) {
            throw new ServiceException(TaggerErrorCodes.PARAM_INVALID, "数仓候选列表不能为空");
        }
        TaggerGapReconcileRespVO summary = new TaggerGapReconcileRespVO();
        summary.setSnapshotId(snapshotId);
        summary.setTotalCandidates(candidates.size());

        for (WarehouseGapCandidate candidate : candidates) {
            if (candidate.getClipNo() == null || candidate.getClipNo().isBlank()
                    || candidate.getTaggerId() == null || candidate.getVersion() == null) {
                summary.incNeedsReview();
                summary.getNeedsReviewClipNos().add(candidate.getClipNo());
                continue;
            }
            try {
                reconcileOneWarehouseCandidate(candidate, cleanup, summary);
            } catch (ServiceException e) {
                summary.incNeedsReview();
                summary.getNeedsReviewClipNos().add(candidate.getClipNo());
                log.info("[TaggerGapReconcileService] 数仓候选待复核, clipNo={}, taggerId={}, reason={}",
                        candidate.getClipNo(), candidate.getTaggerId(), e.getMessage());
            } catch (Exception e) {
                summary.incNeedsReview();
                summary.getNeedsReviewClipNos().add(candidate.getClipNo());
                log.warn("[TaggerGapReconcileService] 数仓候选处理异常，记待复核, clipNo={}, taggerId={}",
                        candidate.getClipNo(), candidate.getTaggerId(), e);
            }
        }
        log.info("[TaggerGapReconcileService] 数仓结构化对账完成, snapshotId={}, summary={}", snapshotId, summary);
        return summary;
    }

    /**
     * 单条数仓候选复核与补入：
     * <ol>
     *   <li>按 achieved 判定：已达成（achieved >= candidate.version）则跳过；</li>
     *   <li>按 UK (clip_no, tagger_id, target_version) insertIgnore 补入无主缺口；</li>
     *   <li>可选清理：同 (clip, tagger) 无主旧版本行。</li>
     * </ol>
     */
    private void reconcileOneWarehouseCandidate(WarehouseGapCandidate candidate, boolean cleanup,
                                                 TaggerGapReconcileRespVO summary) {
        String clipNo = candidate.getClipNo();
        Long taggerId = candidate.getTaggerId();
        String targetVersion = candidate.getVersion();

        // 查 achieved 判定是否已达成
        TaggerClipTagStatusDO status = clipTagStatusRepository.selectByClipNoAndTaggerId(clipNo, taggerId);
        if (TaggerGapLedgerService.isCovered(status, targetVersion)) {
            summary.incAlreadyAchieved();
            return;
        }

        // 既有同 (clip, tagger) 的缺口行（含各版本）
        List<TaggerClipTagGapDO> existingGaps = clipTagGapRepository.selectByClipNo(clipNo);
        boolean hasLowerVersionRow = existingGaps.stream().anyMatch(g ->
                g.getTaggerId().equals(taggerId)
                        && g.getTargetVersion() != null
                        && !g.getTargetVersion().equals(targetVersion)
                        && TaggerVersionCompare.compare(g.getTargetVersion(), targetVersion) < 0);

        TaggerClipTagGapDO gap = new TaggerClipTagGapDO();
        gap.setClipNo(clipNo);
        gap.setTaggerId(taggerId);
        gap.setGapType(gapType(status));
        gap.setTargetVersion(targetVersion);
        gap.setSourceType(candidate.getSourceType());
        gap.setClipCreatedAt(candidate.getClipCreatedAt());
        int inserted = clipTagGapRepository.insertIgnore(gap);
        if (inserted > 0) {
            if (hasLowerVersionRow) {
                summary.incNewVersionRow();
            } else {
                summary.incInsertedNew();
            }
        } else {
            summary.incAlreadyExists();
        }

        if (cleanup) {
            // 清理同 (clip, tagger) 无主且非当前目标版本的旧行
            Set<String> needed = Set.of(key(taggerId, targetVersion));
            for (TaggerClipTagGapDO existing : existingGaps) {
                if (existing.getTaskId() != null) {
                    continue;
                }
                if (!existing.getTaggerId().equals(taggerId)) {
                    continue;
                }
                if (needed.contains(key(existing.getTaggerId(), existing.getTargetVersion()))) {
                    continue;
                }
                if (clipTagGapRepository.deleteOwnerlessById(existing.getId()) > 0) {
                    summary.incCleaned();
                }
            }
        }
    }

    // ============ 条件导入（按 dm_clip 条件批量圈选已标准化 clip） ============

    /**
     * 条件导入预览计数（无副作用）：统计筛选条件命中的已标准化 clip 数，并与单次导入上限比对。
     */
    public TaggerGapImportPreviewRespVO previewByCondition(TaggerGapImportFilterReqVO filter) {
        if (filter == null) {
            throw new ServiceException(TaggerErrorCodes.PARAM_INVALID, "筛选条件不能为空");
        }
        long matched = clipRepository.selectCountByConditions(buildConditions(filter), null);
        int maxClips = taggerProperties.getGapImport().getMaxClips();
        TaggerGapImportPreviewRespVO resp = new TaggerGapImportPreviewRespVO();
        resp.setMatchedClipCount(matched);
        resp.setMaxClips(maxClips);
        resp.setExceeded(matched > maxClips);
        return resp;
    }

    /**
     * 条件导入（同步执行，带 clip 数上限，D-02/D-03 不变量与 {@link #importCandidates} 完全一致）：
     * 按 dm_clip 条件页码分页（LIMIT/OFFSET，ORDER BY id）单步直查已标准化 clip（STANDARDIZED 由 SQL 固定下推），
     * 各页并行复核导入缺口（每页各语句自动提交，不包大事务，支持部分进度与重复重放），
     * 全部页完成后汇总并按 (tagger, targetVersion) 扇出 BACKFILL 补扫作业。
     * <p>
     * 页数在入口按 count 冻结（count 预检已保证命中数不超上限），页码独立可跳取，页任务互不依赖可并行执行。
     * 扇出只覆盖本次新插入的缺口：冻结分母取其 gap id 跨度 [minId, maxId]（bigserial 单调），UK 冲突的
     * 已存在行不进跨度，重复导入不会再次扇出。跨度是 id 区间而非集合，导入期间同 (tagger, version) 的
     * 并发写入若落在区间内会一并补扫。
     * <p>
     * 入口 count 超限直接拒绝（GAP_IMPORT_LIMIT_EXCEEDED，拒绝非截断）。单页查询 / 复核异常不抛错：
     * 返回 aborted 与 QUERY_FAILED，其余已成功处理的页照常汇总并扇出（D-02 部分进度）。
     */
    public TaggerGapConditionImportRespVO importByCondition(TaggerGapConditionImportReqVO request, String operator) {
        if (request == null || request.getFilter() == null) {
            throw new ServiceException(TaggerErrorCodes.PARAM_INVALID, "筛选条件不能为空");
        }
        TaggerGapImportFilterReqVO filter = request.getFilter();
        int maxClips = taggerProperties.getGapImport().getMaxClips();
        int pageSize = Math.max(1, taggerProperties.getGapImport().getPageSize());

        // 入口 count 预检：超限拒绝；命中数同时冻结分页页数
        long matched = clipRepository.selectCountByConditions(buildConditions(filter), null);
        if (matched > maxClips) {
            throw new ServiceException(TaggerErrorCodes.GAP_IMPORT_LIMIT_EXCEEDED,
                    "命中 " + matched + " 个 clip，超过单次上限 " + maxClips + "，请收窄筛选条件");
        }

        TaggerGapConditionImportRespVO resp = new TaggerGapConditionImportRespVO();
        TaggerGapReconcileRespVO summary = new TaggerGapReconcileRespVO();
        summary.setTotalCandidates((int) matched);
        resp.setSummary(summary);

        int pageCount = (int) ((matched + pageSize - 1) / pageSize);
        // 条件只读共享，页任务内各自拷贝后追加 offset/limit
        Map<String, Object> conditions = buildConditions(filter);
        List<CompletableFuture<PageImportResult>> futures = new ArrayList<>(pageCount);
        for (int page = 0; page < pageCount; page++) {
            int offset = page * pageSize;
            futures.add(CompletableFuture.supplyAsync(
                    () -> importPage(conditions, offset, pageSize), taggerGapImportExecutor));
        }

        Map<String, TaggerGapSpanBO> spanMap = new HashMap<>();
        for (CompletableFuture<PageImportResult> future : futures) {
            PageImportResult pageResult;
            try {
                pageResult = future.join();
            } catch (CompletionException e) {
                markAborted(resp, e.getCause() == null ? e : e.getCause());
                continue;
            }
            mergeSummary(summary, pageResult.summary);
            mergeSpans(spanMap, pageResult.spanMap);
            if (pageResult.error != null) {
                markAborted(resp, pageResult.error);
            }
        }
        log.info("[TaggerGapReconcileService] 条件导入完成, matched={}, pages={}, aborted={}, abortReason={}, summary={}",
                matched, pageCount, resp.isAborted(), resp.getAbortReason(), summary);

        resp.setJobs(fanOut(spanMap, request.getDispatchParams(), operator));
        truncateNeedsReview(summary);
        return resp;
    }

    /** 单页并行任务：单步直查条件页 clip（SQL 已固定 STANDARDIZED），页内摘要 / 跨度任务本地持有 */
    private PageImportResult importPage(Map<String, Object> conditions, int offset, int limit) {
        PageImportResult result = new PageImportResult();
        Map<String, Object> pageConditions = new HashMap<>(conditions);
        pageConditions.put("offset", offset);
        pageConditions.put("limit", limit);
        try {
            List<ClipDO> clips = clipRepository.selectClipsByConditions(pageConditions, null);
            reconcileClips(clips, false, result.summary, result.spanMap);
        } catch (Exception e) {
            result.error = e;
            log.warn("[TaggerGapReconcileService] 条件导入页查询/复核异常, offset={}, limit={}", offset, limit, e);
        }
        return result;
    }

    /** 标记条件导入中途终止（已成功页照常汇总并扇出） */
    private static void markAborted(TaggerGapConditionImportRespVO resp, Throwable cause) {
        resp.setAborted(true);
        resp.setAbortReason(ABORT_QUERY_FAILED);
        log.warn("[TaggerGapReconcileService] 条件导入页任务失败，返回已处理部分, reason={}", ABORT_QUERY_FAILED, cause);
    }

    /** 并行页摘要并入总摘要（页内 summary 为任务本地对象，无并发写） */
    private static void mergeSummary(TaggerGapReconcileRespVO target, TaggerGapReconcileRespVO page) {
        target.setInsertedNew(target.getInsertedNew() + page.getInsertedNew());
        target.setNewVersionRow(target.getNewVersionRow() + page.getNewVersionRow());
        target.setAlreadyExists(target.getAlreadyExists() + page.getAlreadyExists());
        target.setAlreadyAchieved(target.getAlreadyAchieved() + page.getAlreadyAchieved());
        target.setNotApplicable(target.getNotApplicable() + page.getNotApplicable());
        target.setNeedsReview(target.getNeedsReview() + page.getNeedsReview());
        target.setCleaned(target.getCleaned() + page.getCleaned());
        target.getNeedsReviewClipNos().addAll(page.getNeedsReviewClipNos());
    }

    /** 并行页跨度并入总跨度（同 (tagger, version) 数量相加、gap id 跨度取并） */
    private static void mergeSpans(Map<String, TaggerGapSpanBO> target, Map<String, TaggerGapSpanBO> page) {
        for (Map.Entry<String, TaggerGapSpanBO> entry : page.entrySet()) {
            target.merge(entry.getKey(), entry.getValue(), (left, right) -> {
                left.setCount(left.getCount() + right.getCount());
                left.setMinId(Math.min(left.getMinId(), right.getMinId()));
                left.setMaxId(Math.max(left.getMaxId(), right.getMaxId()));
                return left;
            });
        }
    }

    /** 单页并行任务结果容器：error 非空表示页任务失败（记 QUERY_FAILED，不影响其余页） */
    private static final class PageImportResult {

        private final TaggerGapReconcileRespVO summary = new TaggerGapReconcileRespVO();

        private final Map<String, TaggerGapSpanBO> spanMap = new HashMap<>();

        private Exception error;
    }

    /**
     * 扇出补扫作业（每命中 (tagger, targetVersion) 组一个 BACKFILL 作业行）：逐组独立处理，
     * 单项失败记 CREATE_FAILED 不阻断。tagger 缺失/未上线/未绑流水线/无 ACTIVE 记 TAGGER_UNAVAILABLE；
     * 导入后版本已切换记 VERSION_DRIFT（旧版本行留无主池，由 D-06/数仓对账承接）。
     */
    private List<TaggerGapConditionImportRespVO.DispatchJobItem> fanOut(Map<String, TaggerGapSpanBO> spanMap,
                                                                        TaggerGapImportDispatchParamsVO params,
                                                                        String operator) {
        List<TaggerGapConditionImportRespVO.DispatchJobItem> jobs = new ArrayList<>();
        if (spanMap == null || spanMap.isEmpty()) {
            return jobs;
        }
        for (TaggerGapSpanBO span : spanMap.values()) {
            TaggerGapConditionImportRespVO.DispatchJobItem item = new TaggerGapConditionImportRespVO.DispatchJobItem();
            item.setTaggerId(span.getTaggerId());
            item.setTargetVersion(span.getTargetVersion());
            item.setNewGapCount(span.getCount());
            jobs.add(item);
            try {
                TaggerDO tagger = taggerRepository.selectById(span.getTaggerId());
                if (tagger == null) {
                    item.setSkipped(true);
                    item.setSkipReason(SKIP_TAGGER_UNAVAILABLE);
                    continue;
                }
                item.setTaggerCode(tagger.getTaggerCode());
                item.setTaggerName(tagger.getTaggerName());
                if (!TaggerStatusEnum.ONLINE.name().equals(tagger.getStatus())
                        || tagger.getPipelineId() == null
                        || tagger.getVersionNo() == null) {
                    item.setSkipped(true);
                    item.setSkipReason(SKIP_TAGGER_UNAVAILABLE);
                    continue;
                }
                if (!tagger.getVersionNo().equals(span.getTargetVersion())) {
                    item.setSkipped(true);
                    item.setSkipReason(SKIP_VERSION_DRIFT);
                    log.info("[TaggerGapReconcileService] 扇出跳过（版本漂移）, taggerId={}, spanVersion={}, active={}",
                            span.getTaggerId(), span.getTargetVersion(), tagger.getVersionNo());
                    continue;
                }
                Long taskId = backfillTaskService.createBackfillTaskWithGapSpan(span.getTaggerId(),
                        TaggerTriggerModeEnum.MANUAL.name(),
                        params == null ? null : params.getBatchSize(),
                        params == null ? null : params.getRateLimit(),
                        params == null ? null : params.getDispatchTimeoutSec(),
                        operator != null && !operator.isBlank() ? operator : taggerProperties.getCreator(),
                        span.getMinId(), span.getMaxId());
                item.setTaskId(taskId);
                log.info("[TaggerGapReconcileService] 扇出补扫作业, taggerId={}, version={}, newGapCount={}, span=[{},{}], taskId={}",
                        span.getTaggerId(), span.getTargetVersion(), span.getCount(), span.getMinId(), span.getMaxId(), taskId);
            } catch (Exception e) {
                item.setSkipped(true);
                item.setSkipReason(SKIP_CREATE_FAILED);
                log.warn("[TaggerGapReconcileService] 扇出建作业失败, taggerId={}, version={}",
                        span.getTaggerId(), span.getTargetVersion(), e);
            }
        }
        return jobs;
    }

    /** 组装 dm_clip 条件筛选 Map（STANDARDIZED 服务端固定下推；时间已由 VO 校验可解析，非空才放入） */
    private Map<String, Object> buildConditions(TaggerGapImportFilterReqVO filter) {
        Map<String, Object> conditions = new HashMap<>();
        putTimeRange(conditions, "createTime", filter.getCreateTime());
        putTimeRange(conditions, "collectTime", filter.getCollectTime());
        conditions.put("clipNos", normalizeCodes(filter.getClipNos()));
        conditions.put("vehicleIds", normalizeCodes(filter.getVehicleIds()));
        conditions.put("standardizationStatus", ProcessStatusEnum.STANDARDIZED.name());
        return conditions;
    }

    /** 时间范围转 conditions 键（createTimeStart/End、collectTimeStart/End），成对解析失败侧不放（VO 已校验） */
    private static void putTimeRange(Map<String, Object> conditions, String keyPrefix, TimeRangeReqVO range) {
        if (range == null) {
            return;
        }
        Instant start = TaggerGapImportFilterReqVO.parseTime(range.getStart());
        Instant end = TaggerGapImportFilterReqVO.parseTime(range.getEnd());
        if (start != null) {
            conditions.put(keyPrefix + "Start", start.toString());
        }
        if (end != null) {
            conditions.put(keyPrefix + "End", end.toString());
        }
    }

    /** 批量编码归一化：trim / 去空 / 去重；全空返回 null（XML 侧跳过该条件） */
    private static List<String> normalizeCodes(List<String> codes) {
        if (codes == null) {
            return null;
        }
        List<String> normalized = codes.stream()
                .filter(c -> c != null && !c.isBlank())
                .map(String::trim)
                .distinct()
                .collect(Collectors.toList());
        return normalized.isEmpty() ? null : normalized;
    }

    /** 待复核明细响应截断（前 500 条，总数看 needsReview 计数） */
    private static void truncateNeedsReview(TaggerGapReconcileRespVO summary) {
        if (summary.getNeedsReviewClipNos().size() > NEEDS_REVIEW_DETAIL_LIMIT) {
            summary.setNeedsReviewClipNos(new ArrayList<>(
                    summary.getNeedsReviewClipNos().subList(0, NEEDS_REVIEW_DETAIL_LIMIT)));
        }
    }
}
