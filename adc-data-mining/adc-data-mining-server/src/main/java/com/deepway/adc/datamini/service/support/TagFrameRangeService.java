package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TagFrameRangeReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TagFrameRangeRespVO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagDefinitionDO;
import com.deepway.adc.datamini.repository.query.tag.TagFrameRangeQuery;
import com.deepway.adc.datamini.repository.tag.TagDefinitionRepository;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver.DtRange;
import com.deepway.adc.datamini.service.adapter.tagging.TagFrameRangeUnit;
import com.deepway.adc.datamini.service.adapter.tagging.TagFrameRangeUnitExtractor;
import com.deepway.adc.datamini.service.adapter.tagging.TagTableQueryStrategy;
import com.deepway.adc.datamini.service.adapter.tagging.TagTableQueryStrategyResolver;
import com.deepway.adc.datamini.service.dto.query.GuardedResult;
import com.deepway.adc.datamini.service.dto.query.TagScope;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_FRAME_RANGE_QUERY_FAILED;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;

/**
 * 标签条件命中首尾帧查询服务 — /clips/tagHitFrameRange 独立接口：传入一个 clipNo 与搜索接口同款条件
 * （collectTime + tagFilter），对该 clip 发起一次条件聚合（各单元 MIN/MAX(CASE WHEN …)）返回命中首尾帧；
 * 搜索接口 /clips/query 不再批量回填（原「本页 clipIds 批量补查回填」随接口拆分移除）；
 * 帧范围执行由标签策略多态提供（COMBINE 策略覆盖真实执行，其余策略基类默认返回空）
 * <ul>
 *   <li>statistics / MiningTask 不经过本服务</li>
 *   <li>EGO 单元跨 (clip_id, target_id) 行合并为一条；TARGET 单元按 target_id 分行返回（多目标多条），
 *       未命中任何非空 target 组时回退输出 NULL 组聚合（targetId=null）</li>
 *   <li>命中帧按 result_source 分组：同一 (单元, target) 的不同来源各返回一行（resultSource 字段），
 *       兜底 NULL 组判定同样按 (单元, 来源) 粒度进行</li>
 *   <li>标签名称从标签定义表一次批量查询；缺失回落 tagCode</li>
 *   <li>失败处理遵循熔断降级约束：guarded 失败（熔断/超时/异常）时禁止任何数据库查询降级，
 *       抛 ServiceException（30008），不查标签名称</li>
 * </ul>
 */
@Slf4j
@Component
public class TagFrameRangeService {

    /** 聚合列别名：u{n}_first / u{n}_last（大小写不敏感，兼容不同驱动的列标签行为） */
    private static final Pattern UNIT_COLUMN = Pattern.compile("(?i)u(\\d+)_(first|last)");

    @Resource
    private TagFrameRangeUnitExtractor unitExtractor;
    @Resource
    private TagTableQueryStrategyResolver strategyResolver;
    @Resource
    private DtRangeResolver dtRangeResolver;
    @Resource
    private QueryExecutor queryExecutor;
    @Resource
    private TagDefinitionRepository tagDefinitionRepository;

    /**
     * 查询单个 clip 的标签命中首尾帧。
     * 跳过条件（返回空列表，不发起查询）：无标签条件、无可计算单元、
     * dt 缺失、无可执行查询；非 COMBINE 策略无帧范围执行实现，
     * 查询默认返回空（不报错、不查标签名称）。
     * guarded 失败（熔断/超时/异常）抛 ServiceException（30008），禁止降级查库。
     */
    public List<TagFrameRangeRespVO> query(TagFrameRangeReqVO request) {
        List<ConditionGroupReqVO> tagFilter = request.getTagFilter();
        if (tagFilter == null || tagFilter.isEmpty()) {
            return List.of();
        }
        TagTableQueryStrategy strategy = strategyResolver.current();
        List<TagFrameRangeUnit> units = unitExtractor.extract(tagFilter);
        if (units.isEmpty()) {
            return List.of();
        }
        // 候选查询已因 dt 缺失拒绝（R1），collectTime 必填下此处防御性跳过
        DtRange dtRange = dtRangeResolver.resolve(request.getCollectTime());
        if (dtRange == null) {
            return List.of();
        }
        TagFrameRangeQuery query = strategy.buildFrameRangeQuery(units, List.of(request.getClipNo()), dtRange);
        if (query == null) {
            return List.of();
        }

        GuardedResult<List<LinkedHashMap<String, Object>>> guarded =
                queryExecutor.executeGuarded("tagging", () -> strategy.queryFrameRanges(query));
        if (!guarded.success()) {
            log.warn("[tag-frame-range] single clip evidence query failed: {}", guarded.error());
            throw exception(TAG_FRAME_RANGE_QUERY_FAILED, guarded.error());
        }
        if (guarded.value().isEmpty()) {
            return List.of();
        }

        Map<String, List<TagFrameRangeRespVO>> rangesByClip =
                assemble(units, guarded.value(), loadTagNames(units));
        return List.copyOf(rangesByClip.getOrDefault(request.getClipNo(), List.of()));
    }

    /**
     * 本次查询是否可获取条件命中首尾帧（本地判断，不发起任何查询）：
     * 策略支持帧范围执行（COMBINE）且请求含可计算标签单元。
     * /clips/query 据此回填 {@code tagFrameRangeAvailable}，前端决定是否展示单查入口按钮；
     * dt / clipNo 维度的可行性由单查接口自身校验，此处不重复判断。
     */
    public boolean available(List<ConditionGroupReqVO> tagFilter) {
        if (tagFilter == null || tagFilter.isEmpty()) {
            return false;
        }
        return strategyResolver.current().supportsFrameRangeQuery()
                && !unitExtractor.extract(tagFilter).isEmpty();
    }

    /**
     * 聚合宽行 → 响应对象：按列别名还原各单元首尾帧，
     * EGO 单元跨行取 min(first)/max(last)，TARGET 单元每个非空 target_id 一条，
     * 同一 (单元, target) 再按 result_source 分行（区分命中帧的标签来源）；
     * 该单元在该来源下未命中任何非空 target 组时回退输出 NULL 组的跨行聚合（targetId=null 兜底，
     * 兼容目标物标签冗余在无 target_id 行上的数据）；first/last 为 NULL（未命中）的单元不输出。
     * 结果按 unitNo、resultSource、firstFrameTs、targetId 排序。
     */
    private Map<String, List<TagFrameRangeRespVO>> assemble(List<TagFrameRangeUnit> units,
                                                            List<LinkedHashMap<String, Object>> rows,
                                                            Map<String, String> tagNameByCode) {
        Map<Integer, TagFrameRangeUnit> unitByNo = units.stream()
                .collect(Collectors.toMap(TagFrameRangeUnit::getUnitNo, u -> u));
        // clipId → unitNo → resultSource → [first, last]（EGO 跨行合并）
        Map<String, Map<Integer, Map<String, long[]>>> egoAcc = new HashMap<>();
        // clipId → unitNo → resultSource → targetId → [first, last]
        Map<String, Map<Integer, Map<String, Map<String, long[]>>>> targetAcc = new HashMap<>();
        // clipId → unitNo → resultSource → [first, last]：TARGET 命中在无 target_id 行上的兜底桶
        Map<String, Map<Integer, Map<String, long[]>>> targetNullAcc = new HashMap<>();

        for (LinkedHashMap<String, Object> row : rows) {
            String clipId = stringValue(row.get("clip_id"));
            if (clipId == null) {
                continue;
            }
            String targetId = stringValue(row.get("target_id"));
            String resultSource = stringValue(row.get("result_source"));
            for (Map.Entry<String, Object> entry : row.entrySet()) {
                Matcher matcher = UNIT_COLUMN.matcher(entry.getKey());
                if (!matcher.matches()) {
                    continue;
                }
                TagFrameRangeUnit unit = unitByNo.get(Integer.parseInt(matcher.group(1)));
                Long ts = toLong(entry.getValue());
                if (unit == null || ts == null) {
                    continue;
                }
                boolean isFirst = "first".equalsIgnoreCase(matcher.group(2));
                if (unit.getScope() == TagScope.TARGET) {
                    if (targetId == null) {
                        long[] acc = targetNullAcc
                                .computeIfAbsent(clipId, k -> new HashMap<>())
                                .computeIfAbsent(unit.getUnitNo(), k -> new HashMap<>())
                                .computeIfAbsent(resultSource, k -> new long[]{Long.MAX_VALUE, Long.MIN_VALUE});
                        acc[isFirst ? 0 : 1] = isFirst ? Math.min(acc[0], ts) : Math.max(acc[1], ts);
                        continue;
                    }
                    long[] acc = targetAcc
                            .computeIfAbsent(clipId, k -> new HashMap<>())
                            .computeIfAbsent(unit.getUnitNo(), k -> new HashMap<>())
                            .computeIfAbsent(resultSource, k -> new HashMap<>())
                            .computeIfAbsent(targetId, k -> new long[]{Long.MAX_VALUE, Long.MIN_VALUE});
                    acc[isFirst ? 0 : 1] = isFirst ? Math.min(acc[0], ts) : Math.max(acc[1], ts);
                } else {
                    long[] acc = egoAcc
                            .computeIfAbsent(clipId, k -> new HashMap<>())
                            .computeIfAbsent(unit.getUnitNo(), k -> new HashMap<>())
                            .computeIfAbsent(resultSource, k -> new long[]{Long.MAX_VALUE, Long.MIN_VALUE});
                    acc[isFirst ? 0 : 1] = isFirst ? Math.min(acc[0], ts) : Math.max(acc[1], ts);
                }
            }
        }

        Map<String, List<TagFrameRangeRespVO>> result = new HashMap<>();
        egoAcc.forEach((clipId, byUnit) -> byUnit.forEach((unitNo, bySource) ->
                bySource.forEach((source, acc) -> {
                    TagFrameRangeRespVO vo = toVo(unitByNo.get(unitNo), null, source, acc, tagNameByCode);
                    if (vo != null) {
                        result.computeIfAbsent(clipId, k -> new ArrayList<>()).add(vo);
                    }
                })));
        targetAcc.forEach((clipId, byUnit) -> byUnit.forEach((unitNo, bySource) ->
                bySource.forEach((source, byTarget) ->
                        byTarget.forEach((targetId, acc) -> {
                            TagFrameRangeRespVO vo = toVo(unitByNo.get(unitNo), targetId, source, acc, tagNameByCode);
                            if (vo != null) {
                                result.computeIfAbsent(clipId, k -> new ArrayList<>()).add(vo);
                            }
                        }))));
        targetNullAcc.forEach((clipId, byUnit) -> byUnit.forEach((unitNo, bySource) ->
                bySource.forEach((source, acc) -> {
                    Map<Integer, Map<String, Map<String, long[]>>> unitTargets =
                            targetAcc.getOrDefault(clipId, Map.of());
                    Map<String, Map<String, long[]>> targetsBySource = unitTargets.getOrDefault(unitNo, Map.of());
                    if (!targetsBySource.getOrDefault(source, Map.of()).isEmpty()) {
                        return;
                    }
                    TagFrameRangeRespVO vo = toVo(unitByNo.get(unitNo), null, source, acc, tagNameByCode);
                    if (vo != null) {
                        result.computeIfAbsent(clipId, k -> new ArrayList<>()).add(vo);
                    }
                })));
        result.values().forEach(list -> list.sort(Comparator
                .comparingInt(TagFrameRangeRespVO::getUnitNo)
                .thenComparing(vo -> vo.getResultSource() == null ? "" : vo.getResultSource())
                .thenComparing(vo -> vo.getFirstFrameTs() == null ? "" : vo.getFirstFrameTs())
                .thenComparing(vo -> vo.getTargetId() == null ? "" : vo.getTargetId())));
        return result;
    }

    private TagFrameRangeRespVO toVo(TagFrameRangeUnit unit, String targetId, String resultSource, long[] acc,
                                     Map<String, String> tagNameByCode) {
        if (acc[0] == Long.MAX_VALUE || acc[1] == Long.MIN_VALUE) {
            return null;
        }
        List<TagFrameRangeRespVO.TagItem> tags = unit.getLeafs().stream()
                .map(cond -> new TagFrameRangeRespVO.TagItem(
                        cond.getField(),
                        tagNameByCode.getOrDefault(cond.getField(), cond.getField()),
                        cond.getValue()))
                .toList();
        return new TagFrameRangeRespVO(unit.getUnitNo(), unit.getScope().name(), targetId, resultSource,
                tags, String.valueOf(acc[0]), String.valueOf(acc[1]));
    }

    /** 单元内全部叶子 tagCode → 标签名称（一次批量查询）；查询失败不影响帧范围返回 */
    private Map<String, String> loadTagNames(List<TagFrameRangeUnit> units) {
        List<String> tagCodes = units.stream()
                .flatMap(unit -> unit.getLeafs().stream())
                .map(ConditionReqVO::getField)
                .filter(Objects::nonNull)
                .distinct()
                .toList();
        if (tagCodes.isEmpty()) {
            return Map.of();
        }
        try {
            Map<String, String> names = new HashMap<>();
            for (TagDefinitionDO definition : tagDefinitionRepository.selectByTagDefinitionCodes(tagCodes)) {
                if (definition.getTagCode() != null && definition.getTagName() != null) {
                    names.put(definition.getTagCode(), definition.getTagName());
                }
            }
            return names;
        } catch (Exception e) {
            log.warn("[tag-frame-range] load tag names failed, fallback to tagCode: {}", e.getMessage());
            return Map.of();
        }
    }

    private String stringValue(Object value) {
        return value instanceof String s ? s : null;
    }

    private Long toLong(Object value) {
        return value instanceof Number number ? number.longValue() : null;
    }
}
