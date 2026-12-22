package com.deepway.adc.data.collection.service.tagging.support;

import com.deepway.adc.data.collection.dal.dataobject.tagging.TagClipDO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagPlanDO;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagRecordDO;
import com.deepway.adc.data.collection.enums.tagging.TagClipMatchStatusEnum;
import com.deepway.adc.data.collection.enums.tagging.TagMatchTriggerEnum;
import com.deepway.adc.data.collection.enums.tagging.TagResultWriteEnum;
import com.deepway.adc.data.collection.repository.tagging.TagPlanRepository;
import com.deepway.adc.data.collection.repository.tagging.TagRecordRepository;
import com.deepway.adc.data.collection.service.dto.tagging.ClipMatchResultDTO;
import com.deepway.adc.data.collection.service.dto.tagging.TagResultSourceExtDTO;
import com.deepway.adc.data.collection.service.dto.tagging.TagResultSourceRecordDTO;
import com.deepway.adc.datamini.api.tag.dto.TagResultSaveReqDTO;
import com.deepway.adc.datamini.enums.TagResultSourceEnum;
import com.deepway.adc.framework.common.util.json.JsonUtils;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * CLIP 打标匹配引擎（技术方案 3.2 / 3.3）。只算不写：输入一条 CLIP 台账与触发类型，
 * 输出待写入 mining 的结果行与台账状态字段，落库与 RPC 由 TagClipService 收口。
 *
 * <p>算法四步：
 * <ol>
 *   <li>粗筛候选：同车 + record_status=2 + deleted=0 + 绝对毫秒半开区间正重叠（不用业务日期，允许跨零点）。</li>
 *   <li>逐条算交集：交集 = [max(clip.start, rec.start), min(clip.end, rec.end))，长度 &gt; 0 才留。</li>
 *   <li>按 (tag_code, tag_value) 分组，组内把「相接或重叠」的交集合并成覆盖段，有空档就拆成多行，绝不外扩。</li>
 *   <li>每段产出一行结果：主贡献记录 = 段内重叠最长者（并列取 id 最小），source_id 指向它，source_ext 记全量贡献与覆盖率。</li>
 * </ol>
 * tag_tree_version 取主贡献记录所属计划的快照版本，保证结果与打标当时上线的标签树对齐。</p>
 */
@Component
@Slf4j
public class ClipMatchEngine {

    /** 默认置信度：人工打标视为确定，恒为 1。 */
    private static final double DEFAULT_CONFIDENCE = 1.0D;
    /** 覆盖率保留小数位。 */
    private static final int COVERAGE_SCALE = 4;
    /** 历史 Excel 导入打标记录的 creator，用它把结果来源区分为 DC_HISTORY_MANUAL。 */
    private static final String HISTORY_IMPORT_CREATOR = "history_import";

    @Resource
    private TagRecordRepository tagRecordRepository;
    @Resource
    private TagPlanRepository tagPlanRepository;

    /**
     * 对一条 CLIP 执行匹配计算。
     *
     * @param clip    已落库的 CLIP 台账，需含 clipId / vehicleNo / startTime / endTime / durationMs
     * @param trigger 触发类型，写入 source_ext.matchTrigger
     * @return 匹配结果：状态码、命中行数、失败原因、待写结果行
     */
    public ClipMatchResultDTO match(TagClipDO clip, TagMatchTriggerEnum trigger) {
        return match(clip, trigger, new HashMap<>(), null);
    }

    /** 批量入口传入批内共享的 ConcurrentMap，避免同一计划被每条 CLIP 重复查询。 */
    public ClipMatchResultDTO match(TagClipDO clip, TagMatchTriggerEnum trigger, Map<Long, String> planVersionCache) {
        return match(clip, trigger, planVersionCache, null);
    }

    /** 人工重匹配入口可传入原因，写入 source_ext 便于事后追溯。 */
    public ClipMatchResultDTO match(TagClipDO clip, TagMatchTriggerEnum trigger,
                                    Map<Long, String> planVersionCache, String rematchReason) {
        String clipId = clip.getClipId();
        log.info("[match] 开始匹配 CLIP，clipId={}, vehicleNo={}, clipStart={}, clipEnd={}, durationMs={}, trigger={}",
                clipId, clip.getVehicleNo(), clip.getStartTime(), clip.getEndTime(), clip.getDurationMs(), trigger.getCode());

        // 1. 粗筛候选记录（同车 + 已筛选 + 正重叠）。
        List<TagRecordDO> candidates = tagRecordRepository.selectMatchCandidates(clip.getVehicleNo(), clip.getStartTime(), clip.getEndTime());
        if (candidates == null || candidates.isEmpty()) {
            log.info("[match] CLIP 无候选记录，判为无命中，clipId={}", clipId);
            return ClipMatchResultDTO.noHit();
        }
        log.info("[match] 候选记录数={}, clipId={}", candidates.size(), clipId);

        // 2. 逐条算交集，按 (tag_code, tag_value) 分组。
        Map<String, List<Intersection>> groups = new LinkedHashMap<>();
        for (TagRecordDO record : candidates) {
            Intersection intersection = intersect(clip, record);
            if (intersection == null) {
                // 粗筛已保证正重叠，这里再兜一层，异常数据直接跳过并告警。
                log.warn("[match] 候选记录与 CLIP 无正交集，跳过，recordId={}, clipId={}", record.getId(), clipId);
                continue;
            }
            String groupKey = groupKey(record.getTagCode(), record.getTagValue());
            groups.computeIfAbsent(groupKey, k -> new ArrayList<>()).add(intersection);
        }
        if (groups.isEmpty()) {
            log.info("[match] 候选记录均无有效交集，判为无命中，clipId={}", clipId);
            return ClipMatchResultDTO.noHit();
        }

        // 3+4. 每组合并成覆盖段，每段产出一行结果。
        List<TagResultSaveReqDTO> results = new ArrayList<>();
        for (Map.Entry<String, List<Intersection>> entry : groups.entrySet()) {
            List<Segment> segments = mergeSegments(entry.getValue());
            for (Segment segment : segments) {
                TagResultSaveReqDTO row = buildResultRow(clip, trigger, segment, planVersionCache, rematchReason);
                results.add(row);
            }
        }

        ClipMatchResultDTO result = new ClipMatchResultDTO();
        result.setMatchStatus(TagClipMatchStatusEnum.MATCHED.getCode());
        result.setMatchTagCount(results.size());
        result.setMatchError("");
        result.setResults(results);
        log.info("[match] 匹配完成，clipId={}, 分组数={}, 结果行数={}", clipId, groups.size(), results.size());
        return result;
    }

    /** 计算单条记录与 CLIP 的交集；无正重叠返回 null。 */
    private Intersection intersect(TagClipDO clip, TagRecordDO record) {
        long overlapStart = Math.max(clip.getStartTime(), record.getStartTime());
        long overlapEnd = Math.min(clip.getEndTime(), record.getEndTime());
        if (overlapEnd <= overlapStart) {
            return null;
        }
        Intersection intersection = new Intersection();
        intersection.record = record;
        intersection.overlapStart = overlapStart;
        intersection.overlapEnd = overlapEnd;
        intersection.overlapMs = overlapEnd - overlapStart;
        return intersection;
    }

    /**
     * 组内合并：按交集开始升序，相接（next.start == cur.end）或重叠（next.start &lt; cur.end）就并为一段，
     * 出现空档（next.start &gt; cur.end）则另起一段。合并只收拢真实覆盖，绝不把空档填进来。
     */
    private List<Segment> mergeSegments(List<Intersection> intersections) {
        intersections.sort(Comparator.comparingLong((Intersection i) -> i.overlapStart).thenComparingLong(i -> i.overlapEnd));
        List<Segment> segments = new ArrayList<>();
        Segment current = null;
        for (Intersection intersection : intersections) {
            if (current == null) {
                current = newSegment(intersection);
                continue;
            }
            if (intersection.overlapStart <= current.end) {
                // 相接或重叠，并入当前段，段尾取更远者。
                current.end = Math.max(current.end, intersection.overlapEnd);
                current.contributors.add(intersection);
            } else {
                // 有空档，当前段封口，另起一段。
                segments.add(current);
                current = newSegment(intersection);
            }
        }
        if (current != null) {
            segments.add(current);
        }
        return segments;
    }

    private Segment newSegment(Intersection first) {
        Segment segment = new Segment();
        segment.start = first.overlapStart;
        segment.end = first.overlapEnd;
        segment.contributors = new ArrayList<>();
        segment.contributors.add(first);
        return segment;
    }

    /** 由一个覆盖段构造一行结果 DTO。 */
    private TagResultSaveReqDTO buildResultRow(TagClipDO clip, TagMatchTriggerEnum trigger, Segment segment,
                                               Map<Long, String> planVersionCache, String rematchReason) {
        // 主贡献记录：段内重叠最长者，并列取记录 id 最小，保证同输入结果稳定可复现。
        Intersection primary = segment.contributors.stream()
                .min(Comparator.comparingLong((Intersection i) -> -i.overlapMs).thenComparingLong(i -> i.record.getId()))
                .orElseThrow(() -> new IllegalStateException("覆盖段无贡献记录，clipId=" + clip.getClipId()));
        TagRecordDO primaryRecord = primary.record;

        long totalOverlapMs = segment.end - segment.start;
        double coverageRatio = coverageRatio(totalOverlapMs, clip.getDurationMs());

        // source_ext 逐条留痕，records 按开始时间升序。
        TagResultSourceExtDTO sourceExt = new TagResultSourceExtDTO();
        sourceExt.setPrimaryRecordId(primaryRecord.getId());
        sourceExt.setResultStartTime(segment.start);
        sourceExt.setResultEndTime(segment.end);
        sourceExt.setTotalOverlapMs(totalOverlapMs);
        sourceExt.setCoverageRatio(coverageRatio);
        sourceExt.setMatchTrigger(trigger.getCode());
        sourceExt.setRematchReason(rematchReason);
        List<TagResultSourceRecordDTO> recordList = new ArrayList<>();
        for (Intersection contributor : segment.contributors) {
            TagResultSourceRecordDTO item = new TagResultSourceRecordDTO();
            item.setRecordId(contributor.record.getId());
            item.setOverlapMs(contributor.overlapMs);
            item.setStartTime(contributor.record.getStartTime());
            item.setEndTime(contributor.record.getEndTime());
            item.setOverlapStartTime(contributor.overlapStart);
            item.setOverlapEndTime(contributor.overlapEnd);
            recordList.add(item);
        }
        sourceExt.setRecords(recordList);

        TagResultSaveReqDTO row = new TagResultSaveReqDTO();
        row.setEntityType(TagResultWriteEnum.ENTITY_TYPE_CLIP.getCode());
        row.setEntityId(clip.getClipId());
        row.setEntityVin(clip.getVehicleNo());
        row.setTagCode(primaryRecord.getTagCode());
        row.setTagValue(primaryRecord.getTagValue());
        row.setStartTime(segment.start);
        row.setEndTime(segment.end);
        row.setConfidence(DEFAULT_CONFIDENCE);
        TagResultSourceEnum resultSourceEnum = resolveSource(primaryRecord);
        row.setSource(resultSourceEnum.getCode());
        // result_source 是 mining 侧强校验字段，取值必须落在 TagResultSourceEnum 内，缺失会被整批拒绝。
        row.setResultSource(resultSourceEnum.getCode());
        // tagger_key 与 result_source 同值：本链路由数采人工打标产出，没有 tagger 注册表里的打标器，
        // 用来源编码占位，保证结果行不出现空值、按打标器归属统计时这一路也能被归到具体来源。
        row.setTaggerKey(resultSourceEnum.getCode());
        row.setSourceId(String.valueOf(primaryRecord.getId()));
        row.setSourceExt(JsonUtils.toJsonString(sourceExt));
        row.setTagTreeVersion(resolvePlanVersion(primaryRecord.getPlanId(), planVersionCache));
        // 创建 / 更新人取主贡献记录的打标人，保留人工归属。
        row.setCreator(primaryRecord.getTagger());
        row.setUpdater(primaryRecord.getTagger());
        log.debug("[buildResultRow] 生成结果行，clipId={}, tagCode={}, tagValue={}, seg=[{},{}), primaryRecordId={}, contributors={}, coverageRatio={}",
                clip.getClipId(), primaryRecord.getTagCode(), primaryRecord.getTagValue(), segment.start, segment.end, primaryRecord.getId(), segment.contributors.size(), coverageRatio);
        return row;
    }

    /** 历史导入记录产出的结果单独标 DC_HISTORY_MANUAL，在线打标仍是 DC_MANUAL。 */
    private TagResultSourceEnum resolveSource(TagRecordDO primaryRecord) {
        return HISTORY_IMPORT_CREATOR.equals(primaryRecord.getCreator()) ? TagResultSourceEnum.DC_HISTORY_MANUAL : TagResultSourceEnum.DC_MANUAL;
    }

    /** 取记录所属计划的标签树版本快照；计划缺失或版本为空时返回 null，交由 mining 回退当前上线版本。 */
    private String resolvePlanVersion(Long planId, Map<Long, String> cache) {
        if (planId == null) {
            return null;
        }
        return cache.computeIfAbsent(planId, id -> {
            TagPlanDO plan = tagPlanRepository.selectById(id);
            if (plan == null) {
                log.warn("[resolvePlanVersion] 记录所属计划不存在，tag_tree_version 回退服务端上线版本，planId={}", id);
                return "";
            }
            String version = plan.getTagTreeVersion();
            return version == null ? "" : version;
        });
    }

    /** 覆盖率 = 段覆盖时长 / CLIP 时长，4 位小数；时长非法时返回 0 避免除零。 */
    private double coverageRatio(long totalOverlapMs, Long durationMs) {
        if (durationMs == null || durationMs <= 0L) {
            return 0.0D;
        }
        return BigDecimal.valueOf(totalOverlapMs)
                .divide(BigDecimal.valueOf(durationMs), COVERAGE_SCALE, RoundingMode.HALF_UP)
                .doubleValue();
    }

    private String groupKey(String tagCode, String tagValue) {
        // 用不可见分隔符拼接，避免 tag_code / tag_value 内含普通字符造成键碰撞。
        return tagCode + '\u0001' + tagValue;
    }

    /** 单条记录与 CLIP 的交集。 */
    private static class Intersection {
        private TagRecordDO record;
        private long overlapStart;
        private long overlapEnd;
        private long overlapMs;
    }

    /** 合并后的覆盖段，左闭右开 [start, end)。 */
    private static class Segment {
        private long start;
        private long end;
        private List<Intersection> contributors;
    }
}
