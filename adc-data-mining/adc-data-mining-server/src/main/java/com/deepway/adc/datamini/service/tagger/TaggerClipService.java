package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.enums.TaggerCoverageStateEnum;
import com.deepway.adc.datamini.enums.TaggerExecStatusEnum;
import com.deepway.adc.datamini.enums.TaggerProgressStateEnum;
import com.deepway.adc.datamini.controller.vo.tagger.ClipTagStatusRowRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerClipDetailRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerClipOverviewRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerClipStatusPageRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerClipStatusViewRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerClipTagHistoryRespVO;
import com.deepway.adc.datamini.dal.dataobject.ClipDO;
import com.deepway.adc.datamini.dal.dataobject.ClipTagStatusRowDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagHistoryDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagStatusDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.repository.TaggerRepository;
import com.deepway.adc.datamini.repository.ClipRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagStatusRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagHistoryRepository;
import com.deepway.adc.datamini.service.dto.tagger.RequirementMatchItem;
import com.deepway.adc.datamini.service.dto.tagger.RequirementResolveResult;
import com.deepway.adc.datamini.service.support.TaggerVersionCompare;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.BeanUtils;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Clip 打标查询服务（G3 Clip 查询页 / G5 Clip 详情页，模块 F）
 * <p>
 * 覆盖状态实时比对（§3.4 B，方案 D 双维度）：Requirement（判定引擎目标）与账本最新态联立得出，
 * coverageState 只读 A 组·达成态（"挂着哪个版本的标签"），progressState 只读 B 组·尝试态
 * （"最近一次尝试进展如何"），不落表、即查即算（与"账本是真相源"一致）。
 */
@Service
@RequiredArgsConstructor
public class TaggerClipService {

    /** 分页单页上限 */
    private static final int MAX_PAGE_SIZE = 100;

    private final ClipRepository clipRepository;
    private final TaggerClipTagStatusRepository clipTagStatusRepository;
    private final TaggerClipTagHistoryRepository clipTagHistoryRepository;
    private final RequirementResolver requirementResolver;
    private final TaggerRepository taggerRepository;

    /**
     * 打标最新态分页（G3 重构：直接以 tagger_clip_tag_status 行为主体，
     * join tagger/dm_clip 供列表直读；覆盖/进展的派生判定仍只在单 clip 详情视图做）
     */
    public TaggerClipStatusPageRespVO pageStatuses(String clipNo, Long taggerId, String attemptStatus,
                                                   int pageNo, int pageSize) {
        int size = Math.min(Math.max(pageSize, 1), MAX_PAGE_SIZE);
        int offset = Math.max(pageNo - 1, 0) * size;
        List<ClipTagStatusRowDO> rows = clipTagStatusRepository.selectStatusPage(clipNo, taggerId, attemptStatus, size, offset);
        long total = clipTagStatusRepository.countStatusPage(clipNo, taggerId, attemptStatus);
        TaggerClipStatusPageRespVO result = new TaggerClipStatusPageRespVO();
        result.setTotal(total);
        result.setRows(rows.stream().map(this::convertStatusRowToRespVO).collect(Collectors.toList()));
        return result;
    }

    /**
     * 单 clip 详情：打标状态 + 全部执行历史（G5 追溯）
     */
    public TaggerClipDetailRespVO detail(String clipNo, int historyLimit) {
        ClipDO clip = clipRepository.selectClipByClipNo(clipNo);
        TaggerClipDetailRespVO detail = new TaggerClipDetailRespVO();
        if (clip == null) {
            return detail;
        }
        detail.setClip(buildOverview(clip));
        int limit = Math.min(Math.max(historyLimit, 1), 200);
        List<TaggerClipTagHistoryDO> histories = clipTagHistoryRepository.selectPageByClip(clipNo, null, limit, 0);
        // 批量查 taggerName 供历史行填充
        Map<Long, String> taggerNameMap = buildTaggerNameMap(
                histories.stream().map(TaggerClipTagHistoryDO::getTaggerId).collect(Collectors.toSet()));
        detail.setHistory(histories.stream()
                .map(h -> convertHistoryToRespVO(h, taggerNameMap)).collect(Collectors.toList()));
        detail.setHistoryTotal(clipTagHistoryRepository.countByClip(clipNo, null));
        return detail;
    }

    /**
     * 单 clip 的 Fact × Requirement 比对（G4 单点判定复用）：
     * 以账本最新态（Fact，真相源）为主线真实展示打过/尝试过的 tagger，
     * Requirement（判定目标）用于选取覆盖比对基准并补充未打的缺口
     */
    private TaggerClipOverviewRespVO buildOverview(ClipDO clip) {
        TaggerClipOverviewRespVO overview = new TaggerClipOverviewRespVO();
        overview.setClipNo(clip.getClipNo());
        overview.setSourceType(clip.getSourceType());
        overview.setCreateTime(clip.getCreateTime());
        RequirementResolveResult resolved = requirementResolver.resolve(clip);
        Map<Long, RequirementMatchItem> matchByTagger = resolved.getMatched().stream()
                .collect(Collectors.toMap(RequirementMatchItem::getTaggerId, m -> m, (a, b) -> a));
        // 账本按 UK(clip_no, tagger_id) 去重防脏数据，LinkedHashMap 保持返回顺序
        Map<Long, TaggerClipTagStatusDO> statusByTagger = clipTagStatusRepository.selectByClipNo(clip.getClipNo()).stream()
                .collect(Collectors.toMap(TaggerClipTagStatusDO::getTaggerId, s -> s, (a, b) -> a, LinkedHashMap::new));
        // 孤儿 taggerId 可能不在 ONLINE 集合内，需批量回表查 code/名
        List<Long> orphanIds = statusByTagger.keySet().stream()
                .filter(id -> !matchByTagger.containsKey(id))
                .collect(Collectors.toList());
        Map<Long, TaggerDO> orphanTaggers = orphanIds.isEmpty()
                ? Collections.<Long, TaggerDO>emptyMap()
                : taggerRepository.selectByIds(orphanIds).stream()
                        .collect(Collectors.toMap(TaggerDO::getId, t -> t, (a, b) -> a));
        // 主线：账本有行的（打过的 / 尝试过的）逐行真实展示
        List<TaggerClipStatusViewRespVO> views = new ArrayList<>();
        for (TaggerClipTagStatusDO status : statusByTagger.values()) {
            TaggerClipStatusViewRespVO view = new TaggerClipStatusViewRespVO();
            fillView(view, status);
            view.setProgressState(computeProgressState(status));
            RequirementMatchItem match = matchByTagger.get(status.getTaggerId());
            if (match != null) {
                // Requirement 命中：以 ACTIVE 目标版本为基准实时比对
                fillRequirementView(view, match);
                view.setCoverageState(computeCoverageState(status, match.getTargetVersion()));
            } else {
                // 账本孤儿（下线 / scope 移除 / 版本废弃）：
                // 打过标的（有达成版本）按账本真实覆盖展示——挂着的标签是既成事实，不因 tagger 下线被 EXCLUDED 掩盖；
                // 从未成功的保留 EXCLUDED（已脱离适用范围、不再重试），MISSING 专属 Requirement 活跃缺口
                TaggerDO tagger = orphanTaggers.get(status.getTaggerId());
                view.setTaggerId(status.getTaggerId());
                view.setTaggerCode(tagger == null ? null : tagger.getTaggerCode());
                view.setTaggerName(tagger == null ? null : tagger.getTaggerName());
                view.setTargetVersion(status.getAttemptVersion());
                view.setCoverageState(status.getAchievedVersion() == null
                        ? TaggerCoverageStateEnum.EXCLUDED
                        : computeCoverageState(status, status.getAttemptVersion()));
            }
            views.add(view);
        }
        // 补充：Requirement 命中但账本无行的（没打过的，从未发起）→ MISSING
        for (RequirementMatchItem match : resolved.getMatched()) {
            if (statusByTagger.containsKey(match.getTaggerId())) {
                continue;
            }
            TaggerClipStatusViewRespVO view = new TaggerClipStatusViewRespVO();
            fillRequirementView(view, match);
            view.setCoverageState(TaggerCoverageStateEnum.MISSING);
            views.add(view);
        }
        overview.setStatuses(views);
        return overview;
    }

    /** 最新态 → 视图字段搬运（A 组达成态 + B 组尝试态，方案 D；attemptVersion/updatedAt 供合并展示），
     * 仅对账本已存在的非空行调用 */
    private void fillView(TaggerClipStatusViewRespVO view, TaggerClipTagStatusDO status) {
        view.setAchievedVersion(status.getAchievedVersion());
        view.setAchievedAt(status.getAchievedAt());
        view.setAttemptVersion(status.getAttemptVersion());
        view.setAttemptStatus(status.getAttemptStatus());
        view.setAttemptErrorCode(status.getAttemptErrorCode());
        view.setAttemptRunId(status.getAttemptRunId());
        view.setFailCount(status.getFailCount());
        view.setUpdatedAt(status.getUpdatedAt());
    }

    /** Requirement 命中项 → 视图基础字段（id/code/name/目标版本） */
    private void fillRequirementView(TaggerClipStatusViewRespVO view, RequirementMatchItem match) {
        view.setTaggerId(match.getTaggerId());
        view.setTaggerCode(match.getTaggerCode());
        view.setTaggerName(match.getTaggerName());
        view.setTargetVersion(match.getTargetVersion());
    }

    /**
     * 覆盖状态计算（§3.4 B，方案 D：只由 A 组·达成态算出，纯逻辑便于单测）：
     * achieved_version 为空 → MISSING（含从未发起与发起后未成功）；>= targetVersion → COVERED；否则 STALE。
     * 注意：账本孤儿（Requirement 未命中）无达成时由调用方直接判 EXCLUDED，不经本方法；
     * 孤儿有达成时以 attemptVersion（最近尝试目标）为基准复用本方法。
     * 尝试进展（在途/失败）由 {@link #computeProgressState} 单独表达，互不干扰。
     */
    static TaggerCoverageStateEnum computeCoverageState(TaggerClipTagStatusDO status, String targetVersion) {
        if (status == null || status.getAchievedVersion() == null) {
            return TaggerCoverageStateEnum.MISSING;
        }
        return TaggerVersionCompare.compare(status.getAchievedVersion(), targetVersion) >= 0
                ? TaggerCoverageStateEnum.COVERED : TaggerCoverageStateEnum.STALE;
    }

    /**
     * 尝试进展计算（方案 D 新增：只由 B 组·尝试态算出，纯逻辑便于单测）：
     * DISPATCHED / RUNNING / PENDING → IN_PROGRESS；FAILED / TIMEOUT / CANCELLED / SKIPPED → FAILED；
     * SUCCESS → OK；无行 / 无尝试记录 → null（从未发起）
     */
    static TaggerProgressStateEnum computeProgressState(TaggerClipTagStatusDO status) {
        if (status == null || status.getAttemptStatus() == null) {
            return null;
        }
        String attempt = status.getAttemptStatus();
        if (TaggerExecStatusEnum.SUCCESS.name().equals(attempt)) {
            return TaggerProgressStateEnum.OK;
        }
        if (TaggerExecStatusEnum.DISPATCHED.name().equals(attempt)
                || TaggerExecStatusEnum.RUNNING.name().equals(attempt)
                || TaggerExecStatusEnum.PENDING.name().equals(attempt)) {
            return TaggerProgressStateEnum.IN_PROGRESS;
        }
        // FAILED / TIMEOUT / CANCELLED / SKIPPED 均归"最近一次尝试失败"（失败可见性零损失，方案 D）
        return TaggerProgressStateEnum.FAILED;
    }

    // ==================== DO → VO 转换 ====================

    private ClipTagStatusRowRespVO convertStatusRowToRespVO(ClipTagStatusRowDO source) {
        ClipTagStatusRowRespVO target = new ClipTagStatusRowRespVO();
        BeanUtils.copyProperties(source, target);
        return target;
    }

    private TaggerClipTagHistoryRespVO convertHistoryToRespVO(TaggerClipTagHistoryDO source,
                                                              Map<Long, String> taggerNameMap) {
        TaggerClipTagHistoryRespVO target = new TaggerClipTagHistoryRespVO();
        BeanUtils.copyProperties(source, target);
        target.setTaggerName(taggerNameMap.get(source.getTaggerId()));
        return target;
    }

    /**
     * 批量查 taggerId → taggerName
     */
    private Map<Long, String> buildTaggerNameMap(Iterable<Long> taggerIds) {
        List<Long> ids = new ArrayList<>();
        taggerIds.forEach(ids::add);
        if (ids.isEmpty()) {
            return Collections.emptyMap();
        }
        return taggerRepository.selectByIds(ids).stream()
                .collect(Collectors.toMap(TaggerDO::getId, TaggerDO::getTaggerName, (a, b) -> a));
    }
}
