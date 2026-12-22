package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerErrorCodes;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerFailedGapPageRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerFailedGapRowVO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagGapDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagStatusDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerFailedGapRowDO;
import com.deepway.adc.datamini.enums.TaggerStatusEnum;
import com.deepway.adc.datamini.repository.TaggerClipTagGapRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagStatusRepository;
import com.deepway.adc.datamini.repository.TaggerRepository;
import com.deepway.adc.datamini.service.support.TaggerVersionCompare;
import com.deepway.adc.framework.common.exception.ServiceException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * FAILED 缺口人工处理服务（分页 / 删除 / 重试）：fail_count 达上限不再自动重试的行转本域人工兜底。
 * <p>
 * 删除仅滞留行（无主或挂终态任务且无 DISPATCHED 在途，滞留谓词 CAS 兜底），status 行不动——
 * fail_count 延续连续失败语义；重试 = 版本判定（与调度轮同口径：落后 / 数值相等但字符串不同的滞留行
 * 直接删行，等数仓每日全量重刷按当前 ACTIVE 重建；高于 ACTIVE 的异常行拒绝）+ 清零 fail_count + 立即
 * 认领进单个跨 tagger MANUAL RETRY 任务一次性放一起跑直接发起（复用统一失败重跑核心
 * {@link TaggerBackfillTaskService#createAndDispatchManualRetryTask}）。
 * 审计与业务同事务留痕（含旧 fail_count）。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class TaggerFailedGapService {

    /** 分页单页上限 */
    private static final int MAX_PAGE_SIZE = 200;

    /** 审计动作 */
    public static final String ACTION_FAILED_GAP_DELETE = "FAILED_GAP_DELETE";
    public static final String ACTION_FAILED_GAP_RETRY = "FAILED_GAP_RETRY";

    /** 审计对象类型 */
    public static final String TARGET_TAGGER_FAILED_GAP = "TAGGER_FAILED_GAP";

    private final TaggerClipTagGapRepository clipTagGapRepository;
    private final TaggerClipTagStatusRepository clipTagStatusRepository;
    private final TaggerRepository taggerRepository;
    private final TaggerBackfillTaskService backfillTaskService;
    private final TaggerAuditService auditService;

    /**
     * FAILED 缺口分页：id 倒序，taggerCode / clipNo / targetVersion / attemptStatus / errorCode 可选过滤；
     * taggerCode 先定位 tagger_id 再按 id 等值下推（编码未登记直接返回空页，不下推空条件以免误返全量），
     * 页内行再按 tagger_id 批查回填 taggerCode；
     * pageNo 小于 1 收敛为首页，pageSize 收敛到 [1, 200]，响应回显归一后分页参数与总页数。
     */
    public TaggerFailedGapPageRespVO pageFailedGaps(String taggerCode, String clipNo, String targetVersion,
                                                    String attemptStatus, String errorCode, int pageNo, int pageSize) {
        int size = Math.min(Math.max(pageSize, 1), MAX_PAGE_SIZE);
        int page = Math.max(pageNo, 1);
        String taggerCodeFilter = normalizeFilter(taggerCode);
        Long taggerId = null;
        if (taggerCodeFilter != null) {
            TaggerDO tagger = taggerRepository.selectByCode(taggerCodeFilter);
            if (tagger == null) {
                return emptyPage(page, size);
            }
            taggerId = tagger.getId();
        }
        String clipNoFilter = normalizeFilter(clipNo);
        String versionFilter = normalizeFilter(targetVersion);
        String attemptFilter = normalizeFilter(attemptStatus);
        String codeFilter = normalizeFilter(errorCode);
        int offset = (page - 1) * size;
        List<TaggerFailedGapRowDO> rows = clipTagGapRepository.pageFailedGaps(
                taggerId, clipNoFilter, versionFilter, attemptFilter, codeFilter, size, offset);
        long total = clipTagGapRepository.countFailedGaps(
                taggerId, clipNoFilter, versionFilter, attemptFilter, codeFilter);
        Map<Long, String> taggerCodes = loadTaggerCodes(rows);
        TaggerFailedGapPageRespVO resp = new TaggerFailedGapPageRespVO();
        resp.setPageNum(page);
        resp.setPageSize(size);
        resp.setTotal(total);
        resp.setTotalPages((total + size - 1) / size);
        resp.setRows(rows.stream().map(r -> toRespVO(r, taggerCodes)).collect(Collectors.toList()));
        return resp;
    }

    /** 页内 tagger_id 去重后一次批查回填编码（未登记行为 null），不联表也不逐行查库 */
    private Map<Long, String> loadTaggerCodes(List<TaggerFailedGapRowDO> rows) {
        List<Long> taggerIds = rows.stream()
                .map(TaggerFailedGapRowDO::getTaggerId)
                .filter(Objects::nonNull)
                .distinct()
                .collect(Collectors.toList());
        if (taggerIds.isEmpty()) {
            return Collections.emptyMap();
        }
        return taggerRepository.selectByIds(taggerIds).stream()
                .collect(Collectors.toMap(TaggerDO::getId, TaggerDO::getTaggerCode));
    }

    private static TaggerFailedGapPageRespVO emptyPage(int page, int size) {
        TaggerFailedGapPageRespVO resp = new TaggerFailedGapPageRespVO();
        resp.setPageNum(page);
        resp.setPageSize(size);
        resp.setTotal(0L);
        resp.setTotalPages(0L);
        resp.setRows(List.of());
        return resp;
    }

    /**
     * 删除 FAILED 缺口（仅滞留行）：批量复核存在性 → 逐行滞留谓词 CAS 删除（在途 / 被活跃任务认领拒删抛
     * {@link TaggerErrorCodes#FAILED_GAP_NOT_STRANDED}）→ 逐行审计。
     * status 行不动：fail_count 延续连续失败语义（同 (clip, tagger) 后续失败继续累计）。
     *
     * @return 实际删除行数
     */
    @Transactional(rollbackFor = Exception.class)
    public int deleteFailedGaps(List<Long> ids) {
        List<TaggerFailedGapRowDO> details = clipTagGapRepository.selectFailedGapDetails(ids);
        Set<Long> requestedIds = new LinkedHashSet<>(ids);
        int deleted = 0;
        for (Long id : requestedIds) {
            TaggerFailedGapRowDO detail = findById(details, id);
            if (detail == null) {
                throw new ServiceException(TaggerErrorCodes.FAILED_GAP_NOT_STRANDED,
                        "FAILED 缺口不存在或非 FAILED 行: " + id);
            }
            if (clipTagGapRepository.deleteStrandedById(id) == 0) {
                throw new ServiceException(TaggerErrorCodes.FAILED_GAP_NOT_STRANDED,
                        "FAILED 缺口非滞留（在途或被活跃任务认领），拒绝删除: id=" + id);
            }
            deleted++;
            auditService.record(ACTION_FAILED_GAP_DELETE, TARGET_TAGGER_FAILED_GAP, String.valueOf(id),
                    auditDetail(detail, null));
        }
        return deleted;
    }

    /**
     * 人工重试 FAILED 缺口：校验归属 tagger ONLINE + 已绑流水线 + 有 ACTIVE → 版本判定（与调度轮
     * {@code dispatchFailedRetryForTagger} 同口径：高于 ACTIVE 异常拒绝；落后或数值相等但字符串不同的
     * 滞留行直接删行——按字符串精确认领永不可承接，等数仓每日全量重刷按当前 ACTIVE 重建缺口）→
     * 其余行清零 fail_count（CAS 守卫：存在 DISPATCHED 在途尝试则中止）→ 统一建单个跨 tagger
     * MANUAL RETRY 任务（一次性放一起跑，不按 tagger 拆分）、逐行滞留谓词认领、按 pipeline 分组直接
     * 发起（ids ≤ 100 即单页）→ 审计（含旧 fail_count；版本落后删行含原因留痕）。
     *
     * @return 新建 MANUAL RETRY 任务 ID；所选行全部为版本落后已删除时返回 null（不建空任务）
     */
    @Transactional(rollbackFor = Exception.class)
    public Long retryFailedGaps(List<Long> ids) {
        String operator = auditService.currentOperator();
        List<TaggerFailedGapRowDO> details = clipTagGapRepository.selectFailedGapDetails(ids);
        if (details.isEmpty()) {
            throw new ServiceException(TaggerErrorCodes.FAILED_GAP_NOT_STRANDED,
                    "FAILED 缺口不存在或非 FAILED 行: " + ids);
        }
        Map<Long, TaggerDO> taggers = validateTaggers(details);

        // 版本判定（与调度轮同口径）：高于 ACTIVE 视为异常数据拒绝；落后 / 数值相等但字符串不同 → 删行
        List<TaggerFailedGapRowDO> retryable = new ArrayList<>(details.size());
        for (TaggerFailedGapRowDO row : details) {
            if (row.getTaggerId() == null) {
                // 无归属 tagger 的行无法判定版本，也不参与认领（与原候选过滤同口径）
                continue;
            }
            String activeVersion = taggers.get(row.getTaggerId()).getVersionNo();
            int cmp = TaggerVersionCompare.compare(row.getTargetVersion(), activeVersion);
            if (cmp > 0) {
                throw new ServiceException(TaggerErrorCodes.FAILED_GAP_VERSION_INVALID,
                        "FAILED 缺口 target_version 高于当前 ACTIVE（异常数据），拒绝人工重试: id=" + row.getId()
                                + ", target=" + row.getTargetVersion() + ", active=" + activeVersion);
            }
            if (cmp < 0 || !activeVersion.equals(row.getTargetVersion())) {
                if (clipTagGapRepository.deleteStrandedById(row.getId()) == 0) {
                    throw new ServiceException(TaggerErrorCodes.FAILED_GAP_NOT_STRANDED,
                            "版本落后缺口非滞留（在途或被活跃任务认领），中止人工重试: id=" + row.getId());
                }
                auditService.record(ACTION_FAILED_GAP_DELETE, TARGET_TAGGER_FAILED_GAP, String.valueOf(row.getId()),
                        supersededDeleteDetail(row, activeVersion));
            } else {
                retryable.add(row);
            }
        }
        if (retryable.isEmpty()) {
            log.info("[TaggerFailedGapService] 人工重试所选行全部为版本落后已删除，不建任务, ids={}", ids);
            return null;
        }

        // 清零 fail_count（CAS 守卫：0 行且 status 行存在 = 存在 DISPATCHED 在途，中止；无 status 行跳过）
        Set<String> resetEntities = new HashSet<>();
        for (TaggerFailedGapRowDO row : retryable) {
            String entityKey = row.getClipNo() + ":" + row.getTaggerId();
            if (!resetEntities.add(entityKey)) {
                continue;
            }
            int reset = clipTagStatusRepository.resetFailCountGuarded(row.getClipNo(), row.getTaggerId());
            if (reset == 0 && clipTagStatusRepository
                    .selectByClipNoAndTaggerId(row.getClipNo(), row.getTaggerId()) != null) {
                throw new ServiceException(TaggerErrorCodes.FAILED_GAP_NOT_STRANDED,
                        "FAILED 缺口存在在途尝试（DISPATCHED），中止人工重试: id=" + row.getId());
            }
        }

        // 统一建单个跨 tagger MANUAL RETRY 任务并发起（认领经滞留谓词 CAS，在途 / 已被并发认领行自动跳过）
        List<TaggerClipTagGapDO> candidates = retryable.stream()
                .map(r -> {
                    TaggerClipTagGapDO gap = new TaggerClipTagGapDO();
                    gap.setId(r.getId());
                    return gap;
                })
                .collect(Collectors.toList());
        Long taskId = backfillTaskService.createAndDispatchManualRetryTask(candidates, operator);

        for (TaggerFailedGapRowDO row : retryable) {
            auditService.record(ACTION_FAILED_GAP_RETRY, TARGET_TAGGER_FAILED_GAP, String.valueOf(row.getId()),
                    auditDetail(row, taskId));
        }
        return taskId;
    }

    /** 归属 tagger 批量校验：存在 + ONLINE + 已绑流水线 + 有 ACTIVE（与作业创建校验同源，错误码一致）；
     *  返回 taggerId → tagger，供重试前的版本判定与审计使用 */
    private Map<Long, TaggerDO> validateTaggers(List<TaggerFailedGapRowDO> details) {
        List<Long> taggerIds = details.stream()
                .map(TaggerFailedGapRowDO::getTaggerId)
                .filter(Objects::nonNull)
                .distinct()
                .collect(Collectors.toList());
        Map<Long, TaggerDO> taggers = taggerRepository.selectByIds(taggerIds).stream()
                .collect(Collectors.toMap(TaggerDO::getId, Function.identity()));
        for (Long taggerId : taggerIds) {
            TaggerDO tagger = taggers.get(taggerId);
            if (tagger == null) {
                throw new ServiceException(TaggerErrorCodes.TAGGER_NOT_FOUND, "tagger 不存在: " + taggerId);
            }
            if (!TaggerStatusEnum.ONLINE.name().equals(tagger.getStatus())) {
                throw new ServiceException(TaggerErrorCodes.TAGGER_STATE_INVALID,
                        "tagger 未上线: " + tagger.getTaggerCode());
            }
            if (tagger.getPipelineId() == null) {
                throw new ServiceException(TaggerErrorCodes.ONLINE_CHECK_FAILED,
                        "tagger 未绑定流水线: " + tagger.getTaggerCode());
            }
            if (tagger.getVersionNo() == null) {
                throw new ServiceException(TaggerErrorCodes.ONLINE_CHECK_FAILED,
                        "tagger 无 ACTIVE 版本: " + tagger.getTaggerCode());
            }
        }
        return taggers;
    }

    private static TaggerFailedGapRowDO findById(List<TaggerFailedGapRowDO> details, Long id) {
        for (TaggerFailedGapRowDO detail : details) {
            if (id.equals(detail.getId())) {
                return detail;
            }
        }
        return null;
    }

    private static Map<String, Object> auditDetail(TaggerFailedGapRowDO row, Long taskId) {
        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("clipNo", row.getClipNo());
        detail.put("taggerId", row.getTaggerId());
        detail.put("targetVersion", row.getTargetVersion());
        detail.put("oldFailCount", row.getFailCount());
        detail.put("attemptStatus", row.getAttemptStatus());
        detail.put("attemptErrorCode", row.getAttemptErrorCode());
        detail.put("taskId", row.getTaskId());
        if (taskId != null) {
            detail.put("retryTaskId", taskId);
        }
        return detail;
    }

    /** 版本落后删行审计明细：在删除明细基础上追加触发原因与当前 ACTIVE 版本 */
    private static Map<String, Object> supersededDeleteDetail(TaggerFailedGapRowDO row, String activeVersion) {
        Map<String, Object> detail = auditDetail(row, null);
        detail.put("reason", "VERSION_SUPERSEDED");
        detail.put("activeVersion", activeVersion);
        return detail;
    }

    /** 过滤值归一：null / 空白不下推（避免等值条件空串误匹配），其余去首尾空白 */
    private static String normalizeFilter(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private static TaggerFailedGapRowVO toRespVO(TaggerFailedGapRowDO row, Map<Long, String> taggerCodes) {
        TaggerFailedGapRowVO vo = new TaggerFailedGapRowVO();
        vo.setId(row.getId());
        vo.setClipNo(row.getClipNo());
        vo.setTaggerId(row.getTaggerId());
        vo.setTaggerCode(row.getTaggerId() == null ? null : taggerCodes.get(row.getTaggerId()));
        vo.setGapType(row.getGapType());
        vo.setTargetVersion(row.getTargetVersion());
        vo.setSourceType(row.getSourceType());
        vo.setClipCreatedAt(row.getClipCreatedAt());
        vo.setTaskId(row.getTaskId());
        vo.setLastTaskId(row.getLastTaskId());
        vo.setCreatedAt(row.getCreatedAt());
        vo.setUpdatedAt(row.getUpdatedAt());
        vo.setFailCount(row.getFailCount());
        vo.setAttemptStatus(row.getAttemptStatus());
        vo.setAttemptErrorCode(row.getAttemptErrorCode());
        vo.setTaskStatus(row.getTaskStatus());
        vo.setTaskType(row.getTaskType());
        return vo;
    }
}
