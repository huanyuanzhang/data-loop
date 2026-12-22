package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.controller.vo.clip.MetadataFilterReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import com.deepway.adc.datamini.controller.vo.distribution.AllDistributionRespVO;
import com.deepway.adc.datamini.controller.vo.distribution.BucketSpecReqVO;
import com.deepway.adc.datamini.controller.vo.distribution.DistributionReqVO;
import com.deepway.adc.datamini.controller.vo.distribution.QualityDistributionRespVO;
import com.deepway.adc.datamini.controller.vo.distribution.TagDistributionRespVO;
import com.deepway.adc.datamini.controller.vo.distribution.TimeDistributionRespVO;
import com.deepway.adc.datamini.dal.dataobject.QualityBucketDO;
import com.deepway.adc.datamini.dal.dataobject.TimeBucketDO;
import com.deepway.adc.datamini.dal.mapper.selectdb.dto.TagStatsRow;
import com.deepway.adc.datamini.enums.StandardizationStatusEnum;
import com.deepway.adc.datamini.repository.ClipRepository;
import com.deepway.adc.datamini.repository.query.tag.TagSearchQuery;
import com.deepway.adc.datamini.repository.query.tag.TagStatWarehouseQuery;
import com.deepway.adc.datamini.repository.selectdb.TagStatRepository;
import com.deepway.adc.datamini.config.DistributionProperties;
import com.deepway.adc.datamini.service.DistributionService;
import com.deepway.adc.datamini.service.adapter.metadata.MetadataQueryBuilder;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver.DtRange;
import com.deepway.adc.datamini.service.adapter.tagging.TagFormRouter;
import com.deepway.adc.datamini.service.adapter.tagging.TagFormRouter.TagQueryForm;
import com.deepway.adc.datamini.service.adapter.tagging.TaggingQueryBuilder;
import com.deepway.adc.datamini.service.dto.query.GuardedResult;
import com.deepway.adc.datamini.service.support.QueryEngine;
import com.deepway.adc.datamini.service.support.QueryExecutor;
import com.deepway.adc.datamini.service.support.QueryPlanBuilder;
import com.deepway.adc.datamini.service.support.TagResultSourceCodes;
import com.deepway.adc.datamini.service.support.TagStatCategoryTagRegistry;
import jakarta.annotation.Resource;
import org.apache.commons.lang3.StringUtils;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.validation.annotation.Validated;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.TreeMap;
import java.util.function.Supplier;

import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_RESULT_SOURCE_INVALID;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;

/**
 * 分布统计服务实现 — 统计 SQL 直接执行，不做引擎编排
 * <p>
 * 三种分布统计各自独立实现：
 * <ul>
 *   <li>tagDistribution → TagStatRepository.tagSearchStats</li>
 *   <li>timeDistribution → ClipRepository.selectTimeDistribution</li>
 *   <li>qualityDistribution → ClipRepository.selectQualityDistribution</li>
 * </ul>
 * <p>
 * 两条执行路径（allDistributions 按入参路由，dist-time/dist-quality 与 dist-tag 各自独立判定；单分布端点固定走交集路径）：
 * <ul>
 *   <li>直查快路径：
 *       <ul>
 *         <li>dist-time / dist-quality（canDirectQuery）：tagFilter 与 resultSources 为空且 metadata 条件
 *             均可下推分布 SQL 时，按 collectTime + metadata 条件直接查库表（跳过预过滤与分批下推）；
 *             total 取 dist-time 各桶相加（时间失败降级质量总数）。</li>
 *         <li>dist-tag：先判统计准入（isTagStatAdmitted：standardizationStatus 为空或 = STANDARDIZED）；
 *             未准入（SEGMENTED / STANDARDIZING / FAILED）时 clip 尚未标准化、不会产生 tag，
 *             快路径与交集路径均不执行（空桶）。准入且 tagFilter 为空、metadataFilter 不含数仓不可
 *             表达字段、collectTime 可派生日期闭区间时（canTagFastQuery）走数仓单表直查
 *             （tagDistributionFromWarehouse）；tagFilter 非空或含不可表达字段时回退交集路径
 *             （数仓保留期长、任意区间可查，不再做固定窗口门禁）。</li>
 *       </ul></li>
 *   <li>交集路径：先经 QueryEngine.intersectClipIds 取入参条件的交集 clipIds
 *       （含 resultSources 收窄；引擎内熔断守卫 + 游标分页累积全部匹配），四个统计与 total
 *       共用同一份 clipIds 下推统计；条件无匹配时返回空桶
 *       （metadata/tag 条件均为空时，collectTime 作为 Metadata 条件参与预过滤）。</li>
 * </ul>
 * <p>
 * 交集 clipIds 按 distribution.batch-size 分批下推（避免 IN 子句参数量超出数据库 SQL 长度上限），
 * 应用侧内存聚合：批次按序切分两两不相交，COUNT(DISTINCT clip_id) 以 clip 为去重单位，计数跨批可加；
 * tag 分布的 top-N 截断与 time 分布的 MIN/MAX 极值同样在应用侧聚合完成（SQL 端 LIMIT 分批下推时关闭）。
 * <p>
 * 交集超过 distribution.max-clip-ids 时仅统计前 N 条，其余丢弃（占比口径随截断样本；
 * AllDistributionRespVO.total 等总量信息仍取全量交集）。
 */
@Service
@Validated
@Slf4j
public class DistributionServiceImpl implements DistributionService {

    @Resource
    private TagStatRepository tagStatRepository;
    @Resource
    private ClipRepository clipRepository;
    @Resource
    private TaggingQueryBuilder taggingQueryBuilder;
    @Resource
    private TagFormRouter tagFormRouter;
    @Resource
    private DtRangeResolver dtRangeResolver;
    @Resource
    private QueryExecutor queryExecutor;
    @Resource
    private QueryEngine queryEngine;
    @Resource
    private QueryPlanBuilder queryPlanBuilder;
    @Resource
    private DistributionProperties distributionProperties;
    @Resource
    private TagStatCategoryTagRegistry tagStatCategoryTagRegistry;

    /** 直查下推条件构造器（无状态，与 MetadataSourceAdapter 共用同一构建规则） */
    private final MetadataQueryBuilder metadataQueryBuilder = new MetadataQueryBuilder();

    /** 完整 clip_id 长度：clipNo 长度=60 视为完整编号，数仓直查按精确等值下推，否则 LIKE '%…%'（与 TaggingSourceAdapter 对齐） */
    private static final int CLIP_NO_EXACT_LENGTH = 60;

    @Override
    public TagDistributionRespVO tagDistribution(DistributionReqVO request) {
        validateAndNormalizeResultSources(request);
        // 准入：standardizationStatus 非空且非 STANDARDIZED 时 clip 未标准化、不产生 tag，
        // 交集统计必然为空 → 直接空桶（省去 intersectClipIds 预过滤，与 allDistributions 口径一致）
        if (!isTagStatAdmitted(request.getMetadataFilter())) {
            return new TagDistributionRespVO(List.of());
        }
        return tagDistribution(request, resolvePreFilterClipIds(request));
    }

    /**
     * 标签分布：以交集 clipIds 下推统计
     *
     * @param clipIds 预过滤交集 clipId 集合（来自 QueryEngine.intersectClipIds），空列表表示无匹配 clip
     */
    private TagDistributionRespVO tagDistribution(DistributionReqVO request, List<String> clipIds) {
        // 空列表不可下推（SQL 的 clipIds.size() > 0 判断会退化为全量统计），无匹配时直接返回空桶
        if (clipIds.isEmpty()) {
            return new TagDistributionRespVO(List.of());
        }
        clipIds = truncateToLimit("tagDistribution", clipIds);

        BucketSpecReqVO bucketSpec = request.getBucketSpec();

        // 1. 构造 TagSearchQuery（stats 模式），交集 clipIds 下推
        //    v4（4.7）：形态判定 + dt 派生；拒绝/缺失时返回 null → 空桶（绝不全表扫）
        TagSearchQuery query = buildStatsQuery(request, bucketSpec, clipIds);
        if (query == null) {
            return new TagDistributionRespVO(List.of());
        }

        // 2. 分批下推统计 + 应用侧聚合：批次两两不相交，COUNT(DISTINCT clip_id) 计数跨批可加；
        //    withBatch 已置 null 关闭 SQL 端 LIMIT（单批截断会失真全局 top-N），聚合后应用侧截断；
        //    excludedTagCodes：排除目录下的标签不参与统计（SQL 端 NOT IN）
        List<String> excludedTagCodes = tagStatCategoryTagRegistry.excludedTagCodes();
        Map<String, TagAgg> aggs = new LinkedHashMap<>();
        for (List<String> batch : partitionClipIds(clipIds)) {
            List<TagStatsRow> rows = tagStatRepository.tagSearchStats(withBatch(query, batch), excludedTagCodes);
            for (TagStatsRow row : rows) {
                // key 以 tagValue 为维度（tag_value 分组）或仅 tagCode（全标签分组），分隔符避免键串接歧义
                String key = row.tagCode() + '\u0001' + (row.tagValue() != null ? row.tagValue() : "");
                TagAgg agg = aggs.computeIfAbsent(key,
                        k -> new TagAgg(row.tagCode(), row.tagName(), row.tagValue()));
                agg.count += row.clipCount() != null ? row.clipCount() : 0;
                if (agg.tagName == null) {
                    agg.tagName = row.tagName();
                }
            }
        }

        // 3. 占比分母：交集 clipIds 即符合条件的全部 clip（应用侧已知，与分批无关）
        long total = clipIds.size();

        // 4. 应用侧 top-N 截断（等价原 SQL 的 ORDER BY clipCount DESC LIMIT limit；并列时保持首现顺序）
        List<TagDistributionRespVO.TagBucket> buckets = aggs.values().stream()
                .sorted(Comparator.comparingLong((TagAgg a) -> a.count).reversed())
                .limit(query.limit() != null ? query.limit() : 50)
                .map(agg -> {
                    String tagName = agg.tagName != null ? agg.tagName : agg.tagCode;
                    String percentage = formatPercentage(agg.count, total);
                    return new TagDistributionRespVO.TagBucket(
                            null, agg.tagCode, tagName, agg.tagValue,
                            agg.count, percentage);
                })
                .toList();

        return new TagDistributionRespVO(buckets);
    }

    @Override
    public TimeDistributionRespVO timeDistribution(DistributionReqVO request) {
        validateAndNormalizeResultSources(request);
        return timeDistribution(request, resolvePreFilterClipIds(request));
    }

    /**
     * 时间分布：以交集 clipIds 下推统计
     *
     * @param clipIds 预过滤交集 clipId 集合（来自 QueryEngine.intersectClipIds），空列表表示无匹配 clip
     */
    private TimeDistributionRespVO timeDistribution(DistributionReqVO request, List<String> clipIds) {
        // 空列表不可下推（SQL 的 clipIds.size() > 0 判断会退化为全量统计），无匹配时直接返回空桶
        if (clipIds.isEmpty()) {
            return new TimeDistributionRespVO(List.of());
        }
        clipIds = truncateToLimit("timeDistribution", clipIds);

        // 1. 计算 dateFormat（PostgreSQL TO_CHAR 格式）
        String dateFormat = resolveDateFormat(request.getBucketSpec());

        // 2. 分批下推统计 + 应用侧聚合：同桶计数跨批相加，start/end 跨批取极值
        //    （TreeMap 按 timeLabel 排序，等价原 SQL 的 ORDER BY timeLabel）
        Map<String, TimeAgg> aggs = new TreeMap<>();
        for (List<String> batch : partitionClipIds(clipIds)) {
            List<TimeBucketDO> timeBuckets = clipRepository.selectTimeDistribution(Map.of(), dateFormat, batch);
            for (TimeBucketDO tb : timeBuckets) {
                TimeAgg agg = aggs.computeIfAbsent(tb.timeLabel(), k -> new TimeAgg());
                agg.count += tb.count();
                // start/end 为 PG 时间戳文本（定宽格式），字典序即时间序，仅作桶起止标注
                if (agg.start == null || tb.start().compareTo(agg.start) < 0) {
                    agg.start = tb.start();
                }
                if (agg.end == null || tb.end().compareTo(agg.end) > 0) {
                    agg.end = tb.end();
                }
            }
        }

        // 3. 占比分母：交集 clipIds 即符合条件的全部 clip（应用侧已知，与分批无关）
        long total = clipIds.size();

        // 4. 组装响应
        List<TimeDistributionRespVO.TimeBucket> buckets = aggs.entrySet().stream()
                .map(e -> new TimeDistributionRespVO.TimeBucket(
                        e.getKey(), e.getValue().start, e.getValue().end, e.getValue().count,
                        formatPercentage(e.getValue().count, total)))
                .toList();

        return new TimeDistributionRespVO(buckets);
    }

    @Override
    public QualityDistributionRespVO qualityDistribution(DistributionReqVO request) {
        validateAndNormalizeResultSources(request);
        return qualityDistribution(request, resolvePreFilterClipIds(request));
    }

    /**
     * 质量分布：以交集 clipIds 下推统计
     *
     * @param clipIds 预过滤交集 clipId 集合（来自 QueryEngine.intersectClipIds），空列表表示无匹配 clip
     */
    private QualityDistributionRespVO qualityDistribution(DistributionReqVO request, List<String> clipIds) {
        // 空列表不可下推（SQL 的 clipIds.size() > 0 判断会退化为全量统计），无匹配时直接返回空桶
        if (clipIds.isEmpty()) {
            return new QualityDistributionRespVO(0, 0, 0, 0, 0, "0.00%", "0.00%", "0.00%", "0.00%");
        }
        clipIds = truncateToLimit("qualityDistribution", clipIds);

        // 1. 分批下推统计 + 应用侧聚合：批次两两不相交，各状态计数跨批可加
        Map<String, Long> statusCounts = new LinkedHashMap<>();
        for (List<String> batch : partitionClipIds(clipIds)) {
            List<QualityBucketDO> qualityBuckets = clipRepository.selectQualityDistribution(Map.of(), batch);
            for (QualityBucketDO qb : qualityBuckets) {
                statusCounts.merge(qb.qualityStatus(), qb.count(), Long::sum);
            }
        }

        // 2. 按枚举填充（与直查路径共用组装逻辑）
        return buildQualityResponse(statusCounts);
    }

    @Override
    public AllDistributionRespVO allDistributions(DistributionReqVO request) {
        // 1. 路由：dist-time / dist-quality 与 dist-tag 各自独立判定是否走直查快路径。
        //    - dist-time / dist-quality：canDirectQuery（tagFilter 与 resultSources 为空且 metadata 条件
        //      均可下推分布 SQL）为真时，按 collectTime + metadata 条件直接查库表，跳过 intersectClipIds
        //      预过滤；否则走交集路径。
        //    - dist-tag：先判 tag 统计准入（isTagStatAdmitted：standardizationStatus 为空或 STANDARDIZED），
        //      未准入（其余标准化状态的 clip 未标准化、不产生 tag）时快路径与交集路径均不执行（空桶）；
        //      准入后再判 canTagFastQuery（tagFilter 与 resultSources 为空 + metadataFilter 不含数仓
        //      不可表达字段 + collectTime 可派生日期闭区间）为真时走快路径（数仓直查）；
        //      tagFilter/resultSources 非空或含不可表达字段时走交集路径（dist-time/dist-quality 的
        //      直查判定相互独立，不受影响）。
        //    交集口径：任一分布走交集路径即经 QueryEngine.intersectClipIds 解析一次（含 resultSources 收窄，
        //    引擎内熔断守卫 + 游标分页累积全部匹配），四个统计与 total 共用同一份 clipIds 下推统计
        //    （dist-tag 快路径回退时亦复用）；每个任务使用独立 sourceName 决定熔断器与超时配置
        validateAndNormalizeResultSources(request);
        boolean direct = canDirectQuery(request);
        // tag 统计准入：standardizationStatus 非空且非 STANDARDIZED 时 clip 未标准化、不产生 tag
        boolean tagAdmitted = isTagStatAdmitted(request.getMetadataFilter());
        boolean tagFast = canTagFastQuery(request);
        boolean tagSlow = tagAdmitted && !tagFast;
        // 收窄口径：clipIds 含 resultSources（无来源时即基础口径），走交集的统计与 total 共用同一交集。
        // 解析条件：dist-time/dist-quality 走交集（!direct）或 dist-tag 走交集（tagSlow，如 metadata 含
        // 分布 SQL 可表达但数仓不可表达的字段——qualityStatus 等，或 resultSources 非空）任一命中即解析一次；
        // 均无需（直查且 dist-tag 快路径/未准入）时跳过。resultSources 非空时 direct 与 tagFast 恒为假，
        // 交集必然覆盖全部任务
        boolean needPreFilter = !direct || tagSlow;
        final List<String> clipIds;
        final long preFilterTotal;
        if (!needPreFilter) {
            clipIds = null;
            preFilterTotal = 0L;
        } else {
            clipIds = resolvePreFilterClipIds(request);
            preFilterTotal = clipIds.size();
        }

        Map<String, Supplier<Object>> tasks = new LinkedHashMap<>();
        if (!tagAdmitted) {
            // 未准入：快路径与交集路径均不执行，直接空桶（不发起无效的 intersect 与标签统计查询）
            tasks.put("dist-tag", () -> new TagDistributionRespVO(List.of()));
        } else if (tagFast) {
            tasks.put("dist-tag", () -> tagDistributionFast(request, clipIds));
        } else {
            tasks.put("dist-tag", () -> tagDistribution(request, clipIds));
        }
        if (direct) {
            tasks.put("dist-time", () -> timeDistributionDirect(request));
            tasks.put("dist-quality", () -> qualityDistributionDirect(request));
        } else {
            tasks.put("dist-time", () -> timeDistribution(request, clipIds));
            tasks.put("dist-quality", () -> qualityDistribution(request, clipIds));
        }

        // 2. 并行守卫执行：per-source 熔断 + 独立超时
        Map<String, GuardedResult<Object>> results = queryExecutor.executeGuardedParallel(tasks);

        // 收集结果：成功的填充响应，失败的记录错误明细
        TagDistributionRespVO tagResp = null;
        TimeDistributionRespVO timeResp = null;
        QualityDistributionRespVO qualityResp = null;
        List<AllDistributionRespVO.DistributionError> errors = new ArrayList<>();

        GuardedResult<Object> tagResult = results.get("dist-tag");
        if (tagResult != null && tagResult.success()) {
            tagResp = (TagDistributionRespVO) tagResult.value();
        } else if (tagResult != null) {
            errors.add(new AllDistributionRespVO.DistributionError(
                    "TAG", tagResult.kind().name(), tagResult.error()));
        }

        GuardedResult<Object> timeResult = results.get("dist-time");
        if (timeResult != null && timeResult.success()) {
            timeResp = (TimeDistributionRespVO) timeResult.value();
        } else if (timeResult != null) {
            errors.add(new AllDistributionRespVO.DistributionError(
                    "TIME", timeResult.kind().name(), timeResult.error()));
        }

        GuardedResult<Object> qualityResult = results.get("dist-quality");
        if (qualityResult != null && qualityResult.success()) {
            qualityResp = (QualityDistributionRespVO) qualityResult.value();
        } else if (qualityResult != null) {
            errors.add(new AllDistributionRespVO.DistributionError(
                    "QUALITY", qualityResult.kind().name(), qualityResult.error()));
        }

        // 4. 总条数：直查取 dist-time 各桶相加（桶间互斥，时间失败降级质量总数，二者皆失败为 0）；
        //    交集路径维持全量交集数 preFilterTotal
        long total;
        if (direct) {
            total = resolveFastTotal(timeResp, qualityResp);
        } else {
            total = preFilterTotal;
        }
        return new AllDistributionRespVO(total, tagResp, timeResp, qualityResp, errors);
    }

    // ==================== 直查快路径（固定场景优化） ====================

    /**
     * 直查护栏判定：tagFilter 与 resultSources 为空且 metadataFilter 仅含分布 SQL 可表达的字段时，
     * collectTime + metadata 条件可整体下推库表（selectTimeDistribution / selectQualityDistribution），
     * 跳过 intersectClipIds 预过滤直接统计；否则回退交集路径，口径不变。
     * <p>
     * 分布 SQL 可表达：collectTimeStart/End、vehicleIds、sourceTypes（pingcodes 由 buildConditions
     * 并入 sourceTypes/sourceRefIds）、qualityStatus、standardizationStatus、lifecycleStatus、
     * sourceRefIds、cutSourceType、cutSourceIds、clipNo（clip_no 等值/LIKE）、clipNos（批量精确 IN）、
     * labelingStatus/taskType/taskTypeList（label_status 存在性，与条件查询 SQL 同片段渲染）；
     * 仅 artifactTypes / datasetStatus 不可表达（清单见
     * QueryPlanBuilder#hasDistributionSqlUnexpressibleFilter）。
     * <p>
     * resultSources 是标签行属性（result_source 在标签表而非 clip 表），分布直查 SQL 无法表达，
     * 非空时一律回退交集路径（与 artifactTypes 同款"宁回退不冒进"）。
     */
    private boolean canDirectQuery(DistributionReqVO request) {
        if (request.getCollectTime() == null) {
            return false;
        }
        if (TagResultSourceCodes.hasAny(request.getResultSources())) {
            return false;
        }
        if (request.getTagFilter() != null && !request.getTagFilter().isEmpty()) {
            return false;
        }
        MetadataFilterReqVO filter = request.getMetadataFilter();
        if (filter == null) {
            return true;
        }
        // 分布 SQL 无法表达的字段任一设置即不可直查（漏条件的后果是结果集偏大，宁回退不冒进）
        if (queryPlanBuilder.hasDistributionSqlUnexpressibleFilter(filter)) {
            return false;
        }
        // 无时间约束直查会全表扫：相对时间（days）物化后 start/end 必须齐备
        TimeRangeReqVO fixed = dtRangeResolver.materialize(request.getCollectTime(), LocalDate.now());
        return fixed != null && StringUtils.isNotBlank(fixed.getStart()) && StringUtils.isNotBlank(fixed.getEnd());
    }

    /**
     * tag 统计准入：metadataFilter 为空，或 standardizationStatus 为空，或 standardizationStatus = STANDARDIZED。
     * 其余标准化状态（SEGMENTED / STANDARDIZING / FAILED）的 clip 尚未标准化、不会产生 tag，
     * 快路径与交集路径均不执行（allDistributions 与单分布端点均直接空桶，省去无效的
     * intersectClipIds 预过滤与标签统计查询）
     */
    private static boolean isTagStatAdmitted(MetadataFilterReqVO filter) {
        return filter == null
                || filter.getStandardizationStatus() == null
                || filter.getStandardizationStatus() == StandardizationStatusEnum.STANDARDIZED;
    }

    /**
     * dist-tag 快查门禁：数仓预清洗标签数据仅覆盖已标准化（STANDARDIZED）clip，满足以下四条件即走快路径：
     * <ol>
     *   <li>tagFilter 为空：数仓 clip×tag 长表无法表达跨标签 DNF 共现语义，tagFilter 参与统计时
     *       必须走交集路径（tagFilter 直接参与 clipIds 预解析下推）。</li>
     *   <li>准入：isTagStatAdmitted（metadataFilter 为空，或 standardizationStatus 为空或 = STANDARDIZED）；
     *       未准入时调用方已短路为空桶不统计，此处双保险拒绝快路径。</li>
     *   <li>metadataFilter 不含数仓表无法表达的字段（QueryPlanBuilder#hasWarehouseUnexpressibleFilter）：数仓仅支持
     *       clipNo / clipNos / vehicleIds / standardizationStatus 维度，其余字段任一非空即回退交集路径
     *       （漏条件的后果是结果集偏大，宁回退不冒进）。</li>
     *   <li>collectTime（必传）可派生 clip_start_date 日期闭区间：分区裁剪维度，派生失败回退交集路径。</li>
     * </ol>
     * <p>
     * clipNo / clipNos / vehicleIds 为可选下推过滤（有值则渲染、无则不过滤），不作为门槛；
     * resultSources 非空时拒绝快路径走交集（来源人群收窄以引擎 intersectClipIds 口径为准，
     * 数仓直查不下推来源）；collectTime 恒非空（DistributionReqVO @NotNull），
     * resolve 非 null 仅剩 start/end 齐备与格式可解析的防御。
     */
    private boolean canTagFastQuery(DistributionReqVO request) {
        // tagFilter 非空：数仓长表无法表达 DNF tag 共现语义 → 交集路径（tagFilter 直接参与 clipIds 预解析下推）
        if (request.getTagFilter() != null && !request.getTagFilter().isEmpty()) {
            return false;
        }
        // resultSources 非空：来源人群收窄以引擎交集口径为准 → 交集路径（数仓直查不下推来源）
        if (TagResultSourceCodes.hasAny(request.getResultSources())) {
            return false;
        }
        MetadataFilterReqVO filter = request.getMetadataFilter();
        // 准入：standardizationStatus 非空且非 STANDARDIZED 时 clip 未标准化、不产生 tag
        // （调用方已直接空桶不统计，此处双保险拒绝快路径）
        if (!isTagStatAdmitted(filter)) {
            return false;
        }
        // metadataFilter 含数仓表无法表达的字段 → 交集路径（宁回退不冒进）
        if (queryPlanBuilder.hasWarehouseUnexpressibleFilter(filter)) {
            return false;
        }
        // collectTime 派生 clip_start_date 日期闭区间即足以分区裁剪，派生失败回退交集路径
        return dtRangeResolver.resolve(request.getCollectTime()) != null;
    }

    /**
     * 构造直查下推条件：collectTime 先物化相对时间（days → 固定 start/end），再经
     * MetadataQueryBuilder 转条件 Map（DistributionReqVO 无 dataset 维度，传 null）。
     * 调用方由 canDirectQuery 保证时间约束齐备。
     */
    private Map<String, Object> buildDirectConditions(DistributionReqVO request) {
        TimeRangeReqVO collectTime = dtRangeResolver.materialize(request.getCollectTime(), LocalDate.now());
        return metadataQueryBuilder.buildConditions(request.getMetadataFilter(), collectTime, null);
    }

    /**
     * 时间分布直查：按 conditions（collectTime + metadata 可下推字段）单次查库表，
     * 跳过 intersectClipIds 预过滤与分批下推（无 clipIds 亦无 max-clip-ids 截断）。
     * 占比分母取各桶 count 相加：一个 clip 的 start_time 只落一个桶，桶间互斥，相加即去重总数。
     */
    private TimeDistributionRespVO timeDistributionDirect(DistributionReqVO request) {
        Map<String, Object> conditions = buildDirectConditions(request);
        String dateFormat = resolveDateFormat(request.getBucketSpec());

        // 空列表 clipIds → SQL 跳过 clip_no 过滤，仅按 conditions 统计；单条 SQL 已按 timeLabel 分组，
        // 仅聚合 start/end 极值（TreeMap 按 timeLabel 排序，等价原 SQL 的 ORDER BY timeLabel）
        Map<String, TimeAgg> aggs = new TreeMap<>();
        for (TimeBucketDO tb : clipRepository.selectTimeDistribution(conditions, dateFormat, List.of())) {
            TimeAgg agg = aggs.computeIfAbsent(tb.timeLabel(), k -> new TimeAgg());
            agg.count += tb.count();
            // start/end 为 PG 时间戳文本（定宽格式），字典序即时间序，仅作桶起止标注
            if (agg.start == null || tb.start().compareTo(agg.start) < 0) {
                agg.start = tb.start();
            }
            if (agg.end == null || tb.end().compareTo(agg.end) > 0) {
                agg.end = tb.end();
            }
        }

        long total = aggs.values().stream().mapToLong(a -> a.count).sum();

        List<TimeDistributionRespVO.TimeBucket> buckets = aggs.entrySet().stream()
                .map(e -> new TimeDistributionRespVO.TimeBucket(
                        e.getKey(), e.getValue().start, e.getValue().end, e.getValue().count,
                        formatPercentage(e.getValue().count, total)))
                .toList();

        return new TimeDistributionRespVO(buckets);
    }

    /**
     * 质量分布直查：按 conditions（collectTime + metadata 可下推字段）单次查库表，
     * 跳过 intersectClipIds 预过滤与分批下推；total 取各状态计数相加。
     */
    private QualityDistributionRespVO qualityDistributionDirect(DistributionReqVO request) {
        Map<String, Object> conditions = buildDirectConditions(request);

        Map<String, Long> statusCounts = new LinkedHashMap<>();
        for (QualityBucketDO qb : clipRepository.selectQualityDistribution(conditions, List.of())) {
            statusCounts.merge(qb.qualityStatus(), qb.count(), Long::sum);
        }

        return buildQualityResponse(statusCounts);
    }

    /**
     * 质量状态计数 → 响应组装：按枚举填充四档计数与占比，total 取四者相加；
     * clipIds 下推路径与直查路径共用
     */
    private static QualityDistributionRespVO buildQualityResponse(Map<String, Long> statusCounts) {
        long passCount = statusCounts.getOrDefault("PASS", 0L);
        long warningCount = statusCounts.getOrDefault("WARNING", 0L);
        long failCount = statusCounts.getOrDefault("FAIL", 0L);
        long unknownCount = statusCounts.getOrDefault("UNKNOWN", 0L);
        long total = passCount + warningCount + failCount + unknownCount;

        return new QualityDistributionRespVO(passCount, warningCount, failCount, unknownCount,
                total, formatPercentage(passCount, total), formatPercentage(warningCount, total),
                formatPercentage(failCount, total), formatPercentage(unknownCount, total));
    }

    /**
     * dist-tag 快路径入口：数仓直查预清洗标签统计数据（v_tag_code_stat_clip_di 单表，按
     * clip_start_date 日期区间 + vehicleIds/clipNo 条件过滤）。前置门禁 canTagFastQuery 已
     * 保证可直查；tagDistributionFromWarehouse 返回 null（防御性回退，正常链路不触发）时
     * 回退原 clipIds 交集逻辑，口径不变。
     * <p>
     * 数仓保留期长、任意时间区间均可查，故不再按固定窗口（30 天 / 3 个月 / 6 个月）做门禁。
     *
     * @param clipIds 调用方已解析的预过滤交集 clipIds；为 null（全快路径场景未预解析）时回退自行解析
     */
    private TagDistributionRespVO tagDistributionFast(DistributionReqVO request, List<String> clipIds) {
        TagDistributionRespVO warehouseResp = tagDistributionFromWarehouse(request);
        if (warehouseResp != null) {
            return warehouseResp;
        }
        return tagDistribution(request, clipIds != null ? clipIds : resolvePreFilterClipIds(request));
    }

    /**
     * dist-tag 数仓直查：按 clip_start_date（collectTime 派生的日期闭区间，yyyy-MM-dd）+
     * vehicleIds（entity_vin IN）+ clipNo（clip_id LIKE，长度=60 精确等值）+ clipNos（clip_id IN 批量精确）
     * 条件直查数仓预清洗标签统计表
     * v_tag_code_stat_clip_di（数仓已冗余 entity_vin / clip_start_date 维度列，单表无 join），
     * 跳过 intersectClipIds 预过滤与分批下推。数仓保留期长、任意时间区间均可查，无需窗口门禁。
     * <p>
     * 前置门禁由 {@link #canTagFastQuery} 集中判定（tagFilter 与 resultSources 为空 + tag 统计准入 +
     * metadataFilter 不含数仓不可表达字段 + collectTime 可派生日期闭区间）；本方法仅留守卫：collectTime 派生失败
     * 时返回 null 回退交集路径（防御性双保险，正常链路 canTagFastQuery 已拦截）。
     * <p>
     * 分组维度与回退路径（buildStatsQuery）同构：bucketSpec.tagCategory 非空 → tag_value 分组
     * （tagCategory 仅作 FRAME 判定，不渲染 WHERE）；否则 tag_code 全标签分组。
     * 占比分母取 clip 表按同条件 COUNT（metadata 匹配的全部 clip，含未打标），
     * 与回退路径 clipIds.size() 同口径；分子为已打标 clip 的标签桶，且 clip_start_date 为
     * 日期列（日粒度），起止边界日全天纳入，较 clip 表 start_time 时间戳粒度略宽。
     *
     * @return 数仓直查结果；collectTime 派生失败（防御）时返回 null，调用方回退原 clipIds 逻辑
     */
    private TagDistributionRespVO tagDistributionFromWarehouse(DistributionReqVO request) {
        // 守卫：collectTime → clip_start_date 日期闭区间，派生失败即回退（R1：无时间条件即数仓全表扫；
        // 正常链路 canTagFastQuery 已拦截，此处防御性双保险）
        DtRange dtRange = dtRangeResolver.resolve(request.getCollectTime());
        if (dtRange == null) {
            log.info("[tagDistributionFromWarehouse] collectTime start/end missing, fallback to clipIds path");
            return null;
        }

        // 分组维度：tagCategory 非空 → tag_value 分组；FRAME 范围类别在数仓表无数据 → 空桶（口径与回退路径一致）
        BucketSpecReqVO bucketSpec = request.getBucketSpec();
        String groupBy;
        if (bucketSpec != null && StringUtils.isNotBlank(bucketSpec.getTagCategory())) {
            if (taggingQueryBuilder.resolveStatsColumn(bucketSpec.getTagCategory()).isEmpty()) {
                log.info("[tagDistributionFromWarehouse] tag category '{}' is FRAME-scope, no data in warehouse table",
                        bucketSpec.getTagCategory());
                return new TagDistributionRespVO(List.of());
            }
            groupBy = "tag_value";
        } else {
            groupBy = "tag_code";
        }
        int limit = (bucketSpec != null && bucketSpec.getMaxBuckets() != null) ? bucketSpec.getMaxBuckets() : 50;

        MetadataFilterReqVO filter = request.getMetadataFilter();
        // clipNo 过滤：trim 后长度=60（完整 clip_id）→ 数仓精确等值下推，否则 LIKE '%…%'（对齐 tag 查询下推语义）
        String clipNoFilter = filter != null && StringUtils.isNotBlank(filter.getClipNo())
                ? filter.getClipNo().trim() : null;
        // clipNos 批量过滤：trim/去空/去重，空集视为未传
        List<String> clipNos = null;
        if (filter != null && filter.getClipNos() != null) {
            List<String> normalized = filter.getClipNos().stream()
                    .filter(Objects::nonNull)
                    .map(String::trim)
                    .filter(s -> !s.isEmpty())
                    .distinct()
                    .toList();
            clipNos = normalized.isEmpty() ? null : normalized;
        }
        TagStatWarehouseQuery query = new TagStatWarehouseQuery(
                toWarehouseDate(dtRange.dtStart()),
                toWarehouseDate(dtRange.dtEnd()),
                filter != null && filter.getVehicleIds() != null && !filter.getVehicleIds().isEmpty()
                        ? filter.getVehicleIds() : null,
                clipNoFilter,
                clipNoFilter != null && clipNoFilter.length() == CLIP_NO_EXACT_LENGTH,
                clipNos,
                groupBy,
                limit);

        // 单表直查 + SQL 端 top-N 截断（单次查询无分批，LIMIT 不失真全局 top-N）；
        // 排除目录下的标签必须在 SQL 内过滤，否则会占用 top-N 名额
        List<TagStatsRow> rows = tagStatRepository.tagSearchStatsWarehouse(
                query, tagStatCategoryTagRegistry.excludedTagCodes());

        // 占比分母：clip 表按同条件 COUNT（metadata 匹配的全部 clip，含未打标），与回退路径 clipIds.size() 同口径
        long total = clipRepository.selectCountByConditions(buildDirectConditions(request), List.of());

        List<TagDistributionRespVO.TagBucket> buckets = rows.stream()
                .map(row -> {
                    long count = row.clipCount() != null ? row.clipCount() : 0L;
                    return new TagDistributionRespVO.TagBucket(
                            null, row.tagCode(),
                            row.tagName() != null ? row.tagName() : row.tagCode(),
                            row.tagValue(), count, formatPercentage(count, total));
                })
                .toList();
        return new TagDistributionRespVO(buckets);
    }

    /** dt 分区值（yyyyMMdd）→ clip_start_date 绑定值（yyyy-MM-dd，数仓新增列格式） */
    private static String toWarehouseDate(String dt) {
        return dt.substring(0, 4) + "-" + dt.substring(4, 6) + "-" + dt.substring(6, 8);
    }

    /**
     * 直查场景总条数：取 dist-time 各桶 count 相加；dist-time 失败（null）时降级取
     * dist-quality 总数，二者皆失败返回 0（响应仍带 errors 明细）
     */
    private static long resolveFastTotal(TimeDistributionRespVO timeResp, QualityDistributionRespVO qualityResp) {
        if (timeResp != null && timeResp.getBuckets() != null) {
            return timeResp.getBuckets().stream()
                    .mapToLong(TimeDistributionRespVO.TimeBucket::getCount).sum();
        }
        if (qualityResp != null) {
            return qualityResp.getTotal();
        }
        return 0;
    }

    /**
     * 时间粒度 → PostgreSQL TO_CHAR 格式（直查与交集下推两路共用；未知值回退 DAY）
     */
    private static String resolveDateFormat(BucketSpecReqVO bucketSpec) {
        String interval = (bucketSpec != null && bucketSpec.getInterval() != null)
                ? bucketSpec.getInterval() : "DAY";
        return switch (interval) {
            case "HOUR" -> "YYYY-MM-DD HH24:00";
            case "DAY" -> "YYYY-MM-DD";
            case "WEEK" -> "IYYY-\"W\"IW";
            case "MONTH" -> "YYYY-MM";
            default -> "YYYY-MM-DD";
        };
    }


    /**
     * 解析预过滤 clipIds：经 QueryEngine.intersectClipIds 返回入参条件的交集 clipIds
     * （含 resultSources 收窄，为整体人群过滤口径；引擎内游标分页累积全部匹配，
     * 数据源熔断/超时/异常时直接抛错，不用部分交集做统计）；
     * metadata/tag 条件均为空时，collectTime 作为 Metadata 条件参与预过滤（与查询引擎路由一致）。
     * <p>
     * 四个统计（tag/time/quality）与 /all 的 total 共用该口径，调用方按需解析一次后复用。
     */
    private List<String> resolvePreFilterClipIds(DistributionReqVO request) {
        return queryEngine.intersectClipIds(request.getCollectTime(), request.getMetadataFilter(),
                request.getTagFilter(), request.getResultSources());
    }

    /**
     * 打标来源校验与归一化：非法 code fail-closed（30132），绝不静默返回空桶
     */
    private static void validateAndNormalizeResultSources(DistributionReqVO request) {
        String invalid = TagResultSourceCodes.firstInvalid(request.getResultSources());
        if (invalid != null) {
            log.warn("[validateAndNormalizeResultSources] invalid result source '{}'", invalid);
            throw exception(TAG_RESULT_SOURCE_INVALID);
        }
        request.setResultSources(TagResultSourceCodes.normalize(request.getResultSources()));
    }

    /**
     * 构造 stats 模式的 TagSearchQuery（v5 DWD，设计文档 4.7）
     * <p>
     * 形态判定：形态 A → 非 FRAME 分支直接下推；形态 B/C 的交集语义已由
     * resolvePreFilterClipIds（intersectClipIds）求出并随 clipIds 下推，FRAME 条件
     * 不再渲染到 clip 表 WHERE（正确性约束 2.3-1：渲染即恒空）。形态拒绝（20004/20005）
     * 与 dt 缺失（R1）→ 返回 null，调用方得到空桶，绝不执行全表扫。
     * <p>
     * 统计 SQL 基于 v_tag_code_stat_clip_di（与 selectTagsByClipNos 同表，无 dt 分区），
     * dt 范围仅作 R1 校验（collectTime 必传），不参与 SQL 谓词。
     * tag_value 分组直接 WHERE tag_code=? GROUP BY tag_value；
     * tag_code 分组（全标签统计）直接 GROUP BY tag_code。
     * FRAME 范围的分组键在 clip 表无数据 → 空桶。
     *
     * @return 统计查询；形态拒绝 / dt 缺失 / FRAME 分组键时为 null
     */
    private TagSearchQuery buildStatsQuery(
            DistributionReqVO request,
            BucketSpecReqVO bucketSpec,
            List<String> clipIds) {

        // v5 DWD：形态判定（回滚开关不影响 stats——DWD 扁平列，stats 无法回滚）
        TagQueryForm form = tagFormRouter.route(request.getTagFilter());
        if (form.rejectCode() != null) {
            log.warn("Distribution stats rejected by form router: {} {}", form.rejectCode(), form.rejectReason());
            return null;
        }

        // R1：dt 分区范围从 collectTime 派生，缺失即拒绝（v_tag_code_stat_clip_di 无 dt 分区，仅作校验）
        DtRange dtRange = dtRangeResolver.resolve(request.getCollectTime());
        if (dtRange == null) {
            log.warn("Distribution stats skipped: collectTime missing, cannot derive dt partition range (R1)");
            return null;
        }

        // 推断 groupBy / groupTags / groupColumns
        String groupBy;
        List<String> groupTags = null;
        List<String> groupColumns;
        if (bucketSpec != null && StringUtils.isNotBlank(bucketSpec.getTagCategory())) {
            groupBy = "tag_value";
            groupTags = List.of(bucketSpec.getTagCategory());
            String column = taggingQueryBuilder.resolveStatsColumn(bucketSpec.getTagCategory());
            if (column.isEmpty()) {
                // FRAME 范围：clip 表无该列，分组统计无意义 → 空桶（口径与列表检索一致）
                log.warn("Distribution stats skipped: tag category '{}' is FRAME-scope, no data in clip table",
                        bucketSpec.getTagCategory());
                return null;
            }
            groupColumns = List.of(column);
        } else {
            groupBy = "tag_code";
            // 全标签统计：DWD 扁平列直接 GROUP BY tag_code（不再 UNION ALL）
            groupColumns = List.of(TaggingQueryBuilder.DUAL_COLUMN_SEPARATOR);
        }

        // 最大桶数
        int limit = (bucketSpec != null && bucketSpec.getMaxBuckets() != null) ? bucketSpec.getMaxBuckets() : 50;

        return taggingQueryBuilder.convertForStats(
                form.nonFrameBranches(), groupBy, groupTags, groupColumns, clipIds, limit, dtRange,
                request.getResultSources());
    }

    /** 计算占比并格式化为百分比字符串，如 "25.50%"；total 为 0 时返回 "0.00%" */
    private static String formatPercentage(long count, long total) {
        return total > 0 ? String.format("%.2f%%", (double) count / total * 100) : "0.00%";
    }

    /**
     * clipIds 上限截断：超过 distribution.max-clip-ids 时仅保留前 N 条参与统计，其余丢弃，
     * 控制分批下推的总耗时（批次数 = 上限 / batch-size 封顶）
     * <p>
     * 注意：占比分母（clipIds.size()）取截断后样本，各桶占比之和为 100%；
     * AllDistributionRespVO.total 等符合条件的全量总数由调用方在截断前取用，不受影响。
     *
     * @param distName 分布名称，仅用于截断告警日志定位
     */
    private List<String> truncateToLimit(String distName, List<String> clipIds) {
        int max = distributionProperties.getMaxClipIds();
        if (clipIds.size() > max) {
            log.warn("[{}] intersectClipIds size {} exceeds max-clip-ids {}, statistics truncated to first {} clips",
                    distName, clipIds.size(), max, max);
            return clipIds.subList(0, max);
        }
        return clipIds;
    }

    /**
     * clipIds 分批：按 distribution.batch-size 顺序切分（两两不相交），
     * 避免单条 SQL 的 IN 子句参数量超出数据库长度/参数上限
     */
    private List<List<String>> partitionClipIds(List<String> clipIds) {
        int batchSize = distributionProperties.getBatchSize();
        List<List<String>> batches = new ArrayList<>((clipIds.size() + batchSize - 1) / batchSize);
        for (int i = 0; i < clipIds.size(); i += batchSize) {
            batches.add(clipIds.subList(i, Math.min(i + batchSize, clipIds.size())));
        }
        return batches;
    }

    /**
     * 分批下推用统计查询拷贝：clipIds 换为当前批，limit 置 null 关闭 SQL 端截断
     * （单批 LIMIT 会失真全局 top-N），截断由调用方在聚合后应用侧完成
     */
    private static TagSearchQuery withBatch(TagSearchQuery query, List<String> batch) {
        return new TagSearchQuery(
                query.searchScheme(), query.tagWhereClause(), query.tagValues(),
                query.cursor(), null, query.offset(), batch, query.groupBy(),
                query.groupTags(), query.groupColumns(),
                query.dtStart(), query.dtEnd(), query.direction(), query.cursorInclusive(),
                query.datasetId(), query.versionId(),
                query.clipPreheatStatusList(), query.gtPreheatStatusList(),
                query.onlyVersionIncrement(), query.versionReleaseTime(),
                query.clipNoFilter(), query.clipNoExact(), query.clipNos(), query.resultSources());
    }

    /** 标签分布应用侧聚合桶（跨批累加 clipCount） */
    private static final class TagAgg {
        final String tagCode;
        String tagName;
        final String tagValue;
        long count;

        TagAgg(String tagCode, String tagName, String tagValue) {
            this.tagCode = tagCode;
            this.tagName = tagName;
            this.tagValue = tagValue;
        }
    }

    /** 时间分布应用侧聚合桶（跨批累加 count，start/end 取跨批极值） */
    private static final class TimeAgg {
        String start;
        String end;
        long count;
    }
}