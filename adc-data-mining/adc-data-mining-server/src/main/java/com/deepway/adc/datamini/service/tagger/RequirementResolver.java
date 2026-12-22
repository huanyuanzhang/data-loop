package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerErrorCodes;
import com.deepway.adc.datamini.enums.TaggerStatusEnum;
import com.deepway.adc.datamini.dal.dataobject.ClipDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerScopeDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerVersionDO;
import com.deepway.adc.datamini.dal.mapper.*;
import com.deepway.adc.datamini.repository.TaggerScopeRepository;
import com.deepway.adc.datamini.repository.ClipRepository;
import com.deepway.adc.datamini.repository.TaggerRepository;
import com.deepway.adc.datamini.repository.TaggerVersionRepository;
import com.deepway.adc.datamini.service.dto.tagger.RequirementMatchItem;
import com.deepway.adc.datamini.service.dto.tagger.RequirementResolveResult;
import com.deepway.adc.datamini.service.dto.tagger.RequirementUnmatchItem;
import com.deepway.adc.framework.common.exception.ServiceException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Requirement 判定引擎（设计文档 §3.6）
 * <p>
 * 判定"一个 clip 应当被哪些 tagger 以哪个目标版本打标"，三级逐步收敛：
 * <ol>
 *   <li>Step 1：取全部 ONLINE tagger（下线的 tagger 不再派生新缺口）</li>
 *   <li>Step 2：scope 过滤——存在 enabled 规则且 source_type 匹配 + 创建时间落在生效时间窗内</li>
 *   <li>Step 3：目标版本——tagger 必须有 ACTIVE 版本（发起时作为声明版本，§6 防线①②）</li>
 * </ol>
 * 命中列表供缺口写入；未命中及原因供单 clip 判定接口（G4）解释"为什么不打标"。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class RequirementResolver {

    private final ClipRepository clipRepository;
    private final TaggerRepository taggerRepository;
    private final TaggerScopeRepository taggerScopeRepository;
    private final TaggerVersionRepository taggerVersionRepository;

    /**
     * 单 clip 判定（clip 不存在抛 CLIP_NOT_FOUND，由调用方决定重试或忽略）
     */
    public RequirementResolveResult resolve(String clipNo) {
        ClipDO clip = clipRepository.selectClipByClipNo(clipNo);
        if (clip == null) {
            throw new ServiceException(TaggerErrorCodes.CLIP_NOT_FOUND, "clip 不存在: " + clipNo);
        }
        return resolve(clip);
    }

    /**
     * 判定核心（已持有 clip 属性时复用，供缺口写入链路避免二次回表）
     */
    public RequirementResolveResult resolve(ClipDO clip) {
        return resolveAll(List.of(clip)).get(clip.getClipNo());
    }

    /**
     * 批量判定（页级复用）：三级判定配置只加载一次（3 次查询/页），逐 clip 走纯函数匹配，
     * 消除批量导入链路逐 clip 调用 {@link #resolve(ClipDO)} 的配置查询 N+1。
     * 与逐 clip {@link #resolve(ClipDO)} 逐项等价（Step 3 查询范围放宽为"有 scope 的 tagger"超集，
     * 结果不受影响），返回 map 键为 clipNo。
     */
    public Map<String, RequirementResolveResult> resolveAll(List<ClipDO> clips) {
        if (clips == null || clips.isEmpty()) {
            return Map.of();
        }
        Map<String, RequirementResolveResult> results = new LinkedHashMap<>();

        // Step 1：ONLINE tagger（页级一次）
        List<TaggerDO> onlineTaggers = taggerRepository.selectByStatus(TaggerStatusEnum.ONLINE.name());
        if (onlineTaggers.isEmpty()) {
            for (ClipDO clip : clips) {
                results.put(clip.getClipNo(), baseResult(clip));
            }
            return results;
        }
        List<Long> taggerIds = onlineTaggers.stream().map(TaggerDO::getId).collect(Collectors.toList());
        Map<Long, TaggerDO> taggerMap = onlineTaggers.stream()
                .collect(Collectors.toMap(TaggerDO::getId, t -> t, (a, b) -> a));

        // Step 2：启用中的适用规则（页级一次）
        Map<Long, List<TaggerScopeDO>> scopesByTagger = taggerScopeRepository
                .selectEnabledByTaggerIds(taggerIds).stream()
                .collect(Collectors.groupingBy(TaggerScopeDO::getTaggerId));

        // Step 3：ACTIVE 版本（页级一次，按"有 scope 的 tagger"超集加载——
        // 单 clip 场景下逐 clip 的 scoped 集合是该超集的子集，判定结果等价）
        List<Long> scopedTaggerIds = new ArrayList<>();
        for (Long taggerId : taggerIds) {
            if (scopesByTagger.containsKey(taggerId)) {
                scopedTaggerIds.add(taggerId);
            }
        }
        Map<Long, TaggerVersionDO> activeByTagger = scopedTaggerIds.isEmpty() ? Map.of()
                : taggerVersionRepository.selectActiveByTaggerIds(scopedTaggerIds).stream()
                .collect(Collectors.toMap(TaggerVersionDO::getTaggerId, v -> v, (a, b) -> a));

        for (ClipDO clip : clips) {
            results.put(clip.getClipNo(), resolveWith(clip, taggerIds, taggerMap, scopesByTagger, activeByTagger));
        }
        return results;
    }

    /** 仅含 clip 基础属性、无命中无未命中的空判定结果（ONLINE tagger 为空时的整页结果） */
    private static RequirementResolveResult baseResult(ClipDO clip) {
        RequirementResolveResult result = new RequirementResolveResult();
        result.setClipNo(clip.getClipNo());
        result.setSourceType(clip.getSourceType());
        result.setClipCreatedAt(toLocalDateTime(clip.getCreateTime()));
        return result;
    }

    /** 单 clip 判定匹配（配置已页级预加载，纯匹配逻辑，与原逐 clip 三级收敛逐分支一致） */
    private RequirementResolveResult resolveWith(ClipDO clip, List<Long> taggerIds, Map<Long, TaggerDO> taggerMap,
                                                 Map<Long, List<TaggerScopeDO>> scopesByTagger,
                                                 Map<Long, TaggerVersionDO> activeByTagger) {
        RequirementResolveResult result = baseResult(clip);

        List<Long> scopedTaggerIds = new ArrayList<>();
        for (Long taggerId : taggerIds) {
            List<TaggerScopeDO> scopes = scopesByTagger.getOrDefault(taggerId, Collections.emptyList());
            if (scopes.isEmpty()) {
                result.getUnmatched().add(new RequirementUnmatchItem(taggerId,
                        taggerMap.get(taggerId).getTaggerCode(), taggerMap.get(taggerId).getTaggerName(),
                        RequirementUnmatchItem.REASON_SCOPE_NOT_MATCHED));
                continue;
            }
            boolean anyScopeHit = scopes.stream().anyMatch(s -> matchesClip(result, s));
            if (anyScopeHit) {
                scopedTaggerIds.add(taggerId);
            } else {
                // 规则存在但来源/时间窗都不命中：区分原因便于排查（通配规则也按来源命中论，仅时间窗可致未中）
                boolean timeWindowMiss = scopes.stream().anyMatch(s ->
                        result.getSourceType() != null
                                && (TaggerScopeDO.SOURCE_TYPE_ALL.equals(s.getSourceType())
                                || result.getSourceType().equals(s.getSourceType())));
                result.getUnmatched().add(new RequirementUnmatchItem(taggerId,
                        taggerMap.get(taggerId).getTaggerCode(), taggerMap.get(taggerId).getTaggerName(),
                        timeWindowMiss ? RequirementUnmatchItem.REASON_TIME_WINDOW_OUT
                                : RequirementUnmatchItem.REASON_SCOPE_NOT_MATCHED));
            }
        }
        if (scopedTaggerIds.isEmpty()) {
            return result;
        }

        for (Long taggerId : scopedTaggerIds) {
            TaggerVersionDO active = activeByTagger.get(taggerId);
            if (active == null) {
                result.getUnmatched().add(new RequirementUnmatchItem(taggerId,
                        taggerMap.get(taggerId).getTaggerCode(), taggerMap.get(taggerId).getTaggerName(),
                        RequirementUnmatchItem.REASON_NO_ACTIVE_VERSION));
                continue;
            }
            result.getMatched().add(new RequirementMatchItem(taggerId,
                    taggerMap.get(taggerId).getTaggerCode(), taggerMap.get(taggerId).getTaggerName(),
                    active.getVersion()));
        }
        return result;
    }

    /**
     * scope 是否命中该 clip：来源类型为通配 ALL 或相等 + 创建时间落在时间窗内（NULL 端不限，闭区间）
     */
    private boolean matchesClip(RequirementResolveResult result, TaggerScopeDO scope) {
        if (result.getSourceType() == null
                || (!TaggerScopeDO.SOURCE_TYPE_ALL.equals(scope.getSourceType())
                && !result.getSourceType().equals(scope.getSourceType()))) {
            return false;
        }
        return withinWindow(result.getClipCreatedAt(), scope.getEffectiveFrom(), scope.getEffectiveTo());
    }

    /**
     * 时间窗判定（纯函数，便于单测）：from ≤ t ≤ to，任一端 NULL 表示不限
     */
    public static boolean withinWindow(LocalDateTime t, LocalDateTime from, LocalDateTime to) {
        if (t == null) {
            // clip 无创建时间时不套时间窗（视为不限），避免配置窗口后全部静默漏标
            return true;
        }
        if (from != null && t.isBefore(from)) {
            return false;
        }
        return to == null || !t.isAfter(to);
    }

    private static LocalDateTime toLocalDateTime(Instant instant) {
        if (instant == null) {
            return null;
        }
        return LocalDateTime.ofInstant(instant, ZoneId.systemDefault());
    }
}
