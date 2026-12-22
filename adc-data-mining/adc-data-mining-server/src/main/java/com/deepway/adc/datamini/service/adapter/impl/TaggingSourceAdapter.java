package com.deepway.adc.datamini.service.adapter.impl;

import com.deepway.adc.datamini.config.QueryEngineProperties;
import com.deepway.adc.datamini.controller.vo.clip.DatasetRefReqVO;
import com.deepway.adc.datamini.controller.vo.clip.MetadataFilterReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.enums.DirectionEnum;
import com.deepway.adc.datamini.enums.QueryEngineErrorCodeEnum;
import com.deepway.adc.datamini.dal.mapper.selectdb.dto.TagClipRow;
import com.deepway.adc.datamini.repository.query.tag.TagSearchQuery;
import com.deepway.adc.datamini.service.adapter.tagging.TagFormRouter;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver.DtRange;
import com.deepway.adc.datamini.service.adapter.tagging.TagFilterFolder;
import com.deepway.adc.datamini.service.adapter.tagging.TagTableQueryStrategy;
import com.deepway.adc.datamini.service.adapter.tagging.TagTableQueryStrategyResolver;
import com.deepway.adc.datamini.service.dto.query.AggregationSpec;
import com.deepway.adc.datamini.service.dto.query.QueryContext;
import com.deepway.adc.datamini.service.dto.query.SourceAggResult;
import com.deepway.adc.datamini.service.dto.query.SourceCountResult;
import com.deepway.adc.datamini.service.dto.query.SourceQueryResult;
import jakarta.annotation.Resource;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Tagging 数据源适配器 — 基于按 {@code target_id} 拆行（自车行 / 各参与者行）的标签宽表
 * <p>
 * 单次查询完成 EGO/TARGET/FRAME 三种范围求值：
 * <ul>
 *   <li>按 {@link TagFormRouter#splitByRowDomain(List)} 判定的行域分组组装一条 SQL，
 *       物理表与列渲染由 {@link TagTableQueryStrategy} 策略决定（dataclip.query.sources.tagging.table-mode）：
 *       COMBINE → v_tag_result_retrieval 单列 tags，collectTime 约束 clip_start_date；
 *       FRAME → v_tag_result_frame 三列 scene_tags / extra_tags / frame_tags</li>
 *   <li>时间范围（R1）：从 context.collectTime() 派生，缺失时拒绝查询，绝不全表扫</li>
 * </ul>
 */
@Component
@ConditionalOnProperty(prefix = "dataclip.query.sources.tagging", name = "enabled", havingValue = "true", matchIfMissing = true)
public class TaggingSourceAdapter extends AbstractDataSourceAdapter {

    /**
     * look-ahead 冗余条数（与引擎 QueryEngineImpl.LOOK_AHEAD_SIZE 对齐）：
     * LIMIT 放大后引擎侧以「返回条数 &gt; pageSize」判定 hasMore（游标语义），
     * 否则 pageNum 恒为 1 时 hasMore = pageNum &lt; totalPages 恒为 true（见 H1）。
     */
    private static final int LOOK_AHEAD_SIZE = 10;

    /** 完整 clip_id 长度：clipNo 长度=60 视为完整编号，按精确等值下推，否则 LIKE '%…%' */
    private static final int CLIP_NO_EXACT_LENGTH = 60;

    @Resource
    private TagTableQueryStrategyResolver tagTableQueryStrategyResolver;
    @Resource
    private TagFilterFolder tagFilterFolder;
    @Resource
    private TagFormRouter tagFormRouter;
    @Resource
    private DtRangeResolver dtRangeResolver;
    @Resource
    private QueryEngineProperties queryEngineProperties;

    @Override
    public String getSourceName() {
        return "tagging";
    }

    @Override
    public Set<String> getSupportedFields() {
        return Set.of(); // 动态扩展
    }

    @Override
    public boolean supports(ConditionGroupReqVO conditions) {
        return true;
    }

    @Override
    protected SourceQueryResult doQuery(QueryContext context) {
        return queryUnified(context);
    }

    /**
     * 统一宽表查询（单次查询满足三种范围）：宽表按 {@code target_id} 拆行——自车行与各参与者行，
     * 物理表与标签列由当前 {@link TagTableQueryStrategy} 决定。
     * 按 {@link TagFormRouter#splitByRowDomain(List)} 判定的行域分组组装一条 SQL，一次查库完成
     * EGO/TARGET/FRAME 全部范围求值，无需再按形态分开查询 frame 表。
     */
    public SourceQueryResult queryUnified(QueryContext context) {
        UnifiedQueryParts parts = resolveUnifiedParts(context);
        if (parts == null) {
            return SourceQueryResult.empty(0);
        }
        if (parts.rejectReason() != null) {
            // 双保险：joiner 协议 / 跨行域 OR 拒绝正常已被引擎 precheckTagQuery 拦截
            //（adapter 错误串会被 QueryExecutor 归一化为 source_unavailable，语义需经引擎预检通道下发）
            return SourceQueryResult.error(0, parts.rejectReason());
        }
        DtRange dtRange = parts.dtRange();
        if (dtRange == null) {
            return SourceQueryResult.error(0,
                    QueryEngineErrorCodeEnum.DT_MISSING.error("缺少采集时间范围（collectTime），无法派生 dt 分区，已拒绝查询（R1）"));
        }

        // 分页参数（LIMIT 放大 LOOK_AHEAD_SIZE 供引擎 look-ahead 探测 hasMore，响应前引擎截断到 pageSize）
        int pageNum = context.page() != null ? context.page().getPageNum() : 1;
        int pageSize = (context.page() != null ? context.page().getPageSize() : 20) + LOOK_AHEAD_SIZE;
        int offset = (pageNum - 1) * pageSize;

        // 游标双轨取值：内部循环游标优先（含等号推进，边界行由引擎去重），
        //    首批（loopCursor 为空）用外部翻页锚点（严格比较，避免锚点行重复）
        String cursor = context.loopCursor() != null ? context.loopCursor() : context.pageCursor();
        boolean cursorInclusive = context.loopCursor() != null;
        DirectionEnum direction = context.direction();

        // 统一宽表单次查询：身份锚模型（identity-tag-codes 清单）——单锚+跟随属性组行级 AND
        //    同行共现（XML DISTINCT 去重），多锚组按锚切簇（锚后属性叶子顺序跟随）、
        //    多行域组按 clip_id 跨行求交（行级 OR 预过滤 + HAVING 逐簇 SUM>0）；
        String clipNoFilter = resolveClipNoFilter(context);
        List<String> clipNos = resolveClipNos(context);
        TagSearchQuery query = buildUnifiedQuery(parts.foldedTagFilter(), parts.rowDomainGroups(), dtRange,
                cursor, direction, cursorInclusive, pageSize, offset, context.dataset(),
                clipNoFilter, clipNoExact(clipNoFilter), clipNos, context.resultSources());
        if (query == null) {
            // 条件全部不可渲染 → 同上，绝不下发无 tag 约束的查询
            return SourceQueryResult.empty(0);
        }
        traceFirstBatchSql(context, query);
        List<TagClipRow> rows = tagTableQueryStrategyResolver.current().query(query);
        long totalCount = doCount(context).count();
        return toResult(rows, direction, totalCount);
    }

    /**
     * 记录首批分页查询 SQL 供前端展示（配置 dataclip.query.engine.sql-trace-enabled 控制）
     * <p>
     * loopCursor 为空即首批：后续循环批次仅游标不同，不再渲染；在执行前写入，超时/异常时 SQL 仍可返回。
     * 渲染失败仅告警，绝不影响查询本身。
     */
    private void traceFirstBatchSql(QueryContext context, TagSearchQuery query) {
        if (!queryEngineProperties.isSqlTraceEnabled() || context.loopCursor() != null) {
            return;
        }
        try {
            context.updateTagQuerySql(tagTableQueryStrategyResolver.current().renderQuerySql(query));
        } catch (Exception e) {
            log.warn("[{}] render tag query sql failed", getSourceName(), e);
        }
    }

    /**
     * 统一宽表查询公共前置组装（queryUnified / doCount 复用）：
     * 原始协议校验 → 保序行域归一化 → 左结合折叠 → 跨行域 OR 校验 → 行域分组 → dt 分区解析
     * <p>
     * 返回 null 表示无任何标签侧约束（tagFilter 无有效叶子且 resultSources 为空），调用方
     * 不得下发查询（否则退化为分区全扫）；tagFilter 无有效叶子但 resultSources 非空时退化为
     * 仅按来源查询（result_source 是唯一约束）；dtRange 为 null 表示缺少 collectTime（R1），
     * 由调用方决定拒绝方式（queryUnified 报错 / doCount 返回 0）；
     * rejectReason 非空表示 20007 拒绝，不得继续查询；引擎负责显式拒绝，adapter 的 count 保留旧兜底值。
     */
    private UnifiedQueryParts resolveUnifiedParts(QueryContext context) {
        List<ConditionGroupReqVO> tagFilter = context.tagFilter();
        List<String> resultSources = context.resultSources();
        boolean hasResultSources = resultSources != null && !resultSources.isEmpty();
        // dt 分区范围（R1）：collectTime 缺失 → 拒绝，不允许无时间约束下发（全表扫事故）；
        // 宽表 dt 列就绪前下推 SQL 暂以 1==1 占位，但此处的时间约束校验不变
        DtRange dtRange = dtRangeResolver.resolve(context.collectTime());
        if (tagFilter == null || tagFilter.isEmpty()) {
            // 仅按打标来源查 Clip：result_source 是唯一标签侧约束，可安全下发
            return hasResultSources ? new UnifiedQueryParts(null, List.of(), dtRange, null) : null;
        }
        // joiner 协议校验（§4.2）：仅顶层组合法，嵌套子组出现即拒绝
        String protocolReject = tagFilterFolder.validateProtocol(tagFilter);
        if (protocolReject != null) {
            return new UnifiedQueryParts(null, null, null,
                    QueryEngineErrorCodeEnum.FORM_REJECTED_CROSS_DOMAIN_OR.error(protocolReject));
        }
        // 保序归一化后再左结合折叠（§4.2），保留身份与属性的相对顺序及组间括号。
        List<ConditionGroupReqVO> normalized = tagFormRouter.normalizeFrameGrouping(tagFilter);
        List<ConditionGroupReqVO> foldedTagFilter = tagFilterFolder.fold(normalized);
        // 跨行域 OR 校验（§4.3 / §5.7）：Phase 1 拒绝 20007；Phase 2 放开为 UNION 编译（含结构上限守卫）
        String crossDomainReject = tagFormRouter.validateCrossDomainOr(foldedTagFilter);
        if (crossDomainReject != null) {
            return new UnifiedQueryParts(null, null, null, crossDomainReject);
        }
        // 按行域分组：自车行域条件（纯 EGO + 自车 FRAME）拆出单独落自车行只求值一次，
        // 剩余条件按范围判定所属行（参与者行 / 不限行），组内结构原样保留
        List<TagFormRouter.RowDomainGroup> rowDomainGroups = tagFormRouter.splitByRowDomain(foldedTagFilter);
        if (rowDomainGroups.isEmpty()) {
            // 无有效 tag 叶子：有来源过滤时退化为仅按来源查；无来源过滤则不下发（防止分区全扫）。
            // 有叶子但不可渲染的组仍会进入下行渲染并产出空集，绝不回退为仅来源查询。
            return hasResultSources ? new UnifiedQueryParts(null, List.of(), dtRange, null) : null;
        }
        return new UnifiedQueryParts(foldedTagFilter, rowDomainGroups, dtRange, null);
    }

    /**
     * 统一宽表查询构建（queryUnified / doCount 复用）
     * <p>
     * 游标/分页仅分页查询需要，count 场景传占位值（null/null/false/0/0，SQL 不含
     * LIMIT/OFFSET）；多行域组下 tagWhereClause 子查询内会渲染游标条件，故 count
     * 必须用无游标的 query 重新构建，不能直接复用分页 query。
     * 返回 null 表示条件全部不可渲染（调用方不得下发无 tag 约束的查询）。
     */
    private TagSearchQuery buildUnifiedQuery(List<ConditionGroupReqVO> foldedTagFilter,
                                             List<TagFormRouter.RowDomainGroup> rowDomainGroups, DtRange dtRange,
                                             String cursor, DirectionEnum direction, boolean cursorInclusive,
                                             int pageSize, int offset,
                                             DatasetRefReqVO dataset, String clipNoFilter, Boolean clipNoExact,
                                             List<String> clipNos, List<String> resultSources) {
        // foldedTagFilter 透传折叠树：开关开启且含跨行域 OR 块时走块级布尔编译
        //（OR→UNION / AND→IN 交），否则复用单扫描路径，并保留身份簇与行域约束（dt 就绪前为 1==1 占位）
        TagSearchQuery query = tagTableQueryStrategyResolver.current().convertForUnified(
                foldedTagFilter, rowDomainGroups, cursor, direction, cursorInclusive, pageSize, offset, dtRange,
                dataset, clipNoFilter, clipNoExact, clipNos, resultSources);
        return query.tagWhereClause() == null ? null : query;
    }

    /**
     * metadataFilter.clipNo 下推提取：空白视为未传，返回 trim 后的编号（可为 null）。
     * 宽表 clip_id 与 metadata 源 clip_no 标识同源（策略D 以 tag 批次直接作为 clip_no IN 验证），
     * 故同一编号串可在两源一致过滤。
     */
    private String resolveClipNoFilter(QueryContext context) {
        MetadataFilterReqVO filter = context.metadataFilter();
        if (filter == null || filter.getClipNo() == null || filter.getClipNo().isBlank()) {
            return null;
        }
        return filter.getClipNo().trim();
    }

    /** clipNoFilter 长度=60（完整 clip_id）→ true 精确等值；null/其他长度 → LIKE '%…%' */
    private Boolean clipNoExact(String clipNoFilter) {
        return clipNoFilter != null && clipNoFilter.length() == CLIP_NO_EXACT_LENGTH;
    }

    /**
     * metadataFilter.clipNos 批量下推提取：trim/去空/去重（保序），空集视为未传返回 null。
     * 宽表 clip_id 与 metadata 源 clip_no 标识同源，同一批编号可在两源一致过滤。
     */
    private List<String> resolveClipNos(QueryContext context) {
        MetadataFilterReqVO filter = context.metadataFilter();
        if (filter == null || filter.getClipNos() == null || filter.getClipNos().isEmpty()) {
            return null;
        }
        List<String> clipNos = new ArrayList<>();
        for (String raw : filter.getClipNos()) {
            String trimmed = raw == null ? null : raw.trim();
            if (trimmed == null || trimmed.isEmpty() || clipNos.contains(trimmed)) {
                continue;
            }
            clipNos.add(trimmed);
        }
        return clipNos.isEmpty() ? null : clipNos;
    }

    /**
     * 统一宽表查询公共组装结果：折叠树 + 行域分组 + dt 分区范围 + 拒绝文案
     * <p>
     * {@code rejectReason} 非空表示 joiner 协议 / 跨行域 OR 校验拒绝（20007），
     * 调用方必须下发错误且不得继续查询；正常路径恒为 null。
     */
    private record UnifiedQueryParts(List<ConditionGroupReqVO> foldedTagFilter,
                                     List<TagFormRouter.RowDomainGroup> rowDomainGroups,
                                     DtRange dtRange,
                                     String rejectReason) {
    }

    /**
     * 提取 clipIds 并组装单源结果（totalCount 由调用方显式传入）
     * <p>
     * PREV 批次为 DESC，此处反转为 ASC 统一批次顺序——引擎侧收窄/累积/游标推进逻辑不做方向感知。
     */
    private SourceQueryResult toResult(List<TagClipRow> rows, DirectionEnum direction, long totalCount) {
        if (direction == DirectionEnum.PREV && rows.size() > 1) {
            List<TagClipRow> reversed = new ArrayList<>(rows);
            Collections.reverse(reversed);
            rows = reversed;
        }
        List<String> clipIds = rows.stream().map(TagClipRow::getClipId).toList();
        return new SourceQueryResult(clipIds, clipIds.size(), totalCount, 0, false, null);
    }

    @Override
    protected SourceAggResult doAggregate(QueryContext context, AggregationSpec spec) {
        // 分布统计已迁移到 DistributionServiceImpl，此处返回空
        return new SourceAggResult(Map.of(), 0);
    }

    @Override
    protected SourceCountResult doCount(QueryContext context) {
        UnifiedQueryParts parts = resolveUnifiedParts(context);
        if (parts == null || parts.rejectReason() != null || parts.dtRange() == null) {
            return new SourceCountResult(0, 0);
        }
        // 构建查询（count 场景无需游标/分页，传占位值即可，SQL 不含 LIMIT/OFFSET；
        // §5.6 count 与分页输出同一 SetExpr——游标本就不进块级子查询，由 XML 外层承担）
        String clipNoFilter = resolveClipNoFilter(context);
        TagSearchQuery query = buildUnifiedQuery(parts.foldedTagFilter(), parts.rowDomainGroups(), parts.dtRange(),
                null, null, false, 0, 0, context.dataset(), clipNoFilter, clipNoExact(clipNoFilter),
                resolveClipNos(context), context.resultSources());
        if (query == null) {
            return new SourceCountResult(0, 0);
        }

        long totalCount = tagTableQueryStrategyResolver.current().count(query);
        return new SourceCountResult(totalCount, 0);
    }
}
