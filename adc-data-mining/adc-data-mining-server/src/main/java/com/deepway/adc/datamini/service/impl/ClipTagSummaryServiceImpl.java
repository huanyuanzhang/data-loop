package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.config.TagScopeProperties;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagFramesRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagResultRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagResultsRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagSummaryFullGroupRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTagSummaryRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTargetFramesRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipTargetListRespVO;
import com.deepway.adc.datamini.dal.dataobject.ClipDO;
import com.deepway.adc.datamini.dal.dataobject.ClipFrameDO;
import com.deepway.adc.datamini.dal.mapper.selectdb.dto.TagGroupRow;
import com.deepway.adc.datamini.dal.mapper.tag.dto.CreateTimeWindow;
import com.deepway.adc.datamini.dal.mapper.tag.dto.TagCodeValue;
import com.deepway.adc.datamini.dal.mapper.tag.dto.TagSegmentFullGroupRow;
import com.deepway.adc.datamini.dal.mapper.tag.dto.TagSegmentRow;
import com.deepway.adc.datamini.dal.mapper.tag.dto.TargetRow;
import com.deepway.adc.datamini.enums.QueryEngineErrorCodeEnum;
import com.deepway.adc.datamini.enums.tag.TagValueTypeEnum;
import com.deepway.adc.datamini.repository.ClipFrameRepository;
import com.deepway.adc.datamini.repository.ClipRepository;
import com.deepway.adc.datamini.repository.selectdb.TagStatRepository;
import com.deepway.adc.datamini.repository.tag.TagSegmentRepository;
import com.deepway.adc.datamini.service.ClipTagSummaryService;
import com.deepway.adc.datamini.service.dto.query.GuardedResult;
import com.deepway.adc.datamini.service.support.QueryExecutor;
import com.deepway.adc.datamini.service.support.TagCategoryPathResolver;
import com.deepway.adc.datamini.service.support.TagCreateTimeWindowResolver;
import com.deepway.adc.datamini.service.support.TagStatCategoryTagRegistry;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.framework.common.util.json.JsonUtils;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Service;
import org.springframework.util.CollectionUtils;
import org.springframework.validation.annotation.Validated;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.function.Function;
import java.util.stream.Collectors;

import static com.deepway.adc.datamini.enums.ErrorCodeConstants.CLIP_NOT_FOUND;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.CLIP_TAG_SUMMARY_BATCH_INVALID;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_FRAMES_QUERY_INVALID;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;

/**
 * Clip 标签汇总服务实现 — 编排「① PG 对齐帧 → ② 数仓分组清单 → ③ PG 标签段」并在应用侧收口 §5 算法
 *
 * <pre>
 * ① PG        dm_clip_frame by clipNo          → A（排序去重）、N
 * ② SelectDB  v_tag_code_stat_clip_di by clipNo → 分组清单（决定展示哪些行 + 行序）
 * ③ PG        infra_tag_result by clipNo        → 帧级 U-段 + clip 级区间 + U 全集（一次扫描）
 * ④ Java      空洞切段 → 帧号映射 → 同层合并 → 按②的序按 level 拆组拼装
 * </pre>
 *
 * <ul>
 *   <li>①②③ 顺序依赖：②产出的 valueless tagCode 清单要下推给③（仅通用/批量链路；质量链路不抹值，
 *       下推空 valueless 清单 + 质量标签清单）；①与②③无依赖，可并行但收益有限，先做串行。</li>
 *   <li>②③ 都包在 {@code QueryExecutor.executeGuarded("clip-tag-summary", …)} 内，熔断/超时失败
 *       **不做任何查库降级**（既有约束），直接返回错误码；①走 PG，不包熔断（与既有 PG 读取一致）。
 *       ③ 明细源已由数仓 {@code dwd_tag_result_di} 切换为 PG {@code infra_tag_result}，仍保留守卫提供超时与熔断保护。</li>
 *   <li>数据新鲜度跟随分组统计表（T+1）：统计表有、明细无段 → 分组仍展示（segments 为空数组）；
 *       明细有、统计表无 → 丢弃该段并打 WARN。</li>
 *   <li>③ 行的 start_time / end_time 单位由写入方决定（数采人工链路毫秒、打标引擎纳秒），
 *       assemble 入口按量级统一归一化为纳秒（对齐帧 A 恒为纳秒）。</li>
 * </ul>
 */
@Slf4j
@Service
@Validated
public class ClipTagSummaryServiceImpl implements ClipTagSummaryService {

    /**
     * 值类型属于这些的标签不展示值，分组退化为 (tag_code, result_source)：
     * ②侧折叠 tagValue，③侧由 SQL 把 g_value 抹除为 NULL，两端必须同口径。
     * 仅通用/批量/目标物链路适用；质量标签均 clip 级且值唯一，质量链路不抹值（值原样进 tagValue）。
     */
    private static final Set<String> VALUELESS_VALUE_TYPES = Set.of(
            TagValueTypeEnum.NUMBER.getCode(),
            TagValueTypeEnum.BOOL.getCode(),
            TagValueTypeEnum.JSON.getCode());

    /** 每分组段数上限，超限按 firstFrameNo 升序保留前 N 并置 truncated=true（显式标注，不静默丢） */
    private static final int MAX_SEGMENTS_PER_GROUP = 300;
    /** 单 clip 总段数上限 */
    private static final int MAX_SEGMENTS_TOTAL = 5000;

    /** 批量接口单批 clipNo 上限（GET /clips/tagSummary/batchByNo） */
    private static final int MAX_BATCH_SIZE = 50;

    /** 标签结果明细批量单批 clipNo 上限（POST /clips/tagResults/by/clipNos/tagCode） */
    private static final int MAX_TAG_RESULT_BATCH_SIZE = 500;

    /** 标签结果明细批量单批 tagCode/tagValue 组合上限（合并去重后） */
    private static final int MAX_TAG_CODE_VALUE_BATCH_SIZE = 100;

    /**
     * ③ start_time / end_time 的单位分界：infra_tag_result 的写入方无统一单位约定
     * （数采人工链路写毫秒，打标引擎链路写纳秒），毫秒纪元值 ~1.8e12 远小于纳秒纪元 ~1.8e18，
     * 以 1e15 分界互不误判（纳秒自 1970-01-12 起即大于 1e15，毫秒纪元要到公元 3 万余年才越过）。
     */
    private static final long NANOS_EPOCH_FLOOR = 1_000_000_000_000_000L;
    private static final long NANOS_PER_MILLISECOND = 1_000_000L;

    /** 守卫数据源名，与 application.yml 的 dataclip.query.circuit-breaker.per-source 同名 */
    private static final String SOURCE_NAME = "clip-tag-summary";

    /** ③ 回传行的三类 lvl */
    private static final String LVL_FRAME = "FRAME";
    private static final String LVL_CLIP = "CLIP";
    private static final String LVL_UNIVERSE = "UNIVERSE";

    /** group 层级标注（同一统计分组拆成多个 group 时 CLIP 在前、FRAME 在后） */
    private static final String LEVEL_CLIP = "CLIP";
    private static final String LEVEL_FRAME = "FRAME";

    @Resource
    private ClipRepository clipRepository;
    @Resource
    private ClipFrameRepository clipFrameRepository;
    @Resource
    private TagStatRepository tagStatRepository;
    @Resource
    private TagCreateTimeWindowResolver tagCreateTimeWindowResolver;
    @Resource
    private TagSegmentRepository tagSegmentRepository;
    @Resource
    private TagCategoryPathResolver tagCategoryPathResolver;
    @Resource
    private TagScopeProperties tagScopeProperties;
    @Resource
    private TagStatCategoryTagRegistry tagStatCategoryTagRegistry;
    @Resource
    private QueryExecutor queryExecutor;

    @Override
    public ClipTagSummaryRespVO getTagSummary(String clipNo) {
        requireClipExists(clipNo);

        // ① PG：对齐帧全集 A（升序去重），frameNo = 下标 + 1，N = A.length
        long[] alignedFrames = parseAlignedFrames(loadFrameIds(clipNo));
        if (alignedFrames.length == 0) {
            // dm_clip_frame 缺行 / frame_ids 为空：WARN 不抛错，帧号无从谈起，直接返回空汇总（§9）
            log.warn("[clip-tag-summary] clipNo={} 无对齐帧数据（dm_clip_frame 缺行或 frame_ids 为空），返回空汇总", clipNo);
            return emptySummary(clipNo);
        }

        // 数仓日期汇总 → create_time 分区窗口（含当月），下推给③做分区裁剪；包守卫，失败不降级
        List<CreateTimeWindow> timeWindows = loadTimeWindows(clipNo);

        // ② SelectDB：分组清单（权威），决定展示哪些行 + 行序；排除目录下的标签不参与统计
        List<String> excludedTagCodes = tagStatCategoryTagRegistry.excludedTagCodes();
        GuardedResult<List<TagGroupRow>> guardedGroups = queryExecutor.executeGuarded(SOURCE_NAME,
                () -> tagStatRepository.selectTagGroupsByClipNo(clipNo, List.of(), excludedTagCodes));
        ensureSourceSuccess(guardedGroups);
        List<TagGroupRow> groupRows = guardedGroups.value() == null ? List.of() : guardedGroups.value();

        // ③ PG：帧级 U-段 + clip 级区间 + U 全集（一次扫描）；②的 valueless 清单下推给③
        Set<String> valuelessTagCodes = resolveValuelessTagCodes(groupRows);
        GuardedResult<List<TagSegmentRow>> guardedSegments = queryExecutor.executeGuarded(SOURCE_NAME,
                () -> tagSegmentRepository.selectTagSegments(clipNo, valuelessTagCodes, List.of(), timeWindows));
        ensureSourceSuccess(guardedSegments);
        List<TagSegmentRow> segmentRows = guardedSegments.value() == null ? List.of()
                : dropExcludedSegments(guardedSegments.value(), excludedTagCodes);

        // ④ Java：空洞切段 → 帧号映射 → 跨层合并 → 按②的序拼装
        return assemble(clipNo, alignedFrames, groupRows, segmentRows);
    }

    @Override
    public ClipTagSummaryFullGroupRespVO getTagSummaryByFullGroupKey(String clipNo) {
        requireClipExists(clipNo);

        // ① 数仓：v_dwd_clip_tag_date 日期汇总 → 月份集合（含当月）→ create_time 左闭右开
        // 分区窗口（相邻月合并）；包守卫，失败不做查库降级
        List<CreateTimeWindow> timeWindows = loadTimeWindows(clipNo);

        // ② PG：直接按完整分组键扫描 infra_tag_result（分组清单不再取数仓统计表）。
        // 本链路不读数仓分组统计表，valueless 清单暂无权威来源，先下推空清单，
        // SQL 侧按行自身 value_type（NUMBER / BOOL / JSON）折叠兜底
        List<String> excludedTagCodes = tagStatCategoryTagRegistry.excludedTagCodes();
        GuardedResult<List<TagSegmentFullGroupRow>> guardedSegments = queryExecutor.executeGuarded(SOURCE_NAME,
                () -> tagSegmentRepository.selectTagSegmentsByFullGroupKey(clipNo, Set.of(), timeWindows));
        ensureSourceSuccess(guardedSegments);
        List<TagSegmentFullGroupRow> segmentRows = guardedSegments.value() == null ? List.of()
                : dropExcludedSegments(guardedSegments.value(), excludedTagCodes);

        // ③ PG：对齐帧全集 A（升序去重），frameNo = 下标 + 1，N = A.length
        long[] alignedFrames = parseAlignedFrames(loadFrameIds(clipNo));
        if (alignedFrames.length == 0) {
            log.warn("[clip-tag-full-group-summary] clipNo={} 无对齐帧数据（dm_clip_frame 缺行或 frame_ids 为空），返回空汇总", clipNo);
            return emptyFullGroupSummary(clipNo);
        }

        // ④ Java：空洞切段 → 帧号映射 → 同层合并 → 按完整分组键 + level 拆组拼装
        return assembleFullGroup(clipNo, alignedFrames, segmentRows);
    }

    /**
     * 数仓「Clip 标签生成日期汇总」（{@code v_dwd_clip_tag_date}）→ create_time 分区窗口（单 clip）。
     * 解析/合并/守卫细节见共享组件 {@link TagCreateTimeWindowResolver}（修改记录确认写回同源复用）。
     */
    private List<CreateTimeWindow> loadTimeWindows(String clipNo) {
        return tagCreateTimeWindowResolver.resolve(clipNo);
    }

    /**
     * 数仓日期汇总 → create_time 分区窗口（批量并集）：一次 IN 取回多 clip 的 tag_date，
     * 月份并集（恒含当月）后统一相邻月合并，供批量 IN 扫描共用一组窗口。
     * 细节见共享组件 {@link TagCreateTimeWindowResolver#resolveBatch}。
     */
    private List<CreateTimeWindow> loadTimeWindowsBatch(List<String> clipNos) {
        return tagCreateTimeWindowResolver.resolveBatch(clipNos);
    }

    @Override
    public ClipTagSummaryRespVO getQualityTagSummary(String clipNo) {
        requireClipExists(clipNo);

        // ① PG：对齐帧全集 A（升序去重），frameNo = 下标 + 1，N = A.length
        long[] alignedFrames = parseAlignedFrames(loadFrameIds(clipNo));
        if (alignedFrames.length == 0) {
            log.warn("[clip-quality-tag-summary] clipNo={} 无对齐帧数据（dm_clip_frame 缺行或 frame_ids 为空），返回空汇总", clipNo);
            return emptySummary(clipNo);
        }

        // 质量标签范围：quality-category-codes 子树叶子 tagCode；未配置/未解析到时空汇总，绝不退化为全量标签
        List<String> qualityTagCodes = tagStatCategoryTagRegistry.qualityTagCodes();
        if (qualityTagCodes.isEmpty()) {
            log.warn("[clip-quality-tag-summary] clipNo={} 质量标签目录未解析到任何 tagCode，返回空汇总", clipNo);
            return assemble(clipNo, alignedFrames, List.of(), List.of(), false);
        }

        // 数仓日期汇总 → create_time 分区窗口（含当月），下推给③做分区裁剪；包守卫，失败不降级
        List<CreateTimeWindow> timeWindows = loadTimeWindows(clipNo);

        // ② SelectDB：质量标签分组清单（权威），决定展示哪些行 + 行序
        GuardedResult<List<TagGroupRow>> guardedGroups = queryExecutor.executeGuarded(SOURCE_NAME,
                () -> tagStatRepository.selectTagGroupsByClipNo(clipNo, qualityTagCodes, List.of()));
        ensureSourceSuccess(guardedGroups);
        List<TagGroupRow> groupRows = guardedGroups.value() == null ? List.of() : guardedGroups.value();

        // ③ PG：帧级 U-段 + clip 级区间 + U 全集（一次扫描）。质量标签均 clip 级且值唯一，不抹值：
        // valueless 下推空清单（SQL 退化为原样 tag_value）；质量标签清单下推，只返回质量标签的段
        GuardedResult<List<TagSegmentRow>> guardedSegments = queryExecutor.executeGuarded(SOURCE_NAME,
                () -> tagSegmentRepository.selectTagSegments(clipNo, Set.of(), qualityTagCodes, timeWindows));
        ensureSourceSuccess(guardedSegments);
        List<TagSegmentRow> segmentRows = guardedSegments.value() == null ? List.of() : guardedSegments.value();

        // ②数仓统计表对 NUMBER/BOOL/JSON 不落 tag_value（恒 null），用③明细段的原始值回填分组值
        backfillQualityGroupValues(groupRows, segmentRows);

        // ④ Java：空洞切段 → 帧号映射 → 跨层合并 → 按②的序拼装（不折叠，值原样进 tagValue）
        return assemble(clipNo, alignedFrames, groupRows, segmentRows, false);
    }

    @Override
    public List<ClipTagSummaryRespVO> getTagSummaryBatch(List<String> clipNos) {
        List<String> distinctClipNos = normalizeBatchClipNos(clipNos);

        // 批量校验 clip 存在（tenant 条件由拦截器追加）；不存在的跳过，不阻断整批
        List<ClipDO> clips = clipRepository.selectByClipNos(distinctClipNos);
        Set<String> existingClipNos = clips == null ? Set.of()
                : clips.stream().map(ClipDO::getClipNo).collect(Collectors.toSet());
        List<String> existing = distinctClipNos.stream().filter(existingClipNos::contains).toList();
        if (existing.size() < distinctClipNos.size()) {
            List<String> missing = distinctClipNos.stream().filter(no -> !existingClipNos.contains(no)).toList();
            log.warn("[clip-tag-summary] 批量查询含不存在的 clipNo，已跳过：{}", missing);
        }
        if (existing.isEmpty()) {
            return List.of();
        }

        // ① PG：对齐帧批量取回，按 clipNo 建映射；无对齐帧的 clip 不参与②③（与单接口口径一致）
        Map<String, long[]> alignedFramesByClip = new LinkedHashMap<>();
        for (ClipFrameDO clipFrame : clipFrameRepository.selectByClipNos(existing)) {
            long[] alignedFrames = parseAlignedFrames(clipFrame.getFrameIds());
            if (alignedFrames.length > 0) {
                alignedFramesByClip.put(clipFrame.getClipNo(), alignedFrames);
            }
        }
        List<String> queryable = existing.stream().filter(alignedFramesByClip::containsKey).toList();
        if (queryable.isEmpty()) {
            return existing.stream().map(ClipTagSummaryServiceImpl::emptySummary).toList();
        }

        // 数仓日期汇总批量并集 → create_time 分区窗口（含当月），下推给③做分区裁剪；
        // 用 queryable（无对齐帧的 clip 不查 infra，其日期不进并集，窗口更窄）；包守卫，失败不降级
        List<CreateTimeWindow> timeWindows = loadTimeWindowsBatch(queryable);

        // ② SelectDB：分组清单批量（权威），决定各 clip 展示哪些行 + 行序；排除目录下的标签不参与统计
        List<String> excludedTagCodes = tagStatCategoryTagRegistry.excludedTagCodes();
        GuardedResult<List<TagGroupRow>> guardedGroups = queryExecutor.executeGuarded(SOURCE_NAME,
                () -> tagStatRepository.selectTagGroupsByClipNos(queryable, List.of(), excludedTagCodes));
        ensureSourceSuccess(guardedGroups);
        List<TagGroupRow> groupRows = guardedGroups.value() == null ? List.of() : guardedGroups.value();
        Map<String, List<TagGroupRow>> groupRowsByClip = groupByClipNo(groupRows, TagGroupRow::getClipNo);
        // valueless 清单取全批次并集下推给③（tag_code 的 value_type 与 clip 无关，超集不影响口径）
        Set<String> valuelessTagCodes = resolveValuelessTagCodes(groupRows);

        // ③ PG：帧级 U-段 + clip 级区间 + U 全集批量（一次 IN 扫描），island 已按 entity_id 分区
        GuardedResult<List<TagSegmentRow>> guardedSegments = queryExecutor.executeGuarded(SOURCE_NAME,
                () -> tagSegmentRepository.selectTagSegmentsByClipNos(queryable, valuelessTagCodes, timeWindows));
        ensureSourceSuccess(guardedSegments);
        List<TagSegmentRow> segmentRows = guardedSegments.value() == null ? List.of()
                : dropExcludedSegments(guardedSegments.value(), excludedTagCodes);
        Map<String, List<TagSegmentRow>> segmentRowsByClip = groupByClipNo(segmentRows, TagSegmentRow::getClipNo);

        // ④ 按①的序拼装：各 clip 分桶复用单 clip 组装算法，结果顺序与入参首次出现顺序一致
        List<ClipTagSummaryRespVO> result = new ArrayList<>(existing.size());
        for (String clipNo : existing) {
            long[] alignedFrames = alignedFramesByClip.get(clipNo);
            if (alignedFrames == null) {
                log.warn("[clip-tag-summary] clipNo={} 无对齐帧数据（dm_clip_frame 缺行或 frame_ids 为空），返回空汇总", clipNo);
                result.add(emptySummary(clipNo));
                continue;
            }
            result.add(assemble(clipNo, alignedFrames,
                    groupRowsByClip.getOrDefault(clipNo, List.of()),
                    segmentRowsByClip.getOrDefault(clipNo, List.of())));
        }
        return result;
    }

    /** 批量入参归一化（汇总链路，上限 {@link #MAX_BATCH_SIZE}）：去空白项、去重、非空与上限校验（抛 30010） */
    private static List<String> normalizeBatchClipNos(List<String> clipNos) {
        return normalizeBatchClipNos(clipNos, MAX_BATCH_SIZE);
    }

    /** 批量入参归一化：去空白项、去重（保持首次出现顺序）、非空校验、上限校验（抛 30010） */
    private static List<String> normalizeBatchClipNos(List<String> clipNos, int maxSize) {
        if (clipNos == null) {
            throw exception(CLIP_TAG_SUMMARY_BATCH_INVALID, "clipNos 不能为空");
        }
        LinkedHashSet<String> distinct = new LinkedHashSet<>();
        for (String clipNo : clipNos) {
            if (StringUtils.isNotBlank(clipNo)) {
                distinct.add(clipNo.trim());
            }
        }
        if (distinct.isEmpty()) {
            throw exception(CLIP_TAG_SUMMARY_BATCH_INVALID, "clipNos 不能为空");
        }
        if (distinct.size() > maxSize) {
            throw exception(CLIP_TAG_SUMMARY_BATCH_INVALID, "单批最多 " + maxSize + " 个 clipNo，当前：" + distinct.size());
        }
        return List.copyOf(distinct);
    }

    /**
     * 标签条件归一化：旧 tagCode 非空时与 tagValue 并入组合列表（tagCode 为空时 tagValue 忽略），
     * 逐项 trim（tagValue 空白归 null）、按 (tagCode, tagValue) 去重（保持首次出现顺序），
     * 空 tagCode / 全空 / 超 {@link #MAX_TAG_CODE_VALUE_BATCH_SIZE} 抛 30010。
     */
    private static List<TagCodeValue> normalizeTagCodeValues(String tagCode, String tagValue,
                                                             List<TagCodeValue> tagCodeValues) {
        List<TagCodeValue> merged = new ArrayList<>();
        if (tagCodeValues != null) {
            merged.addAll(tagCodeValues);
        }
        if (StringUtils.isNotBlank(tagCode)) {
            merged.add(new TagCodeValue(tagCode, tagValue));
        }
        // TagCodeValue 为 @Data（值相等），归一化后直接用 LinkedHashSet 去重
        LinkedHashSet<TagCodeValue> distinct = new LinkedHashSet<>();
        for (TagCodeValue pair : merged) {
            if (pair == null || StringUtils.isBlank(pair.getTagCode())) {
                throw exception(CLIP_TAG_SUMMARY_BATCH_INVALID, "tagCodeValues 中存在空 tagCode");
            }
            distinct.add(new TagCodeValue(pair.getTagCode().trim(), StringUtils.trimToNull(pair.getTagValue())));
        }
        if (distinct.isEmpty()) {
            throw exception(CLIP_TAG_SUMMARY_BATCH_INVALID, "tagCode 与 tagCodeValues 不能同时为空");
        }
        if (distinct.size() > MAX_TAG_CODE_VALUE_BATCH_SIZE) {
            throw exception(CLIP_TAG_SUMMARY_BATCH_INVALID,
                    "单批最多 " + MAX_TAG_CODE_VALUE_BATCH_SIZE + " 个 tagCode/tagValue 组合，当前：" + distinct.size());
        }
        return List.copyOf(distinct);
    }

    /** 按 clipNo 列分桶（保持出现顺序）；clipNo 缺失的行（单 clip 点查形态）丢弃 */
    private static <T> Map<String, List<T>> groupByClipNo(List<T> rows, Function<T, String> clipNoGetter) {
        Map<String, List<T>> byClip = new LinkedHashMap<>();
        for (T row : rows) {
            String clipNo = clipNoGetter.apply(row);
            if (StringUtils.isNotBlank(clipNo)) {
                byClip.computeIfAbsent(clipNo, k -> new ArrayList<>()).add(row);
            }
        }
        return byClip;
    }

    @Override
    public ClipTagFramesRespVO getTagFrames(String clipNo, String level, String tagCode, String tagValue,
                                            String resultSource, Integer firstFrameNo, Integer lastFrameNo) {
        validateFrameQuery(level, firstFrameNo, lastFrameNo);
        requireClipExists(clipNo);

        // ① PG：对齐帧全集 A（升序去重），frameNo = 下标 + 1
        long[] alignedFrames = parseAlignedFrames(loadFrameIds(clipNo));
        if (alignedFrames.length == 0 || firstFrameNo > alignedFrames.length) {
            // 无对齐帧 / 段区间整体越界：帧号无从谈起，回显入参 + 空 frames（不抛错）
            log.warn("[clip-tag-frames] clipNo={} 无对齐帧或段区间整体越界（N={}, firstFrameNo={}），返回空帧列表",
                    clipNo, alignedFrames.length, firstFrameNo);
            return emptyFrames(clipNo, level, tagCode, tagValue, resultSource, firstFrameNo, lastFrameNo);
        }
        int lastNo = Math.min(lastFrameNo, alignedFrames.length);

        // 数仓日期汇总 → create_time 分区窗口（含当月），CLIP/FRAME 两分支共用一次加载；包守卫，失败不降级
        List<CreateTimeWindow> timeWindows = loadTimeWindows(clipNo);

        List<ClipTagFramesRespVO.TagFrameVO> frames;
        if (LEVEL_CLIP.equals(level)) {
            GuardedResult<List<TagSegmentRow>> guardedIntervals = queryExecutor.executeGuarded(SOURCE_NAME,
                    () -> tagSegmentRepository.selectTagClipIntervals(clipNo, tagCode, tagValue, resultSource, timeWindows));
            ensureSourceSuccess(guardedIntervals);
            List<TagSegmentRow> clipIntervals = guardedIntervals.value() == null ? List.of() : guardedIntervals.value();
            frames = assembleClipFrames(clipNo, alignedFrames, firstFrameNo, lastNo, clipIntervals);
        } else {
            GuardedResult<List<Long>> guardedFrameTs = queryExecutor.executeGuarded(SOURCE_NAME,
                    () -> tagSegmentRepository.selectTagFrames(clipNo, tagCode, tagValue, resultSource, timeWindows));
            ensureSourceSuccess(guardedFrameTs);
            List<Long> rawFrameTs = guardedFrameTs.value() == null ? List.of() : guardedFrameTs.value();
            frames = assembleFrameFrames(clipNo, alignedFrames, firstFrameNo, lastNo, rawFrameTs);
        }
        return ClipTagFramesRespVO.builder()
                .clipNo(clipNo)
                .level(level)
                .tagCode(tagCode)
                .tagValue(tagValue)
                .resultSource(resultSource)
                .firstFrameNo(firstFrameNo)
                .lastFrameNo(lastFrameNo)
                .frameCount(frames.size())
                .frames(frames)
                .build();
    }

    @Override
    public ClipTargetListRespVO getTargetList(String clipNo) {
        requireClipExists(clipNo);

        // ① PG：对齐帧全集 A（升序去重），frameNo = 下标 + 1，N = A.length
        long[] alignedFrames = parseAlignedFrames(loadFrameIds(clipNo));
        if (alignedFrames.length == 0) {
            // dm_clip_frame 缺行 / frame_ids 为空：WARN 不抛错，帧号无从谈起，直接返回空目标物列表（§9）
            log.warn("[clip-target-list] clipNo={} 无对齐帧数据（dm_clip_frame 缺行或 frame_ids 为空），返回空目标物列表", clipNo);
            return emptyTargetList(clipNo);
        }

        // 数仓日期汇总 → create_time 分区窗口（含当月），下推给②做分区裁剪；包守卫，失败不降级
        List<CreateTimeWindow> timeWindows = loadTimeWindows(clipNo);

        // ② PG：目标物全部标签行（target_id 非空，一次扫描），包守卫、失败不做查库降级
        GuardedResult<List<TargetRow>> guardedRows = queryExecutor.executeGuarded(SOURCE_NAME,
                () -> tagSegmentRepository.selectTargetRows(clipNo, timeWindows));
        ensureSourceSuccess(guardedRows);
        List<TargetRow> rows = guardedRows.value() == null ? List.of() : guardedRows.value();

        // ③ Java：分组 + 去重 + 帧号映射 + 目录路径解析 + 拼装
        return assembleTargetList(clipNo, alignedFrames, rows);
    }

    @Override
    public ClipTargetFramesRespVO getTargetFrames(String clipNo, String targetId) {
        requireClipExists(clipNo);

        // ① PG：对齐帧全集 A（升序去重），frameNo = 下标 + 1，N = A.length
        long[] alignedFrames = parseAlignedFrames(loadFrameIds(clipNo));
        if (alignedFrames.length == 0) {
            // dm_clip_frame 缺行 / frame_ids 为空：WARN 不抛错，帧号无从谈起，直接返回空帧列表（§9）
            log.warn("[clip-target-frames] clipNo={} 无对齐帧数据（dm_clip_frame 缺行或 frame_ids 为空），返回空帧列表", clipNo);
            return emptyTargetFrames(clipNo, targetId);
        }

        // 数仓日期汇总 → create_time 分区窗口（含当月），下推给②做分区裁剪；包守卫，失败不降级
        List<CreateTimeWindow> timeWindows = loadTimeWindows(clipNo);

        // ② PG：该目标物的全部标签行（一次点查），包守卫、失败不做查库降级
        GuardedResult<List<TargetRow>> guardedRows = queryExecutor.executeGuarded(SOURCE_NAME,
                () -> tagSegmentRepository.selectTargetRowsByTargetId(clipNo, targetId, timeWindows));
        ensureSourceSuccess(guardedRows);
        List<TargetRow> rows = guardedRows.value() == null ? List.of() : guardedRows.value();

        // ③ Java：帧号映射（FRAME 精确落帧 / CLIP 区间展开）+ 帧内去重 + 目录路径解析 + 拼装
        return assembleTargetFrames(clipNo, targetId, alignedFrames, rows);
    }

    @Override
    public List<ClipTagResultsRespVO> getTagResultsByClipNosAndTagCode(List<String> clipNos, String tagCode, String tagValue,
                                                                       List<TagCodeValue> tagCodeValues) {
        List<String> distinctClipNos = normalizeBatchClipNos(clipNos, MAX_TAG_RESULT_BATCH_SIZE);
        List<TagCodeValue> distinctPairs = normalizeTagCodeValues(tagCode, tagValue, tagCodeValues);

        // 批量校验 clip 存在（tenant 条件由拦截器追加）；不存在的跳过，不阻断整批
        List<ClipDO> clips = clipRepository.selectByClipNos(distinctClipNos);
        Set<String> existingClipNos = clips == null ? Set.of()
                : clips.stream().map(ClipDO::getClipNo).collect(Collectors.toSet());
        List<String> existing = distinctClipNos.stream().filter(existingClipNos::contains).toList();
        if (existing.size() < distinctClipNos.size()) {
            List<String> missing = distinctClipNos.stream().filter(no -> !existingClipNos.contains(no)).toList();
            log.warn("[clip-tag-results] 批量查询含不存在的 clipNo，已跳过：{}", missing);
        }
        if (existing.isEmpty()) {
            return List.of();
        }

        // ① PG：对齐帧批量取回，按 clipNo 建映射；无对齐帧的 clip 仅做单位归一化、不做帧对齐
        Map<String, long[]> alignedFramesByClip = new LinkedHashMap<>();
        for (ClipFrameDO clipFrame : clipFrameRepository.selectByClipNos(existing)) {
            long[] alignedFrames = parseAlignedFrames(clipFrame.getFrameIds());
            if (alignedFrames.length > 0) {
                alignedFramesByClip.put(clipFrame.getClipNo(), alignedFrames);
            }
        }

        // 数仓日期汇总批量并集 → create_time 分区窗口（含当月），下推给②做分区裁剪；
        // 用 existing 全集（本接口无对齐帧的 clip 也查 infra）；包守卫，失败不降级
        List<CreateTimeWindow> timeWindows = loadTimeWindowsBatch(existing);

        // ② PG：标签结果明细行批量（一次 IN 扫描 + 组合 OR 组），包守卫、失败不做查库降级
        GuardedResult<List<TargetRow>> guardedRows = queryExecutor.executeGuarded(SOURCE_NAME,
                () -> tagSegmentRepository.selectTagResultRowsByClipNos(existing, distinctPairs, timeWindows));
        ensureSourceSuccess(guardedRows);
        List<TargetRow> rows = guardedRows.value() == null ? List.of() : guardedRows.value();
        Map<String, List<TargetRow>> rowsByClip = groupByClipNo(rows, TargetRow::getClipNo);

        // ③ 按入参首次出现顺序逐 clip 组装；无匹配行的 clip 给空 results（不抛错）
        List<ClipTagResultsRespVO> result = new ArrayList<>(existing.size());
        for (String clipNo : existing) {
            result.add(ClipTagResultsRespVO.builder()
                    .clipNo(clipNo)
                    .results(toTagResultVos(alignedFramesByClip.getOrDefault(clipNo, new long[0]),
                            rowsByClip.getOrDefault(clipNo, List.of())))
                    .build());
        }
        return result;
    }

    /** 明细行 → 出参行：ts 先按量级归一化为纳秒，再按该 clip 的对齐帧对齐（无对齐帧时仅归一化） */
    private static List<ClipTagResultRespVO> toTagResultVos(long[] alignedFrames, List<TargetRow> rows) {
        List<ClipTagResultRespVO> result = new ArrayList<>(rows.size());
        for (TargetRow row : rows) {
            // ts 单位由写入方决定（毫秒/纳秒），先归一化为纳秒再对齐到 clip 帧
            Long startTs = toNanos(row.getStartTime());
            Long endTs = toNanos(row.getEndTime());
            if (alignedFrames.length > 0) {
                if (LVL_FRAME.equals(row.getEntityType())) {
                    // FRAME 行：命中帧精确落帧，漂移 ts 就近吸附到最近帧
                    startTs = startTs == null ? null : nearestFrameTs(alignedFrames, startTs);
                    endTs = endTs == null ? null : nearestFrameTs(alignedFrames, endTs);
                } else {
                    // CLIP 行（未知 entity_type 防御同）：区间向外取帧，null 退化为 1/N
                    startTs = alignedFrames[outwardFirstFrameNo(alignedFrames, startTs) - 1];
                    endTs = alignedFrames[outwardLastFrameNo(alignedFrames, endTs) - 1];
                }
            }
            result.add(ClipTagResultRespVO.builder()
                    .tagCode(row.getTagCode())
                    .tagName(row.getTagName())
                    .targetId(row.getTargetId())
                    .valueType(row.getValueType())
                    .tagValue(row.getTagValue())
                    .resultSource(row.getResultSource())
                    .level(toLevel(row.getEntityType()))
                    .startTime(startTs == null ? null : String.valueOf(startTs))
                    .endTime(endTs == null ? null : String.valueOf(endTs))
                    .build());
        }
        return result;
    }

    /** level 与帧号区间校验：违规抛 30009（入参错误，与数据无关） */
    private static void validateFrameQuery(String level, Integer firstFrameNo, Integer lastFrameNo) {
        if (!LEVEL_CLIP.equals(level) && !LEVEL_FRAME.equals(level)) {
            throw exception(TAG_FRAMES_QUERY_INVALID, "level 必须为 CLIP 或 FRAME，当前：" + level);
        }
        if (firstFrameNo == null || firstFrameNo < 1) {
            throw exception(TAG_FRAMES_QUERY_INVALID, "firstFrameNo 必须 ≥ 1，当前：" + firstFrameNo);
        }
        if (lastFrameNo == null || lastFrameNo < firstFrameNo) {
            throw exception(TAG_FRAMES_QUERY_INVALID,
                    "lastFrameNo 必须 ≥ firstFrameNo，当前：" + lastFrameNo + " < " + firstFrameNo);
        }
    }

    /**
     * CLIP 级：clip 级标签只有区间、明细没有逐帧行。
     * <p>
     * 先把该标签分组的 clip 级区间换算成帧号并同层合并（复用 {@link #toClipLevelSegment} / {@link #mergeSegments}），
     * 再与请求段求交：只返回标签真实覆盖的帧。请求段部分越界仅返回交集，完全无交集返回空列表。
     * 不校验会导致任意帧号（甚至不存在的 tagCode）也能切出对齐帧。
     */
    List<ClipTagFramesRespVO.TagFrameVO> assembleClipFrames(String clipNo, long[] alignedFrames,
                                                            int firstNo, int lastNo,
                                                            List<TagSegmentRow> clipIntervals) {
        if (clipIntervals == null || clipIntervals.isEmpty()) {
            // 统计表有分组、明细无 clip 区间（T+1 延迟）：返回空，不抛错，与汇总 segments 为空一致
            return List.of();
        }
        // 区间单位由写入方决定（毫秒或纳秒），与汇总链路同一个归一化
        normalizeTimestampsToNanos(clipIntervals);
        List<Segment> segments = new ArrayList<>(clipIntervals.size());
        for (TagSegmentRow interval : clipIntervals) {
            segments.add(toClipLevelSegment(alignedFrames, interval));
        }
        List<ClipTagFramesRespVO.TagFrameVO> frames = new ArrayList<>();
        for (Segment segment : mergeSegments(segments, alignedFrames)) {
            int start = Math.max(segment.firstNo(), firstNo);
            int end = Math.min(segment.lastNo(), lastNo);
            for (int frameNo = start; frameNo <= end; frameNo++) {
                frames.add(ClipTagFramesRespVO.TagFrameVO.builder()
                        .frameTs(String.valueOf(alignedFrames[frameNo - 1]))
                        .frameNo(frameNo)
                        .build());
            }
        }
        return frames;
    }

    /**
     * FRAME 级：{@code infra_tag_result} 的实际命中帧 → 单位归一化为纳秒 → 按帧去重（跨 target 折叠）
     * → ts 精确定位帧号 → 过滤段区间 → 按帧号升序。
     * <p>
     * ts 不在 A 中（dm_clip_frame 覆盖更新后老标签 ts 漂移）视为无效帧，丢弃并 WARN，与汇总段算法一致。
     */
    static List<ClipTagFramesRespVO.TagFrameVO> assembleFrameFrames(String clipNo, long[] alignedFrames,
                                                                    int firstNo, int lastNo, List<Long> rawFrameTs) {
        Set<Long> distinctFrameTs = new LinkedHashSet<>();
        if (rawFrameTs != null) {
            for (Long raw : rawFrameTs) {
                if (raw != null) {
                    distinctFrameTs.add(toNanos(raw));
                }
            }
        }
        List<ClipTagFramesRespVO.TagFrameVO> frames = new ArrayList<>();
        for (Long frameTs : distinctFrameTs) {
            int frameNo = exactFrameNo(alignedFrames, frameTs);
            if (frameNo < 0) {
                log.warn("[clip-tag-frames] clipNo={} 命中帧 ts 不在对齐帧列表中，已丢弃：frameTs={}", clipNo, frameTs);
                continue;
            }
            if (frameNo < firstNo || frameNo > lastNo) {
                continue;
            }
            frames.add(ClipTagFramesRespVO.TagFrameVO.builder()
                    .frameTs(String.valueOf(frameTs))
                    .frameNo(frameNo)
                    .build());
        }
        frames.sort(Comparator.comparingInt(ClipTagFramesRespVO.TagFrameVO::getFrameNo));
        return frames;
    }

    private static ClipTagFramesRespVO emptyFrames(String clipNo, String level, String tagCode, String tagValue,
                                                   String resultSource, Integer firstFrameNo, Integer lastFrameNo) {
        return ClipTagFramesRespVO.builder()
                .clipNo(clipNo)
                .level(level)
                .tagCode(tagCode)
                .tagValue(tagValue)
                .resultSource(resultSource)
                .firstFrameNo(firstFrameNo)
                .lastFrameNo(lastFrameNo)
                .frameCount(0)
                .frames(List.of())
                .build();
    }

    // ==================== ④ 组装（包级可见，供算法单测直接驱动，不依赖 DB / Spring 容器） ====================

    /**
     * 拆解③的三类行 → 空洞切段 → 帧号映射 → 同层合并 → 按②的行序按 level 拆组拼装 + 截断。
     *
     * @param clipNo        Clip 业务编号
     * @param alignedFrames A：对齐帧 ts 升序去重数组（纳秒）；为空时无从编帧号，直接返回空汇总
     * @param groupRows     ②分组清单（已按 tag_code、tag_value、result_source 升序）
     * @param segmentRows   ③段行（FRAME / CLIP / UNIVERSE 混合；ts 单位由写入方决定，进入本方法即被归一化为纳秒）
     */
    ClipTagSummaryRespVO assemble(String clipNo, long[] alignedFrames,
                                  List<TagGroupRow> groupRows, List<TagSegmentRow> segmentRows) {
        return assemble(clipNo, alignedFrames, groupRows, segmentRows, true);
    }

    /**
     * @param foldValueless 是否折叠 valueless 类型的分组值：通用/批量链路 true；
     *                      质量链路 false（标签均 clip 级且值唯一，NUMBER/BOOL/JSON 值原样保留）
     */
    ClipTagSummaryRespVO assemble(String clipNo, long[] alignedFrames,
                                  List<TagGroupRow> groupRows, List<TagSegmentRow> segmentRows,
                                  boolean foldValueless) {
        if (alignedFrames == null || alignedFrames.length == 0) {
            return emptySummary(clipNo);
        }
        // ③ 行的 ts 单位由写入方决定（毫秒或纳秒），先统一归一化为纳秒再进算法（对齐帧 A 恒为纳秒）
        normalizeTimestampsToNanos(segmentRows);
        // ②的分组清单收敛为有序 Map：valueless 类型折叠掉 tagValue，同 code 不同值的行合并为一组（需求 2，
        // 仅 foldValueless=true 的通用/批量链路；质量链路不折叠）；
        // 顺序沿用 SQL 的 ORDER BY（LinkedHashMap），前端行序才稳定
        Map<GroupKey, GroupMeta> groups = new LinkedHashMap<>();
        for (TagGroupRow row : groupRows) {
            if (StringUtils.isBlank(row.getTagCode())) {
                continue;
            }
            boolean valueless = foldValueless && isValueless(row.getValueType());
            GroupKey key = new GroupKey(row.getTagCode(), valueless ? null : row.getTagValue(), row.getResultSource());
            GroupMeta meta = groups.get(key);
            if (meta == null) {
                groups.put(key, new GroupMeta(row.getTagName(), row.getValueType()));
            } else {
                // 折叠时补齐可能缺失的名称/类型（同 tag_code 理论上唯一，防脏数据）
                meta.fillIfAbsent(row.getTagName(), row.getValueType());
            }
        }

        // ④-1 U 全集 → 空洞帧号（A \ U）。空洞是 clip 级属性、所有分组共用，算一次即可精确切所有分组
        int[] holeFrameNos = computeHoleFrameNos(alignedFrames, extractUniverse(segmentRows));

        // ④-2 帧级段按空洞切分；④-3 clip 级区间向外取帧号 → 按 (分组键, level) 二次分桶
        Map<GroupKey, Map<String, List<Segment>>> segmentsByKey = new HashMap<>();
        for (TagSegmentRow row : segmentRows) {
            String lvl = row.getLvl();
            if (LVL_UNIVERSE.equals(lvl)) {
                continue;   // 已用于算空洞
            }
            String level = toLevel(lvl);
            if (level == null) {
                log.warn("[clip-tag-summary] clipNo={} 段行 lvl 未知（{}），已跳过", clipNo, lvl);
                continue;
            }
            GroupKey key = new GroupKey(row.getTagCode(), row.getGValue(), row.getResultSource());
            if (!groups.containsKey(key)) {
                // 明细有、统计表无（统计表 T+1 延迟时常见）→ 丢弃 + WARN，不进响应（§4.1）
                log.warn("[clip-tag-summary] clipNo={} 明细段在分组统计表中无对应分组，已丢弃：lvl={}, tagCode={}, tagValue={}, resultSource={}",
                        clipNo, lvl, row.getTagCode(), row.getGValue(), row.getResultSource());
                continue;
            }
            List<Segment> segments = segmentsByKey.computeIfAbsent(key, k -> new HashMap<>())
                    .computeIfAbsent(level, k -> new ArrayList<>());
            if (LVL_CLIP.equals(lvl)) {
                segments.add(toClipLevelSegment(alignedFrames, row));
            } else {
                segments.addAll(toFrameLevelSegments(clipNo, alignedFrames, holeFrameNos, row));
            }
        }

        // ④-4 分组内同层合并 + 排序 + 截断，再按②的序按 level 拆组输出
        return buildResponse(clipNo, alignedFrames, groups, segmentsByKey);
    }

    /**
     * ③ 行的 ts 归一化为纳秒（原位改写）：infra_tag_result 的 start_time / end_time 无全局单位约定，
     * 各写入方自定（数采人工链路 DC_HISTORY_MANUAL 写毫秒，打标引擎链路写纳秒），而本算法的对齐帧 A
     * 恒为纳秒（dm_clip_frame.frame_ids）。毫秒值不归一化会在纳秒数组里二分永远落在头部，
     * CLIP 段首尾帧号全部塌缩成帧 1。UNIVERSE 行的 frame_ts 与 FRAME 行的 start_time 同源，一并处理。
     */
    private static void normalizeTimestampsToNanos(List<? extends TagSegmentRow> segmentRows) {
        for (TagSegmentRow row : segmentRows) {
            row.setFirstTs(toNanos(row.getFirstTs()));
            row.setLastTs(toNanos(row.getLastTs()));
        }
    }

    /** 毫秒纪元值 ×1e6 转纳秒；纳秒与 null 原样返回，见 {@link #NANOS_EPOCH_FLOOR} 的分界依据 */
    private static Long toNanos(Long ts) {
        if (ts == null || ts >= NANOS_EPOCH_FLOOR) {
            return ts;
        }
        return ts * NANOS_PER_MILLISECOND;
    }

    /**
     * 按②的行序拼装响应：目录路径一次批量解析，统计分组按 level 拆成 1~2 个 group，分组内段先同层合并再截断。
     */
    private ClipTagSummaryRespVO buildResponse(String clipNo, long[] alignedFrames,
                                               Map<GroupKey, GroupMeta> groups,
                                               Map<GroupKey, Map<String, List<Segment>>> segmentsByKey) {
        // 目录路径与 Clip 详情链路共用同一份解析逻辑，避免两处口径漂移
        Map<String, TagCategoryPathResolver.TagPath> pathMap = tagCategoryPathResolver.resolve(
                groups.keySet().stream().map(GroupKey::tagCode).toList());

        boolean truncated = false;
        int totalSegments = 0;
        List<ClipTagSummaryRespVO.TagGroupVO> groupVoList = new ArrayList<>();
        for (Map.Entry<GroupKey, GroupMeta> entry : groups.entrySet()) {
            GroupKey key = entry.getKey();
            Map<String, List<Segment>> byLevel = segmentsByKey.getOrDefault(key, Map.of());

            // level 上移后一个统计分组按层级拆成 1~2 个 group：CLIP 在前、FRAME 在后；
            // 两层都无明细段（统计表有、明细无）→ 单个 group，level=null，segments 为空数组
            List<String> levels = new ArrayList<>(2);
            if (byLevel.containsKey(LEVEL_CLIP)) {
                levels.add(LEVEL_CLIP);
            }
            if (byLevel.containsKey(LEVEL_FRAME)) {
                levels.add(LEVEL_FRAME);
            }
            if (levels.isEmpty()) {
                levels.add(null);
            }

            for (String level : levels) {
                // 分组内同层合并（重叠或帧相邻即合并）后按 firstFrameNo 升序
                List<Segment> levelSegments = level == null ? List.of() : byLevel.getOrDefault(level, List.of());
                List<Segment> merged = mergeSegments(levelSegments, alignedFrames);
                int limit = Math.min(Math.min(merged.size(), MAX_SEGMENTS_PER_GROUP), MAX_SEGMENTS_TOTAL - totalSegments);
                if (limit < merged.size()) {
                    truncated = true;
                }
                List<ClipTagSummaryRespVO.TagSegmentVO> segmentVoList = new ArrayList<>(Math.max(limit, 0));
                for (int i = 0; i < limit; i++) {
                    segmentVoList.add(toSegmentVo(merged.get(i)));
                }
                totalSegments += segmentVoList.size();

                TagCategoryPathResolver.TagPath path = pathMap.get(key.tagCode());
                groupVoList.add(ClipTagSummaryRespVO.TagGroupVO.builder()
                        .tagCode(key.tagCode())
                        .tagName(entry.getValue().getTagName())
                        .tagPath(path == null ? null : path.getTagPath())
                        .categoryNamePath(path == null ? null : path.getCategoryNamePath())
                        .valueType(entry.getValue().getValueType())
                        .tagValue(key.tagValue())
                        .resultSource(key.resultSource())
                        .level(level)
                        .segments(segmentVoList)
                        .build());
            }
        }
        return ClipTagSummaryRespVO.builder()
                .clipNo(clipNo)
                .frameCount(alignedFrames.length)
                .truncated(truncated)
                .groups(groupVoList)
                .build();
    }

    // ==================== 完整分组键组装（/clips/tagSummary/byFullGroupKey，包级可见供算法单测） ====================

    /**
     * 完整分组键组装：分组清单直接由段行派生 → 空洞切段 → 帧号映射 → 同层合并 → 按 (完整分组键, level) 拆组。
     * <p>
     * 与 {@link #assemble} 的差异：分组键增加 {@code target_id}，组元数据（tagName / valueType）取自
     * {@code infra_tag_result} 行本身，不依赖数仓分组统计表。
     *
     * @param clipNo        Clip 业务编号
     * @param alignedFrames A：对齐帧 ts 升序去重数组（纳秒）；为空时返回空汇总
     * @param segmentRows   段行（FRAME / CLIP / UNIVERSE 混合；ts 单位由写入方决定，进入本方法即被归一化为纳秒）
     */
    ClipTagSummaryFullGroupRespVO assembleFullGroup(String clipNo, long[] alignedFrames,
                                                    List<TagSegmentFullGroupRow> segmentRows) {
        if (alignedFrames == null || alignedFrames.length == 0) {
            return emptyFullGroupSummary(clipNo);
        }
        normalizeTimestampsToNanos(segmentRows);

        // 分组键：tagCode + tagValue（valueless 折叠）+ resultSource + targetId；组序按完整键字典序稳定输出
        Map<FullGroupKey, GroupMeta> groupsByKey = new LinkedHashMap<>();
        for (TagSegmentFullGroupRow row : segmentRows) {
            if (LVL_UNIVERSE.equals(row.getLvl()) || StringUtils.isBlank(row.getTagCode())) {
                continue;
            }
            FullGroupKey key = fullGroupKeyOf(row);
            GroupMeta meta = groupsByKey.get(key);
            if (meta == null) {
                groupsByKey.put(key, new GroupMeta(row.getTagName(), row.getValueType()));
            } else {
                meta.fillIfAbsent(row.getTagName(), row.getValueType());
            }
        }
        List<FullGroupKey> sortedKeys = new ArrayList<>(groupsByKey.keySet());
        sortedKeys.sort(FULL_GROUP_KEY_ORDER);
        Map<FullGroupKey, GroupMeta> groups = new LinkedHashMap<>(sortedKeys.size());
        for (FullGroupKey key : sortedKeys) {
            groups.put(key, groupsByKey.get(key));
        }

        // U 全集 → 空洞帧号（A \ U），空洞是 clip 级属性、所有分组共用
        int[] holeFrameNos = computeHoleFrameNos(alignedFrames, extractUniverse(segmentRows));

        Map<FullGroupKey, Map<String, List<Segment>>> segmentsByKey = new HashMap<>();
        for (TagSegmentFullGroupRow row : segmentRows) {
            String lvl = row.getLvl();
            if (LVL_UNIVERSE.equals(lvl)) {
                continue;
            }
            String level = toLevel(lvl);
            if (level == null) {
                log.warn("[clip-tag-full-group-summary] clipNo={} 段行 lvl 未知（{}），已跳过", clipNo, lvl);
                continue;
            }
            FullGroupKey key = fullGroupKeyOf(row);
            if (!groups.containsKey(key)) {
                continue;
            }
            List<Segment> segments = segmentsByKey.computeIfAbsent(key, k -> new HashMap<>())
                    .computeIfAbsent(level, k -> new ArrayList<>());
            if (LVL_CLIP.equals(lvl)) {
                segments.add(toClipLevelSegment(alignedFrames, row));
            } else {
                segments.addAll(toFrameLevelSegments(clipNo, alignedFrames, holeFrameNos, row));
            }
        }

        return buildFullGroupResponse(clipNo, alignedFrames, groups, segmentsByKey);
    }

    private static FullGroupKey fullGroupKeyOf(TagSegmentFullGroupRow row) {
        String groupValue = isValueless(row.getValueType()) ? null : row.getGValue();
        return new FullGroupKey(row.getTagCode(), groupValue, row.getResultSource(), row.getTargetId());
    }

    /**
     * 按完整分组键的序拼装响应：目录路径一次批量解析，分组按 level 拆成 1~2 个 group，
     * 分组内段先同层合并再截断（与 {@link #buildResponse} 同口径）。
     */
    private ClipTagSummaryFullGroupRespVO buildFullGroupResponse(
            String clipNo, long[] alignedFrames,
            Map<FullGroupKey, GroupMeta> groups,
            Map<FullGroupKey, Map<String, List<Segment>>> segmentsByKey) {
        Map<String, TagCategoryPathResolver.TagPath> pathMap = tagCategoryPathResolver.resolve(
                groups.keySet().stream().map(FullGroupKey::tagCode).toList());

        boolean truncated = false;
        int totalSegments = 0;
        List<ClipTagSummaryFullGroupRespVO.TagGroupVO> groupVoList = new ArrayList<>();
        for (Map.Entry<FullGroupKey, GroupMeta> entry : groups.entrySet()) {
            FullGroupKey key = entry.getKey();
            Map<String, List<Segment>> byLevel = segmentsByKey.getOrDefault(key, Map.of());

            // 同一完整分组键按层级拆成 1~2 个 group：CLIP 在前、FRAME 在后；无明细段时单个 group，level=null
            List<String> levels = new ArrayList<>(2);
            if (byLevel.containsKey(LEVEL_CLIP)) {
                levels.add(LEVEL_CLIP);
            }
            if (byLevel.containsKey(LEVEL_FRAME)) {
                levels.add(LEVEL_FRAME);
            }
            if (levels.isEmpty()) {
                levels.add(null);
            }

            for (String level : levels) {
                List<Segment> levelSegments = level == null ? List.of() : byLevel.getOrDefault(level, List.of());
                List<Segment> merged = mergeSegments(levelSegments, alignedFrames);
                int limit = Math.min(Math.min(merged.size(), MAX_SEGMENTS_PER_GROUP), MAX_SEGMENTS_TOTAL - totalSegments);
                if (limit < merged.size()) {
                    truncated = true;
                }
                List<ClipTagSummaryFullGroupRespVO.TagSegmentVO> segmentVoList = new ArrayList<>(Math.max(limit, 0));
                for (int i = 0; i < limit; i++) {
                    segmentVoList.add(toFullGroupSegmentVo(merged.get(i)));
                }
                totalSegments += segmentVoList.size();

                TagCategoryPathResolver.TagPath path = pathMap.get(key.tagCode());
                groupVoList.add(ClipTagSummaryFullGroupRespVO.TagGroupVO.builder()
                        .tagCode(key.tagCode())
                        .tagName(entry.getValue().getTagName())
                        .tagPath(path == null ? null : path.getTagPath())
                        .categoryNamePath(path == null ? null : path.getCategoryNamePath())
                        .valueType(entry.getValue().getValueType())
                        .tagValue(key.tagValue())
                        .resultSource(key.resultSource())
                        .level(level)
                        .targetId(key.targetId())
                        .segments(segmentVoList)
                        .build());
            }
        }
        return ClipTagSummaryFullGroupRespVO.builder()
                .clipNo(clipNo)
                .frameCount(alignedFrames.length)
                .truncated(truncated)
                .groups(groupVoList)
                .build();
    }

    // ==================== 目标物列表组装（/clips/tagSummary/targets，包级可见供算法单测） ====================

    /**
     * 目标物列表组装：按 {@code target_id} 分组 → 组内帧号 min/max → 标签去重 → 目录路径拼装。
     *
     * @param clipNo        Clip 业务编号
     * @param alignedFrames A：对齐帧 ts 升序去重数组（纳秒）
     * @param rows          ②目标物标签行（ts 单位由写入方决定，进入本方法即被归一化为纳秒）
     */
    ClipTargetListRespVO assembleTargetList(String clipNo, long[] alignedFrames, List<TargetRow> rows) {
        if (rows == null || rows.isEmpty()) {
            return emptyTargetList(clipNo);
        }
        // 行的 ts 单位由写入方决定（毫秒或纳秒），先统一归一化为纳秒再进算法（对齐帧 A 恒为纳秒）
        normalizeTargetTimestampsToNanos(rows);

        // 分组键 target_id，组序沿用 SQL 的 ORDER BY target_id（LinkedHashMap），前端行序才稳定
        Map<String, List<TargetRow>> byTarget = new LinkedHashMap<>();
        for (TargetRow row : rows) {
            if (StringUtils.isBlank(row.getTargetId())) {
                continue;
            }
            byTarget.computeIfAbsent(row.getTargetId(), k -> new ArrayList<>()).add(row);
        }
        if (byTarget.isEmpty()) {
            return emptyTargetList(clipNo);
        }

        // 目录路径与标签汇总链路共用同一份解析逻辑，一次批量解析全部 tagCode
        Map<String, TagCategoryPathResolver.TagPath> pathMap = tagCategoryPathResolver.resolve(
                rows.stream().map(TargetRow::getTagCode).toList());

        List<ClipTargetListRespVO.TargetVO> targets = new ArrayList<>(byTarget.size());
        for (Map.Entry<String, List<TargetRow>> entry : byTarget.entrySet()) {
            List<TargetRow> validRows = dropDriftedFrameRows(clipNo, entry.getKey(), entry.getValue(), alignedFrames);
            if (validRows.isEmpty()) {
                log.warn("[clip-target-list] clipNo={} 目标物 {} 的全部行均被丢弃（FRAME 行 ts 不在对齐帧列表中），该目标物不进响应",
                        clipNo, entry.getKey());
                continue;
            }
            int firstNo = Integer.MAX_VALUE;
            int lastNo = Integer.MIN_VALUE;
            for (TargetRow row : validRows) {
                int rowFirstNo;
                int rowLastNo;
                if (LVL_FRAME.equals(row.getEntityType())) {
                    // FRAME 行：start_time 精确匹配 A，首尾帧号同为该帧（帧级信息只有命中帧没有区间）
                    rowFirstNo = rowLastNo = exactFrameNo(alignedFrames, row.getStartTime());
                } else {
                    // CLIP 行（防御起见未知 entity_type 同样按区间向外取）：首尾帧向外取
                    rowFirstNo = outwardFirstFrameNo(alignedFrames, row.getStartTime());
                    rowLastNo = outwardLastFrameNo(alignedFrames, row.getEndTime());
                    if (rowFirstNo > rowLastNo) {
                        // start_time > end_time 的脏数据：收敛为单帧段，不整行丢弃（与既有 clip 级逻辑一致）
                        log.warn("[clip-target-list] clipNo={} 目标物 {} 的 CLIP 行首帧号({})大于尾帧号({})，已收敛为单帧：tagCode={}, startTs={}, endTs={}",
                                clipNo, entry.getKey(), rowFirstNo, rowLastNo,
                                row.getTagCode(), row.getStartTime(), row.getEndTime());
                        rowFirstNo = rowLastNo;
                    }
                }
                firstNo = Math.min(firstNo, rowFirstNo);
                lastNo = Math.max(lastNo, rowLastNo);
            }
            List<ClipTargetListRespVO.TagVO> tags = dedupTargetTags(validRows, pathMap);
            targets.add(ClipTargetListRespVO.TargetVO.builder()
                    .targetId(entry.getKey())
                    // 同一目标物的标签来源一致，取组内排序后第一条标签的来源即可
                    .resultSource(tags.isEmpty() ? null : tags.get(0).getResultSource())
                    .targetName(resolveTargetName(tags))
                    .firstFrameTs(String.valueOf(alignedFrames[firstNo - 1]))
                    .lastFrameTs(String.valueOf(alignedFrames[lastNo - 1]))
                    .firstFrameNo(firstNo)
                    .lastFrameNo(lastNo)
                    .tags(tags)
                    .build());
        }
        return ClipTargetListRespVO.builder()
                .clipNo(clipNo)
                .targets(targets)
                .build();
    }

    /**
     * 丢弃 FRAME 行中 start_time 不在 A 中的行（防御分支：dm_clip_frame 覆盖更新后老标签 ts 可能漂移）。
     * 被丢行不参与该组的帧号 min/max 与标签去重；CLIP 行恒有效（向外取总能落在 A 内）。
     */
    private List<TargetRow> dropDriftedFrameRows(String clipNo, String targetId,
                                                 List<TargetRow> rows, long[] alignedFrames) {
        List<TargetRow> validRows = new ArrayList<>(rows.size());
        for (TargetRow row : rows) {
            if (LVL_FRAME.equals(row.getEntityType()) && exactFrameNo(alignedFrames, row.getStartTime()) < 0) {
                log.warn("[clip-target-list] clipNo={} 目标物 {} 的 FRAME 行 start_time 不在对齐帧列表中，已丢弃该行：tagCode={}, resultSource={}, startTs={}",
                        clipNo, targetId, row.getTagCode(), row.getResultSource(), row.getStartTime());
                continue;
            }
            validRows.add(row);
        }
        return validRows;
    }

    /**
     * 组内标签去重（§5.3）：去重键 {@code (tag_code, tag_value折叠后, result_source)}；
     * valueless 类型（NUMBER/BOOL/JSON）折叠 tagValue 为 null，同 code 不同值合并为一条；
     * level 由命中行的 entity_type 派生（FRAME 优先），组内按去重键字典序输出。
     */
    private List<ClipTargetListRespVO.TagVO> dedupTargetTags(List<TargetRow> rows,
                                                             Map<String, TagCategoryPathResolver.TagPath> pathMap) {
        Map<TargetTagKey, TargetTagMeta> tags = new LinkedHashMap<>();
        for (TargetRow row : rows) {
            if (StringUtils.isBlank(row.getTagCode())) {
                continue;
            }
            boolean valueless = isValueless(row.getValueType());
            TargetTagKey key = new TargetTagKey(row.getTagCode(), valueless ? null : row.getTagValue(),
                    row.getResultSource());
            TargetTagMeta meta = tags.get(key);
            if (meta == null) {
                tags.put(key, new TargetTagMeta(row.getTagName(), row.getValueType(),
                        LVL_FRAME.equals(row.getEntityType())));
            } else {
                // 折叠时补齐可能缺失的名称/类型（同 tag_code 理论上唯一，防脏数据）
                meta.fillIfAbsent(row.getTagName(), row.getValueType());
                if (LVL_FRAME.equals(row.getEntityType())) {
                    meta.frameHit = true;
                }
            }
        }
        List<ClipTargetListRespVO.TagVO> tagVoList = new ArrayList<>(tags.size());
        for (Map.Entry<TargetTagKey, TargetTagMeta> entry : tags.entrySet()) {
            tagVoList.add(toTargetTagVo(entry.getKey(), entry.getValue(), pathMap));
        }
        tagVoList.sort(TAG_VO_ORDER);
        return tagVoList;
    }

    /**
     * 目标物名称：取该目标物标签中身份（目标物类型）标签，tagName 与 tagValue 以「-」拼接
     * （tagName 为空时仅 tagValue）。身份清单与统一宽表查询的锚判定共用同一份配置
     * {@code dataclip.query.tag-scope.identity-tag-codes}（精确匹配，同 {@code isIdentityAnchor} 口径）；
     * 多个身份标签时取去重标签序（tagCode 字典序）第一个，值被 valueless 折叠为 null
     * 或清单为空时返回 null。
     */
    private String resolveTargetName(List<ClipTargetListRespVO.TagVO> tags) {
        List<String> identityTagCodes = tagScopeProperties.getIdentityTagCodes();
        if (identityTagCodes == null || identityTagCodes.isEmpty()) {
            return null;
        }
        for (ClipTargetListRespVO.TagVO tag : tags) {
            if (!identityTagCodes.contains(tag.getTagCode()) || StringUtils.isBlank(tag.getTagValue())) {
                continue;
            }
            return StringUtils.isBlank(tag.getTagName())
                    ? tag.getTagValue()
                    : tag.getTagName() + "-" + tag.getTagValue();
        }
        return null;
    }

    /** 目标物标签条目的稳定输出序：(tagCode, tagValue, resultSource) 字典序（null 在前） */
    private static final Comparator<ClipTargetListRespVO.TagVO> TAG_VO_ORDER =
            Comparator.comparing(ClipTargetListRespVO.TagVO::getTagCode,
                            Comparator.nullsFirst(Comparator.naturalOrder()))
                    .thenComparing(ClipTargetListRespVO.TagVO::getTagValue, Comparator.nullsFirst(Comparator.naturalOrder()))
                    .thenComparing(ClipTargetListRespVO.TagVO::getResultSource,
                            Comparator.nullsFirst(Comparator.naturalOrder()));

    /** 去重条目 → 展示 VO：目录路径批量解析表回填，level 由命中行派生（FRAME 优先） */
    private static ClipTargetListRespVO.TagVO toTargetTagVo(TargetTagKey key, TargetTagMeta meta,
                                                            Map<String, TagCategoryPathResolver.TagPath> pathMap) {
        TagCategoryPathResolver.TagPath path = pathMap.get(key.tagCode());
        return ClipTargetListRespVO.TagVO.builder()
                .tagCode(key.tagCode())
                .tagName(meta.tagName)
                .tagPath(path == null ? null : path.getTagPath())
                .categoryNamePath(path == null ? null : path.getCategoryNamePath())
                .valueType(meta.valueType)
                .tagValue(key.tagValue())
                .resultSource(key.resultSource())
                .level(meta.frameHit ? LEVEL_FRAME : LEVEL_CLIP)
                .build();
    }

    /** ②目标物标签行的 ts 归一化为纳秒（原位改写），与汇总链路 {@link #toNanos} 同一分界 */
    private static void normalizeTargetTimestampsToNanos(List<TargetRow> rows) {
        for (TargetRow row : rows) {
            row.setStartTime(toNanos(row.getStartTime()));
            row.setEndTime(toNanos(row.getEndTime()));
        }
    }

    private static ClipTargetListRespVO emptyTargetList(String clipNo) {
        return ClipTargetListRespVO.builder()
                .clipNo(clipNo)
                .targets(List.of())
                .build();
    }

    // ==================== 目标物按帧标签组装（/clips/tagSummary/targetFrames，包级可见供算法单测） ====================

    /**
     * 按帧聚合组装（断点精确分段）：CLIP 行区间向外取帧号后，以「所有 CLIP 区间边界 + 所有 FRAME 命中帧」
     * 为切点切段，FRAME 命中帧把 CLIP 区间断开。每段的标签：FRAME 帧段（单帧）= 覆盖该帧的 CLIP 标签 +
     * 帧级标签合并展示（同键以 FRAME 优先）；其余段 = 完全覆盖该段的 CLIP 标签（同一条标签可出现在多个段）。
     * 段按首帧号升序，段内标签 CLIP 级在前、FRAME 级在后（组内按去重键字典序）。
     * <p>
     * 段内标签只保留展示必需字段（tagName/valueType/tagValue/level），NUMBER 等值类型
     * 不折叠、tagValue 原样返回；去重键 {@code (tag_code, tag_value)}（resultSource 不返回，同键合并）。
     * <p>
     * 例：小型车、位姿覆盖 4-10，方位角逐帧命中 6、7 → 『小型车、位姿』4-5；『小型车、位姿、方位角』6；
     * 『小型车、位姿、方位角』7；『小型车、位姿』8-10。
     *
     * @param clipNo        Clip 业务编号
     * @param targetId      目标物标识
     * @param alignedFrames A：对齐帧 ts 升序去重数组（纳秒）
     * @param rows          ②目标物标签行（ts 单位由写入方决定，进入本方法即被归一化为纳秒）
     */
    ClipTargetFramesRespVO assembleTargetFrames(String clipNo, String targetId,
                                                long[] alignedFrames, List<TargetRow> rows) {
        if (rows == null || rows.isEmpty()) {
            return emptyTargetFrames(clipNo, targetId);
        }
        // 行的 ts 单位由写入方决定（毫秒或纳秒），先统一归一化为纳秒再进算法（对齐帧 A 恒为纳秒）
        normalizeTargetTimestampsToNanos(rows);

        // CLIP 行 → 帧号区间；FRAME 行 → 命中帧（帧内标签去重，FRAME 优先）
        List<ClipIntervalRow> clipIntervals = new ArrayList<>();
        Map<Integer, Map<FrameTagKey, TargetTagMeta>> tagsByFrameNo = new TreeMap<>();
        for (TargetRow row : rows) {
            if (StringUtils.isBlank(row.getTagCode())) {
                continue;
            }
            if (LVL_FRAME.equals(row.getEntityType())) {
                // FRAME 行：start_time 精确匹配 A（帧级信息只有命中帧没有区间）；不在 A 中丢弃 + WARN
                int frameNo = exactFrameNo(alignedFrames, row.getStartTime());
                if (frameNo < 0) {
                    log.warn("[clip-target-frames] clipNo={} 目标物 {} 的 FRAME 行 start_time 不在对齐帧列表中，已丢弃该行：tagCode={}, resultSource={}, startTs={}",
                            clipNo, targetId, row.getTagCode(), row.getResultSource(), row.getStartTime());
                    continue;
                }
                putFrameTag(tagsByFrameNo, frameNo, row, true);
            } else {
                // CLIP 行（防御起见未知 entity_type 同样按区间分段）
                int firstNo = outwardFirstFrameNo(alignedFrames, row.getStartTime());
                int lastNo = outwardLastFrameNo(alignedFrames, row.getEndTime());
                if (firstNo > lastNo) {
                    // start_time > end_time 的脏数据：收敛为单帧，不整行丢弃（与既有 clip 级逻辑一致）
                    log.warn("[clip-target-frames] clipNo={} 目标物 {} 的 CLIP 行首帧号({})大于尾帧号({})，已收敛为单帧：tagCode={}, startTs={}, endTs={}",
                            clipNo, targetId, firstNo, lastNo, row.getTagCode(), row.getStartTime(), row.getEndTime());
                    firstNo = lastNo;
                }
                clipIntervals.add(new ClipIntervalRow(firstNo, lastNo, row));
            }
        }

        List<ClipTargetFramesRespVO.SegmentVO> segments = new ArrayList<>();
        // 断点精确分段：切点 = CLIP 区间边界（firstNo 与 lastNo+1）∪ FRAME 命中帧（frameNo 与 frameNo+1），
        // 相邻切点构成基本段；FRAME 命中帧把 CLIP 区间断开。段内标签见 segmentTags；无标签覆盖的空段不产出
        if (!clipIntervals.isEmpty() || !tagsByFrameNo.isEmpty()) {
            TreeSet<Integer> cuts = new TreeSet<>();
            for (ClipIntervalRow interval : clipIntervals) {
                cuts.add(interval.firstNo());
                cuts.add(interval.lastNo() + 1);
            }
            for (Integer frameNo : tagsByFrameNo.keySet()) {
                cuts.add(frameNo);
                cuts.add(frameNo + 1);
            }
            Integer[] cutList = cuts.toArray(new Integer[0]);
            for (int i = 0; i < cutList.length - 1; i++) {
                int firstNo = cutList[i];
                int lastNo = cutList[i + 1] - 1;
                List<ClipTargetFramesRespVO.TagVO> tags =
                        segmentTags(clipIntervals, tagsByFrameNo, firstNo, lastNo);
                if (tags.isEmpty()) {
                    continue;
                }
                segments.add(ClipTargetFramesRespVO.SegmentVO.builder()
                        .firstFrameTs(String.valueOf(alignedFrames[firstNo - 1]))
                        .lastFrameTs(String.valueOf(alignedFrames[lastNo - 1]))
                        .firstFrameNo(firstNo)
                        .lastFrameNo(lastNo)
                        .tags(tags)
                        .build());
            }
        }
        segments.sort(Comparator.comparingInt(ClipTargetFramesRespVO.SegmentVO::getFirstFrameNo)
                .thenComparingInt(ClipTargetFramesRespVO.SegmentVO::getLastFrameNo));

        return ClipTargetFramesRespVO.builder()
                .clipNo(clipNo)
                .targetId(targetId)
                .segmentCount(segments.size())
                .segments(segments)
                .build();
    }

    /**
     * 基本段 [firstNo, lastNo] 的段内标签：完全覆盖该段的 CLIP 行 +（单帧 FRAME 段时）该帧的帧级标签。
     * 同键 {@code (tag_code, tag_value)} 两层都命中时合并为一条、level 派生以 FRAME 优先；
     * 帧级标签只在 FRAME 命中帧上出现，而命中帧恒为切点，多帧段不可能含帧级行，故按 firstNo 直取。
     */
    private static List<ClipTargetFramesRespVO.TagVO> segmentTags(List<ClipIntervalRow> clipIntervals,
                                                                  Map<Integer, Map<FrameTagKey, TargetTagMeta>> tagsByFrameNo,
                                                                  int firstNo, int lastNo) {
        Map<FrameTagKey, TargetTagMeta> tags = new LinkedHashMap<>();
        for (ClipIntervalRow interval : clipIntervals) {
            if (interval.firstNo() > firstNo || interval.lastNo() < lastNo) {
                continue;   // 未完全覆盖该段
            }
            TargetRow row = interval.row();
            FrameTagKey key = new FrameTagKey(row.getTagCode(), row.getTagValue());
            TargetTagMeta meta = tags.get(key);
            if (meta == null) {
                tags.put(key, new TargetTagMeta(row.getTagName(), row.getValueType(), false));
            } else {
                // 折叠时补齐可能缺失的名称/类型（同 tag_code 理论上唯一，防脏数据）
                meta.fillIfAbsent(row.getTagName(), row.getValueType());
            }
        }
        if (firstNo == lastNo) {
            Map<FrameTagKey, TargetTagMeta> frameTags = tagsByFrameNo.get(firstNo);
            if (frameTags != null) {
                for (Map.Entry<FrameTagKey, TargetTagMeta> entry : frameTags.entrySet()) {
                    TargetTagMeta meta = tags.get(entry.getKey());
                    if (meta == null) {
                        tags.put(entry.getKey(), entry.getValue());
                    } else {
                        // 同键两层都命中：合并为一条，level 以 FRAME 优先
                        meta.fillIfAbsent(entry.getValue().tagName, entry.getValue().valueType);
                        meta.frameHit = true;
                    }
                }
            }
        }
        return sortedFrameTags(tags.entrySet());
    }

    /**
     * 去重条目排序后转精简展示 VO：CLIP 级（frameHit=false）在前、FRAME 级在后，
     * 组内按 (tagCode, tagValue) 字典序（level 由命中行派生，FRAME 优先）
     */
    private static List<ClipTargetFramesRespVO.TagVO> sortedFrameTags(Set<Map.Entry<FrameTagKey, TargetTagMeta>> entries) {
        List<Map.Entry<FrameTagKey, TargetTagMeta>> sorted = new ArrayList<>(entries);
        sorted.sort(Comparator.comparing((Map.Entry<FrameTagKey, TargetTagMeta> entry) -> entry.getValue().frameHit)
                .thenComparing(entry -> entry.getKey().tagCode(),
                        Comparator.nullsFirst(Comparator.naturalOrder()))
                .thenComparing(entry -> entry.getKey().tagValue(), Comparator.nullsFirst(Comparator.naturalOrder())));
        List<ClipTargetFramesRespVO.TagVO> tagVoList = new ArrayList<>(sorted.size());
        for (Map.Entry<FrameTagKey, TargetTagMeta> entry : sorted) {
            tagVoList.add(ClipTargetFramesRespVO.TagVO.builder()
                    .tagName(entry.getValue().tagName)
                    .valueType(entry.getValue().valueType)
                    .tagValue(entry.getKey().tagValue())
                    .level(entry.getValue().frameHit ? LEVEL_FRAME : LEVEL_CLIP)
                    .build());
        }
        return tagVoList;
    }

    /** 帧内登记一条标签命中：frameLevel 决定该条目的 level 派生（FRAME 优先）；tagValue 不折叠 */
    private static void putFrameTag(Map<Integer, Map<FrameTagKey, TargetTagMeta>> tagsByFrameNo,
                                    int frameNo, TargetRow row, boolean frameLevel) {
        FrameTagKey key = new FrameTagKey(row.getTagCode(), row.getTagValue());
        Map<FrameTagKey, TargetTagMeta> tags = tagsByFrameNo.computeIfAbsent(frameNo, k -> new LinkedHashMap<>());
        TargetTagMeta meta = tags.get(key);
        if (meta == null) {
            tags.put(key, new TargetTagMeta(row.getTagName(), row.getValueType(), frameLevel));
        } else {
            // 折叠时补齐可能缺失的名称/类型（同 tag_code 理论上唯一，防脏数据）
            meta.fillIfAbsent(row.getTagName(), row.getValueType());
            if (frameLevel) {
                meta.frameHit = true;
            }
        }
    }

    private static ClipTargetFramesRespVO emptyTargetFrames(String clipNo, String targetId) {
        return ClipTargetFramesRespVO.builder()
                .clipNo(clipNo)
                .targetId(targetId)
                .segmentCount(0)
                .segments(List.of())
                .build();
    }

    // ==================== 段切分与帧号映射（§5） ====================

    /**
     * 同层合并（§5.3 拆分后）：仅在同一层级内按首帧号升序合并
     * {@code next.firstNo <= cur.lastNo + 1}（重叠或帧相邻）的段，取最小首帧 / 最大尾帧；
     * <p>
     * 跨层不再合并：CLIP 级段与 FRAME 级段即使时间轴重叠也各保持一行。
     */
    private static List<Segment> mergeSegments(List<Segment> segments, long[] alignedFrames) {
        if (segments.isEmpty()) {
            return List.of();
        }
        List<Segment> sorted = new ArrayList<>(segments);
        sorted.sort(Comparator.comparingInt(Segment::firstNo).thenComparingInt(Segment::lastNo));
        List<Segment> clipLevel = new ArrayList<>();
        List<Segment> frameLevel = new ArrayList<>();
        for (Segment segment : sorted) {
            (segment.clipLevel() ? clipLevel : frameLevel).add(segment);
        }
        List<Segment> merged = new ArrayList<>(sorted.size());
        merged.addAll(mergeWithinLevel(clipLevel, alignedFrames));
        merged.addAll(mergeWithinLevel(frameLevel, alignedFrames));
        merged.sort(Comparator.comparingInt(Segment::firstNo).thenComparingInt(Segment::lastNo));
        return merged;
    }

    /**
     * 跨层合并（历史口径，保留备用）：帧级段与 clip 级段放进同一条时间轴，按首帧号升序扫描，
     * {@code next.firstNo <= cur.lastNo + 1}（重叠或帧相邻）即合并，levels 取并集。
     * <p>
     * 拆分层级展示后默认路径不再调用；需要回到旧「交集合并展示」口径时直接调本方法。
     */
    private static List<Segment> mergeSegmentsCrossLevel(List<Segment> segments, long[] alignedFrames) {
        if (segments.isEmpty()) {
            return List.of();
        }
        List<Segment> sorted = new ArrayList<>(segments);
        sorted.sort(Comparator.comparingInt(Segment::firstNo).thenComparingInt(Segment::lastNo));
        List<Segment> merged = new ArrayList<>(sorted.size());
        Segment current = sorted.get(0);
        for (int i = 1; i < sorted.size(); i++) {
            Segment next = sorted.get(i);
            if (next.firstNo() <= current.lastNo() + 1) {
                int lastNo = Math.max(current.lastNo(), next.lastNo());
                current = new Segment(current.firstNo(), lastNo,
                        alignedFrames[current.firstNo() - 1], alignedFrames[lastNo - 1],
                        current.clipLevel() || next.clipLevel(),
                        current.frameLevel() || next.frameLevel());
            } else {
                merged.add(current);
                current = next;
            }
        }
        merged.add(current);
        return merged;
    }

    /** 同一层级内的线性合并：入参已按 firstNo 升序且层级一致，重叠/帧相邻即合并 */
    private static List<Segment> mergeWithinLevel(List<Segment> segments, long[] alignedFrames) {
        if (segments.isEmpty()) {
            return List.of();
        }
        List<Segment> merged = new ArrayList<>(segments.size());
        Segment current = segments.get(0);
        for (int i = 1; i < segments.size(); i++) {
            Segment next = segments.get(i);
            if (next.firstNo() <= current.lastNo() + 1) {
                // 首帧号已按升序，current.firstNo 即最小值；尾帧号取较大者，ts 回到 A 取，保证 (ts, no) 成对一致
                int lastNo = Math.max(current.lastNo(), next.lastNo());
                current = new Segment(current.firstNo(), lastNo,
                        alignedFrames[current.firstNo() - 1], alignedFrames[lastNo - 1],
                        current.clipLevel(), current.frameLevel());
            } else {
                merged.add(current);
                current = next;
            }
        }
        merged.add(current);
        return merged;
    }

    /**
     * 帧级 U-段 → 按空洞切分（§5.1）。
     * <p>
     * U-段内部相邻两个命中帧之间不可能夹着任何 U 中的帧（夹了 U-排名就不连续，SQL 已切开），
     * 所以 U-段内部缺的帧一定全部是空洞，按空洞切即为精确的连续段。
     * <p>
     * 边界 ts 不在 A 中时丢弃该段 + WARN（防御分支：dm_clip_frame 覆盖更新后老标签 ts 可能漂移）。
     */
    private List<Segment> toFrameLevelSegments(String clipNo, long[] alignedFrames, int[] holeFrameNos,
                                               TagSegmentRow row) {
        int firstNo = exactFrameNo(alignedFrames, row.getFirstTs());
        int lastNo = exactFrameNo(alignedFrames, row.getLastTs());
        if (firstNo < 0 || lastNo < 0) {
            log.warn("[clip-tag-summary] clipNo={} 帧级段边界 ts 不在对齐帧列表中，已丢弃该段：tagCode={}, tagValue={}, resultSource={}, firstTs={}, lastTs={}",
                    clipNo, row.getTagCode(), row.getGValue(), row.getResultSource(), row.getFirstTs(), row.getLastTs());
            return List.of();
        }
        checkSentinel(clipNo, row, firstNo, lastNo, holeFrameNos);
        List<int[]> subRanges = splitAtHoles(firstNo, lastNo, holeFrameNos);
        List<Segment> segments = new ArrayList<>(subRanges.size());
        for (int[] range : subRanges) {
            segments.add(new Segment(range[0], range[1],
                    alignedFrames[range[0] - 1], alignedFrames[range[1] - 1], false, true));
        }
        return segments;
    }

    /**
     * clip 级区间 → 帧号向外取（§5.2）：首帧取最后一个 {@code ts <= start_time} 的帧，
     * 尾帧取第一个 {@code ts >= end_time} 的帧；start_time / end_time 为 null 或越界时退化为 1 / N。
     * <p>
     * 首尾帧时间统一返回对齐帧的 ts，而不是原始 start_time / end_time，保证 (ts, no) 永远成对一致。
     */
    private Segment toClipLevelSegment(long[] alignedFrames, TagSegmentRow row) {
        int firstNo = outwardFirstFrameNo(alignedFrames, row.getFirstTs());
        int lastNo = outwardLastFrameNo(alignedFrames, row.getLastTs());
        if (firstNo > lastNo) {
            // start_time > end_time 的脏数据：收敛为单帧段，不整段丢弃
            log.warn("[clip-tag-summary] clip 级区间首帧号({})大于尾帧号({})，已收敛为单帧段：tagCode={}, startTs={}, endTs={}",
                    firstNo, lastNo, row.getTagCode(), row.getFirstTs(), row.getLastTs());
            firstNo = lastNo;
        }
        return new Segment(firstNo, lastNo,
                alignedFrames[firstNo - 1], alignedFrames[lastNo - 1], true, false);
    }

    /**
     * 自检哨兵（§5.1）：{@code hit_frames} 应恒等于 {@code (尾帧号 - 首帧号 + 1) - 段内空洞数}。
     * 不等说明数据或算法有问题，只打 WARN，不影响响应。
     */
    private void checkSentinel(String clipNo, TagSegmentRow row, int firstNo, int lastNo, int[] holeFrameNos) {
        if (row.getHitFrames() == null) {
            return;
        }
        long expected = (long) (lastNo - firstNo + 1) - countHolesInRange(firstNo, lastNo, holeFrameNos);
        if (row.getHitFrames() != expected) {
            log.warn("[clip-tag-summary] clipNo={} 帧级段哨兵不一致：tagCode={}, tagValue={}, resultSource={}, hitFrames={}, 期望={}",
                    clipNo, row.getTagCode(), row.getGValue(), row.getResultSource(), row.getHitFrames(), expected);
        }
    }

    /**
     * 按空洞切分帧号区间 [firstNo, lastNo]：空洞严格落在区间内部才切，落在边界上不切
     * （边界帧必属 U，本身不可能是空洞，此处为防御）。
     *
     * @return 子区间列表（每个元素为 {起帧号, 止帧号}），至少一个元素
     */
    private static List<int[]> splitAtHoles(int firstNo, int lastNo, int[] holeFrameNos) {
        List<int[]> subRanges = new ArrayList<>();
        int start = firstNo;
        for (int holeFrameNo : holeFrameNos) {
            if (holeFrameNo <= firstNo) {
                continue;
            }
            if (holeFrameNo >= lastNo) {
                break;
            }
            subRanges.add(new int[]{start, holeFrameNo - 1});
            start = holeFrameNo + 1;
        }
        subRanges.add(new int[]{start, lastNo});
        return subRanges;
    }

    /** 区间 [firstNo, lastNo] 内的空洞数（含端点；holeFrameNos 升序） */
    private static int countHolesInRange(int firstNo, int lastNo, int[] holeFrameNos) {
        int count = 0;
        for (int holeFrameNo : holeFrameNos) {
            if (holeFrameNo < firstNo) {
                continue;
            }
            if (holeFrameNo > lastNo) {
                break;
            }
            count++;
        }
        return count;
    }

    /** ts 精确定位帧号（1 起）；不在 A 中返回 -1 */
    private static int exactFrameNo(long[] alignedFrames, Long frameTs) {
        if (frameTs == null) {
            return -1;
        }
        int index = Arrays.binarySearch(alignedFrames, frameTs);
        return index < 0 ? -1 : index + 1;
    }

    /**
     * ts 就近吸附到最近的对齐帧 ts（FRAME 行漂移兜底）：精确命中即原值；
     * 落在两帧之间取时间距离更近者，等距取较早帧；早于首帧 / 晚于尾帧取端点帧。
     * 入参 ts 须已归一化为纳秒（与 A 同量级）。
     */
    private static long nearestFrameTs(long[] alignedFrames, long ts) {
        int index = Arrays.binarySearch(alignedFrames, ts);
        if (index >= 0) {
            return alignedFrames[index];
        }
        int insertionPoint = -index - 1;
        if (insertionPoint == 0) {
            return alignedFrames[0];
        }
        if (insertionPoint == alignedFrames.length) {
            return alignedFrames[alignedFrames.length - 1];
        }
        long before = alignedFrames[insertionPoint - 1];
        long after = alignedFrames[insertionPoint];
        return ts - before <= after - ts ? before : after;
    }

    /** 首帧号：最后一个 {@code ts <= startTs} 的帧；startTs 为 null 或早于 A[0] 时取 1 */
    private static int outwardFirstFrameNo(long[] alignedFrames, Long startTs) {
        if (startTs == null) {
            return 1;
        }
        // upperBound：第一个 > startTs 的下标，即「<= startTs 的元素个数」，也就是最后一个 <= 的帧号
        int low = 0;
        int high = alignedFrames.length;
        while (low < high) {
            int mid = (low + high) >>> 1;
            if (alignedFrames[mid] <= startTs) {
                low = mid + 1;
            } else {
                high = mid;
            }
        }
        return low == 0 ? 1 : low;
    }

    /** 尾帧号：第一个 {@code ts >= endTs} 的帧；endTs 为 null 或晚于 A[N-1] 时取 N */
    private static int outwardLastFrameNo(long[] alignedFrames, Long endTs) {
        if (endTs == null) {
            return alignedFrames.length;
        }
        // lowerBound：第一个 >= endTs 的下标
        int low = 0;
        int high = alignedFrames.length;
        while (low < high) {
            int mid = (low + high) >>> 1;
            if (alignedFrames[mid] >= endTs) {
                high = mid;
            } else {
                low = mid + 1;
            }
        }
        return low >= alignedFrames.length ? alignedFrames.length : low + 1;
    }

    /**
     * 空洞帧号（A \ U，升序）：完全没有任何标签的对齐帧，clip 级属性、与分组无关。
     *
     * @param alignedFrames A（升序去重）
     * @param universe      U（升序去重）；U 中不属于 A 的元素自然被忽略
     */
    private static int[] computeHoleFrameNos(long[] alignedFrames, long[] universe) {
        List<Integer> holes = new ArrayList<>();
        int cursor = 0;
        for (int i = 0; i < alignedFrames.length; i++) {
            long frameTs = alignedFrames[i];
            while (cursor < universe.length && universe[cursor] < frameTs) {
                cursor++;
            }
            if (cursor < universe.length && universe[cursor] == frameTs) {
                continue;   // 在 U 中，不是空洞
            }
            holes.add(i + 1);
        }
        int[] holeFrameNos = new int[holes.size()];
        for (int i = 0; i < holes.size(); i++) {
            holeFrameNos[i] = holes.get(i);
        }
        return holeFrameNos;
    }

    /** U 全集：UNIVERSE 行的 frame_ts 升序去重 */
    private static long[] extractUniverse(List<? extends TagSegmentRow> segmentRows) {
        return segmentRows.stream()
                .filter(row -> LVL_UNIVERSE.equals(row.getLvl()))
                .map(TagSegmentRow::getFirstTs)
                .filter(Objects::nonNull)
                .mapToLong(Long::longValue)
                .distinct()
                .sorted()
                .toArray();
    }

    // ==================== ①②③ 读取与守卫 ====================

    /** ① 取 dm_clip_frame.frame_ids 原文（缺行返回 null，走 PG 不包熔断，与既有 PG 读取一致） */
    private String loadFrameIds(String clipNo) {
        ClipFrameDO clipFrame = clipFrameRepository.selectByClipNo(clipNo);
        return clipFrame == null ? null : clipFrame.getFrameIds();
    }

    /**
     * 租户内校验 clip 存在：{@code infra_tag_result} 等明细 SQL 均跳过租户改写（无 tenant_id 列），
     * 安全性由本前置校验保证；不存在抛 404。
     */
    private void requireClipExists(String clipNo) {
        if (clipRepository.selectClipByClipNo(clipNo) == null) {
            throw exception(CLIP_NOT_FOUND);
        }
    }

    /**
     * frame_ids（jsonb 数组文本，元素是纳秒 ts 字符串）→ A：升序去重的 long[]。
     * 解析失败或含非数值元素时跳过并 WARN，不因脏数据整条链路失败。
     */
    private long[] parseAlignedFrames(String frameIdsJson) {
        if (StringUtils.isBlank(frameIdsJson)) {
            return new long[0];
        }
        List<String> items;
        try {
            items = JsonUtils.parseArray(frameIdsJson, String.class);
        } catch (Exception e) {
            log.warn("[clip-tag-summary] frame_ids 解析失败，按无对齐帧处理：{}", e.getMessage());
            return new long[0];
        }
        if (CollectionUtils.isEmpty(items)) {
            return new long[0];
        }
        long[] parsed = new long[items.size()];
        int size = 0;
        for (String item : items) {
            if (StringUtils.isBlank(item)) {
                continue;
            }
            long frameTs;
            try {
                frameTs = Long.parseLong(item.trim());
            } catch (NumberFormatException e) {
                log.warn("[clip-tag-summary] frame_ids 含非数值元素，已跳过：{}", item);
                continue;
            }
            // 先解析再自增：写成 parsed[size++] = Long.parseLong(...) 时，Java 先求值左侧下标
            // （size 已自增）再求值右侧，解析抛异常会留下一个值为 0 的幽灵帧并被当成帧 1
            parsed[size++] = frameTs;
        }
        long[] sorted = Arrays.copyOf(parsed, size);
        Arrays.sort(sorted);
        int distinctCount = 0;
        for (int i = 0; i < sorted.length; i++) {
            if (i == 0 || sorted[i] != sorted[i - 1]) {
                sorted[distinctCount++] = sorted[i];
            }
        }
        return Arrays.copyOf(sorted, distinctCount);
    }

    /** ②的 value_type → 需要抹除分组值的 tagCode 清单，下推给③的 SQL（两端必须同口径） */
    private static Set<String> resolveValuelessTagCodes(List<TagGroupRow> groupRows) {
        Set<String> tagCodes = new LinkedHashSet<>();
        for (TagGroupRow row : groupRows) {
            if (StringUtils.isNotBlank(row.getTagCode()) && isValueless(row.getValueType())) {
                tagCodes.add(row.getTagCode());
            }
        }
        return tagCodes;
    }

    /**
     * 排除目录下的标签不参与统计：③ 明细段一并丢弃，避免落入 assemble 的
     * 「明细段在分组统计表中无对应分组」WARN 噪音（UNIVERSE 行 tagCode 为空，不受影响）。
     */
    private static <T extends TagSegmentRow> List<T> dropExcludedSegments(List<T> segmentRows,
                                                                         List<String> excludedTagCodes) {
        if (excludedTagCodes.isEmpty() || segmentRows.isEmpty()) {
            return segmentRows;
        }
        Set<String> excluded = Set.copyOf(excludedTagCodes);
        List<T> kept = new ArrayList<>(segmentRows.size());
        for (T row : segmentRows) {
            if (row.getTagCode() != null && excluded.contains(row.getTagCode())) {
                continue;
            }
            kept.add(row);
        }
        return kept;
    }

    /**
     * 质量分组值回填：②数仓统计表对 NUMBER/BOOL/JSON 不落 tag_value（恒 null），
     * 按 (tagCode, resultSource) 取③明细段的原始值补齐（质量标签值唯一，首值即唯一值；
     * 查找键复用 GroupKey，tagValue 槽位置 null 表示不限值）。
     * 明细无段（T+1 延迟）时保持 null，与「分组在、segments 空」口径一致。
     */
    private static void backfillQualityGroupValues(List<TagGroupRow> groupRows, List<TagSegmentRow> segmentRows) {
        Map<GroupKey, String> valueByCodeSource = new HashMap<>();
        for (TagSegmentRow row : segmentRows) {
            if (row.getTagCode() != null && StringUtils.isNotBlank(row.getGValue())) {
                valueByCodeSource.putIfAbsent(new GroupKey(row.getTagCode(), null, row.getResultSource()), row.getGValue());
            }
        }
        for (TagGroupRow row : groupRows) {
            if (StringUtils.isBlank(row.getTagValue())) {
                String value = valueByCodeSource.get(new GroupKey(row.getTagCode(), null, row.getResultSource()));
                if (value != null) {
                    row.setTagValue(value);
                }
            }
        }
    }

    private static boolean isValueless(String valueType) {
        return valueType != null && VALUELESS_VALUE_TYPES.contains(valueType.trim().toUpperCase(Locale.ROOT));
    }

    /**
     * guarded 失败（熔断打开 / 超时 / 查询异常）→ 抛对应错误码，**不做任何查库降级**、不返回半成品数据（§9）。
     * 错误码复用既有 {@link QueryEngineErrorCodeEnum}，不新增。
     */
    private void ensureSourceSuccess(GuardedResult<?> guarded) {
        if (guarded.success()) {
            return;
        }
        String error = guarded.error();
        QueryEngineErrorCodeEnum errorCode = QueryEngineErrorCodeEnum.matchError(error)
                .orElse(QueryEngineErrorCodeEnum.SOURCE_UNAVAILABLE);
        log.error("[clip-tag-summary] 数据源查询失败，不做查库降级：{}", error);
        throw new ServiceException(Integer.valueOf(errorCode.getValue()),
                errorCode.getDescription() + "：" + errorCode.detail(error));
    }

    private static ClipTagSummaryRespVO emptySummary(String clipNo) {
        return ClipTagSummaryRespVO.builder()
                .clipNo(clipNo)
                .frameCount(0)
                .truncated(false)
                .groups(List.of())
                .build();
    }

    private static ClipTagSummaryRespVO.TagSegmentVO toSegmentVo(Segment segment) {
        return ClipTagSummaryRespVO.TagSegmentVO.builder()
                .firstFrameTs(String.valueOf(segment.firstTs()))
                .lastFrameTs(String.valueOf(segment.lastTs()))
                .firstFrameNo(segment.firstNo())
                .lastFrameNo(segment.lastNo())
                .build();
    }

    private static ClipTagSummaryFullGroupRespVO emptyFullGroupSummary(String clipNo) {
        return ClipTagSummaryFullGroupRespVO.builder()
                .clipNo(clipNo)
                .frameCount(0)
                .truncated(false)
                .groups(List.of())
                .build();
    }

    private static ClipTagSummaryFullGroupRespVO.TagSegmentVO toFullGroupSegmentVo(Segment segment) {
        return ClipTagSummaryFullGroupRespVO.TagSegmentVO.builder()
                .firstFrameTs(String.valueOf(segment.firstTs()))
                .lastFrameTs(String.valueOf(segment.lastTs()))
                .firstFrameNo(segment.firstNo())
                .lastFrameNo(segment.lastNo())
                .build();
    }

    /** 明细段 lvl（FRAME / CLIP）→ 对外 group level；非 FRAME/CLIP 返回 null */
    private static String toLevel(String lvl) {
        if (LVL_CLIP.equals(lvl)) {
            return LEVEL_CLIP;
        }
        if (LVL_FRAME.equals(lvl)) {
            return LEVEL_FRAME;
        }
        return null;
    }

    // ==================== 内部值对象 ====================

    /**
     * 目标物组内标签去重键 {@code (tag_code, tag_value折叠后, result_source)}。
     * valueless 类型的 tagValue 恒为 null（折叠口径与汇总链路一致）。
     */
    private record TargetTagKey(String tagCode, String tagValue, String resultSource) {
    }

    /** CLIP 行换算后的帧号区间 + 原始行（断点分段时按区间完全覆盖判定，段内标签回读原始行取值） */
    private record ClipIntervalRow(int firstNo, int lastNo, TargetRow row) {
    }

    /**
     * 按帧标签去重键 {@code (tag_code, tag_value)}：NUMBER 等值类型不折叠，不同值各自成条；
     * resultSource 不对外返回，同键不同来源合并为一条。
     */
    private record FrameTagKey(String tagCode, String tagValue) {
    }

    /** 目标物标签条目展示元数据；折叠多行时补齐缺失的名称/值类型，level 由命中行派生（FRAME 优先） */
    private static final class TargetTagMeta {

        private String tagName;
        private String valueType;
        private boolean frameHit;

        private TargetTagMeta(String tagName, String valueType, boolean frameHit) {
            this.tagName = tagName;
            this.valueType = valueType;
            this.frameHit = frameHit;
        }

        private void fillIfAbsent(String candidateTagName, String candidateValueType) {
            if (StringUtils.isBlank(tagName) && StringUtils.isNotBlank(candidateTagName)) {
                tagName = candidateTagName;
            }
            if (StringUtils.isBlank(valueType) && StringUtils.isNotBlank(candidateValueType)) {
                valueType = candidateValueType;
            }
        }
    }

    /**
     * 统计分组键 {@code (tag_code, g_value, result_source)}。
     * <p>层级不进本键：level 由明细段（lvl）派生，段按 {@code (分组键, level)} 二次分桶后拆成多个 group；
     * valueless 类型的 g_value 恒为 null（两端同口径；质量链路不抹值，g_value 原样保留）。
     */
    private record GroupKey(String tagCode, String tagValue, String resultSource) {
    }

    /**
     * 完整分组键 {@code (tag_code, g_value, result_source, target_id)}。
     * <p>level 不进本键：段按 {@code (完整分组键, level)} 二次分桶后拆成多个 group；
     * valueless 类型的 g_value 恒为 null。
     */
    private record FullGroupKey(String tagCode, String tagValue, String resultSource, String targetId) {
    }

    /** 完整分组键稳定输出序：(tagCode, tagValue, resultSource, targetId) 字典序（null 在前） */
    private static final Comparator<FullGroupKey> FULL_GROUP_KEY_ORDER =
            Comparator.comparing(FullGroupKey::tagCode, Comparator.nullsFirst(Comparator.naturalOrder()))
                    .thenComparing(FullGroupKey::tagValue, Comparator.nullsFirst(Comparator.naturalOrder()))
                    .thenComparing(FullGroupKey::resultSource, Comparator.nullsFirst(Comparator.naturalOrder()))
                    .thenComparing(FullGroupKey::targetId, Comparator.nullsFirst(Comparator.naturalOrder()));

    /** 帧号区间段：ts 恒取对齐帧的 ts，保证 (ts, no) 成对一致 */
    private record Segment(int firstNo, int lastNo, long firstTs, long lastTs,
                           boolean clipLevel, boolean frameLevel) {
    }

    /** 分组展示元数据；valueless 折叠多行时补齐缺失的名称 / 值类型 */
    private static final class GroupMeta {

        private String tagName;
        private String valueType;

        private GroupMeta(String tagName, String valueType) {
            this.tagName = tagName;
            this.valueType = valueType;
        }

        private String getTagName() {
            return tagName;
        }

        private String getValueType() {
            return valueType;
        }

        private void fillIfAbsent(String candidateTagName, String candidateValueType) {
            if (StringUtils.isBlank(tagName) && StringUtils.isNotBlank(candidateTagName)) {
                tagName = candidateTagName;
            }
            if (StringUtils.isBlank(valueType) && StringUtils.isNotBlank(candidateValueType)) {
                valueType = candidateValueType;
            }
        }
    }
}
