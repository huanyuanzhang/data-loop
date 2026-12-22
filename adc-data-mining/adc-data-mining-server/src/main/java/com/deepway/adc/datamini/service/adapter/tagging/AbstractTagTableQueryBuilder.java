package com.deepway.adc.datamini.service.adapter.tagging;

import com.deepway.adc.datamini.config.SelectDbSchemaProperties;
import com.deepway.adc.datamini.config.TagScopeProperties;
import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionReqVO;
import com.deepway.adc.datamini.controller.vo.clip.DatasetRefReqVO;
import com.deepway.adc.datamini.controller.vo.clip.GtPreheatStatusConditionReqVO;
import com.deepway.adc.datamini.enums.ConditionLogicEnum;
import com.deepway.adc.datamini.enums.ConditionOperatorEnum;
import com.deepway.adc.datamini.enums.DirectionEnum;
import com.deepway.adc.datamini.framework.exception.ConditionValueInvalidException;
import com.deepway.adc.datamini.repository.query.tag.TagFrameRangeQuery;
import com.deepway.adc.datamini.repository.query.tag.TagSearchQuery;
import com.deepway.adc.datamini.repository.selectdb.TagSearchRepository;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver.DtRange;
import com.deepway.adc.datamini.service.adapter.tagging.TagFormRouter.RowDomainGroup;
import com.deepway.adc.datamini.service.adapter.tagging.TagFormRouter.TargetIdPredicate;
import com.deepway.adc.datamini.service.dto.query.TagScope;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.Resource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * 标签检索 SQL 渲染模板（模板方法）：与物理表无关的结构性渲染集中于此——
 * 行域分组、身份锚切簇、clip 级跨行求交（GROUP BY + HAVING）、跨行域 OR 块级布尔编译、
 * dataset / Clip 编号过滤与双向游标；物理表相关部分由子类实现：
 * <ul>
 *   <li>{@link #viewName()}：视图名（库名统一取 spring.selectdb.schemas.dws）</li>
 *   <li>{@link #partitionCondition()}：时间范围条件（由 collectTime 派生）</li>
 *   <li>{@link #buildLeafExpr}：单个叶子条件 → 列访问与取值比较表达式</li>
 *   <li>{@link #isSceneTagsOnly}：EGO 行域中可外提到外层 WHERE 的 clip 级冗余标签</li>
 *   <li>{@link #finalizeBlockClause}：块级布尔编译片段的外层承载方式</li>
 *   <li>{@link #toQueryDtRange}：时间范围绑定值格式</li>
 * </ul>
 * 宽表默认按 target_id 拆行（自车行 IS NULL / 参与者行 IS NOT NULL），
 * 子类可覆盖 {@link #usesTargetIdPredicate()} 关闭（帧级合并视图无行域区分时）。
 */
public abstract class AbstractTagTableQueryBuilder implements TagTableQueryStrategy {

    /**
     * field 白名单正则：只允许字母、数字、点、下划线
     */
    private static final Pattern FIELD_WHITELIST = Pattern.compile("^[a-zA-Z0-9_.]+$");

    /** 按运行时子类命名，日志归属具体策略类 */
    private final Logger logger = LoggerFactory.getLogger(getClass());

    @Resource
    protected SelectDbSchemaProperties selectDbSchemaProperties;
    @Resource
    protected TagFormRouter tagFormRouter;
    @Resource
    protected TagScopeProperties tagScopeProperties;
    @Resource
    protected TagSearchRepository tagSearchRepository;

    /**
     * 库名取自 spring.selectdb.schemas.dws（生产按 dws/ads 分库，其余环境单库），
     * 与 mapper XML 中 {@code ${dbs.dws}} 占位符同源，保证 Java 拼接 SQL 与 XML 的 FROM 一致
     */
    protected String unifiedTable;
    protected String datasetItemTable;

    @PostConstruct
    public void initTableNames() {
        this.unifiedTable = selectDbSchemaProperties.getDws() + "." + viewName();
        this.datasetItemTable = selectDbSchemaProperties.getDws() + ".`ads_dm_dataset_item`";
    }

    // ==================== 子类钩子 ====================

    /** 视图名（不含库名） */
    protected abstract String viewName();

    /** 每个扫描分支 WHERE 的首个条件（时间范围），可引用 #{query.dtStart} / #{query.dtEnd} */
    protected abstract String partitionCondition();

    /**
     * 单条叶子条件 → 行级谓词表达式（field 已通过白名单校验），值经 #{query.tagValues[i]} 绑定，
     * 下标从 tagValues 当前尾部起算；不可渲染时返回 null
     */
    protected abstract String buildLeafExpr(ConditionReqVO cond, List<Object> tagValues);

    /**
     * 单条叶子条件 → 行级断言表达式列表（clip 级 HAVING 逐单元断言的最小粒度）：
     * 默认单元素（与 {@link #buildLeafExpr} 一致的现有叶子行为）；IN_ALL 值间 AND 叶子展开为
     * n 个单值断言表达式——占位符下标从 tagValues 当前尾部起算、每个值只绑定一次，
     * 断言与 WHERE 预过滤（rowExprs）复用同一表达式串与占位符索引。不可渲染时返回空列表
     */
    protected List<String> buildLeafAssertionExprs(ConditionReqVO cond, List<Object> tagValues) {
        String expr = buildLeafExpr(cond, tagValues);
        return expr == null ? List.of() : List.of(expr);
    }

    /**
     * NOT_IN_ALL 叶子的「标签存在」行级表达式（不绑定值）：用于 clip 级存在性断言
     * （必须有该标签）与 WHERE 预过滤（标签缺失的行不可能是违规行，可直接剪枝）。
     * 默认返回 null（不产出存在性断言，预过滤退化为全量行，语义退化为空真通过）
     */
    protected String buildLeafPresentExpr(ConditionReqVO cond) {
        return null;
    }

    /** EGO 行域条件是否 clip 内全部行冗余一致，可外提到外层 WHERE 预过滤（默认不外提） */
    protected boolean isSceneTagsOnly(ConditionReqVO cond) {
        return false;
    }

    /** EGO AND 平组是否按 clip 级求交渲染（默认沿用行级 AND） */
    protected boolean requiresClipLevelEgoIntersection(ConditionGroupReqVO group) {
        return false;
    }

    /** 行域组 target_id 谓词是否参与 SQL 渲染（默认参与；帧级合并视图无行域区分时子类可覆盖为 false） */
    protected boolean usesTargetIdPredicate() {
        return true;
    }

    /**
     * 块级布尔编译产出的 {@code clip_id IN (…) AND …} 谓词片段的承载方式：
     * 默认原样返回，由 mapper XML 外套骨架（含 dataset / clipNo 过滤）；不依赖 XML 骨架的实现可包装为完整 SELECT。
     * tagValues 为编译块级因子时已填充的绑定值列表，dataset 预热状态过滤的绑定值追加至其尾部
     */
    protected String finalizeBlockClause(String blockClause, DatasetRefReqVO dataset, String clipNoFilter,
                                         Boolean clipNoExact, List<String> clipNos, String cursor,
                                         DirectionEnum direction, boolean cursorInclusive,
                                         List<String> resultSources, List<Object> tagValues) {
        return blockClause;
    }

    /** dtRange 写入 TagSearchQuery 的绑定值格式（默认 DtRangeResolver 的 yyyyMMdd） */
    protected DtRange toQueryDtRange(DtRange dtRange) {
        return dtRange;
    }

    // ==================== 模板入口 ====================

    /**
     * 行域分组入参重载（折叠树未传递，始终走现状行域渲染路径）
     */
    public TagSearchQuery convertForUnified(List<RowDomainGroup> rowDomainGroups,
                                            String cursor, DirectionEnum direction, boolean cursorInclusive,
                                            int limit, int offset, DtRange dtRange, DatasetRefReqVO dataset) {
        return convertForUnified(null, rowDomainGroups, cursor, direction, cursorInclusive,
                limit, offset, dtRange, dataset);
    }

    /**
     * 依据 {@link TagFormRouter#splitByRowDomain(List)} 产出的行域分组渲染：同一行域组内条件行级 AND
     * （同行共现：同帧、参与者组还限同一 target_id），并带上本组的 target_id 谓词：
     * <ul>
     *   <li>行域组为空但 resultSources 非空 → 仅按来源查 Clip（{@code SELECT DISTINCT clip_id … AND result_source IN …}）</li>
     *   <li>单行域组 → 行级谓词，{@code SELECT DISTINCT clip_id} 去重</li>
     *   <li>多行域组 / 组内多身份簇 → {@code WHERE 组间 OR 预过滤 GROUP BY clip_id HAVING 每组 SUM(…) > 0}</li>
     *   <li>cross-domain-or-enabled 开启且折叠树含跨行域 OR 块 → 块级布尔编译（OR→UNION / AND→IN 交）</li>
     * </ul>
     * 行域组与 resultSources 均为空时 tagWhereClause 为 null（调用方不得下发）。
     */
    @Override
    public TagSearchQuery convertForUnified(List<ConditionGroupReqVO> foldedTagFilter,
                                            List<RowDomainGroup> rowDomainGroups,
                                            String cursor, DirectionEnum direction, boolean cursorInclusive,
                                            int limit, int offset, DtRange dtRange, DatasetRefReqVO dataset,
                                            String clipNoFilter, Boolean clipNoExact,
                                            List<String> clipNos, List<String> resultSources) {
        requireDt(dtRange);
        List<Object> tagValues = new ArrayList<>();
        boolean hasResultSources = resultSources != null && !resultSources.isEmpty();
        boolean hasRowDomainGroups = rowDomainGroups != null && !rowDomainGroups.isEmpty();
        String tagWhereClause;
        if (!hasRowDomainGroups && !hasResultSources) {
            // 无任何 tag 约束（既无行域组也无来源过滤）→ 不下发查询
            tagWhereClause = null;
        } else if (!hasRowDomainGroups) {
            // 仅按打标来源查 Clip：result_source 是唯一标签侧约束
            tagWhereClause = unifiedQueryHead(true, dataset, clipNoFilter, clipNoExact, clipNos, cursor, direction,
                    cursorInclusive, tagValues, resultSources);
        } else {
            tagWhereClause = buildUnifiedWhereClause(foldedTagFilter, rowDomainGroups, cursor, direction,
                    cursorInclusive, dataset, clipNoFilter, clipNoExact, clipNos, tagValues, resultSources);
        }
        DtRange queryRange = toQueryDtRange(dtRange);

        return new TagSearchQuery(
                "tag_only",
                tagWhereClause,
                tagValues.isEmpty() ? null : tagValues,
                cursor,
                limit,
                offset,
                null,       // clipIds
                null,       // groupBy
                null,       // groupTags
                null,       // groupColumns
                queryRange.dtStart(),
                queryRange.dtEnd(),
                direction,
                cursorInclusive,
                dataset != null ? dataset.getDatasetId() : null,
                dataset != null ? dataset.getVersionId() : null,
                dataset != null ? dataset.getClipPreheatStatusList() : null,
                dataset != null ? dataset.getGtPreheatStatusList() : null,
                dataset != null ? dataset.getOnlyVersionIncrement() : null,
                dataset != null && dataset.getVersionReleaseTime() != null
                        ? dataset.getVersionReleaseTime().trim() : null,
                clipNoFilter,
                clipNoExact,
                clipNos,
                resultSources
        );
    }

    /**
     * R1 硬保护：缺 dt 范围严禁下发（无时间条件即全表扫）
     */
    protected void requireDt(DtRange dtRange) {
        if (dtRange == null || dtRange.dtStart() == null || dtRange.dtEnd() == null) {
            throw new IllegalStateException(
                    "dt partition range is required for tag queries, collectTime missing (R1)");
        }
    }

    // ==================== WHERE 构建 ====================

    /**
     * tag 条件 — 折叠树感知调度器：折叠树非空且开关开启且含块级独立因子（必含跨行域 OR 块）时
     * 走块级布尔编译，否则走行域渲染路径（返回完整单扫描 SELECT）。
     */
    private String buildUnifiedWhereClause(List<ConditionGroupReqVO> foldedTagFilter,
                                           List<RowDomainGroup> rowDomainGroups, String cursor,
                                           DirectionEnum direction, boolean cursorInclusive,
                                           DatasetRefReqVO dataset, String clipNoFilter, Boolean clipNoExact,
                                           List<String> clipNos, List<Object> tagValues, List<String> resultSources) {
        if (foldedTagFilter != null && tagScopeProperties.isCrossDomainOrEnabled()
                && hasBlockLevelFactor(foldedTagFilter)) {
            String blockClause = compileBlockBooleanExpr(foldedTagFilter, tagValues, resultSources);
            return blockClause == null ? null
                    : finalizeBlockClause(blockClause, dataset, clipNoFilter, clipNoExact, clipNos, cursor, direction,
                    cursorInclusive, resultSources, tagValues);
        }
        return buildUnifiedWhereClause(rowDomainGroups, cursor, direction, cursorInclusive, dataset,
                clipNoFilter, clipNoExact, clipNos, tagValues, resultSources);
    }

    /**
     * 折叠树是否含块级独立因子：任一顶层成员不可行内渲染（必含跨行域 OR 块）
     */
    private boolean hasBlockLevelFactor(List<ConditionGroupReqVO> foldedTagFilter) {
        for (ConditionGroupReqVO member : foldedTagFilter) {
            if (!tagFormRouter.isRowLevelRenderable(member)) {
                return true;
            }
        }
        return false;
    }

    /**
     * 行级谓词组直接下发、需跨行求交的组按 clip_id 跨行求交，产出完整单扫描 SELECT：
     * <ul>
     *   <li>行级形态 → {@code SELECT DISTINCT clip_id FROM 表 WHERE 时间 [dataset] [clipNo] [cursor] AND (…)}</li>
     *   <li>组内跨行求交或多行域组 → {@code SELECT clip_id FROM 表 WHERE 时间 [dataset] [clipNo] [cursor] [AND scene]
     *       AND (组间 OR 预过滤) GROUP BY clip_id HAVING (组间 AND 断言)}</li>
     * </ul>
     * 无可渲染组时返回 null（走 mapper 安全空集）。
     */
    private String buildUnifiedWhereClause(List<RowDomainGroup> rowDomainGroups, String cursor,
                                           DirectionEnum direction, boolean cursorInclusive,
                                           DatasetRefReqVO dataset, String clipNoFilter, Boolean clipNoExact,
                                           List<String> clipNos, List<Object> tagValues, List<String> resultSources) {
        if (rowDomainGroups == null || rowDomainGroups.isEmpty()) {
            return null;
        }
        List<UnifiedGroupExpr> groupExprs = new ArrayList<>();
        List<String> sceneWhereParts = new ArrayList<>();
        collectUnifiedGroupExprs(rowDomainGroups, tagValues, groupExprs, sceneWhereParts);
        if (groupExprs.isEmpty() && sceneWhereParts.isEmpty()) {
            return null;
        }
        boolean anyClipLevel = false;
        for (UnifiedGroupExpr expr : groupExprs) {
            if (expr.clipLevel()) {
                anyClipLevel = true;
                break;
            }
        }
        if (!anyClipLevel && groupExprs.size() <= 1) {
            List<String> whereParts = new ArrayList<>(sceneWhereParts);
            if (!groupExprs.isEmpty()) {
                whereParts.add(groupExprs.get(0).whereExpr());
            }
            return unifiedQueryHead(true, dataset, clipNoFilter, clipNoExact, clipNos, cursor, direction, cursorInclusive,
                    tagValues, resultSources)
                    + " AND (" + String.join(" AND ", whereParts) + ")";
        }
        StringBuilder sb = new StringBuilder(unifiedQueryHead(false, dataset, clipNoFilter, clipNoExact, clipNos, cursor,
                direction, cursorInclusive, tagValues, resultSources));
        if (!sceneWhereParts.isEmpty()) {
            sb.append(" AND ").append(String.join(" AND ", sceneWhereParts));
        }
        sb.append(" AND (").append(joinWhereExprs(groupExprs)).append(")");
        sb.append(" GROUP BY clip_id HAVING ").append(joinHavingExprs(groupExprs));
        return sb.toString();
    }

    /**
     * 完整扫描 SELECT 头：{@code SELECT [DISTINCT] clip_id FROM 表 WHERE 时间条件 [dataset] [clipNo] [result_source] [cursor]}
     */
    protected String unifiedQueryHead(boolean distinct, DatasetRefReqVO dataset, String clipNoFilter,
                                      Boolean clipNoExact, List<String> clipNos, String cursor,
                                      DirectionEnum direction, boolean cursorInclusive,
                                      List<Object> tagValues, List<String> resultSources) {
        StringBuilder sb = new StringBuilder("SELECT ");
        if (distinct) {
            sb.append("DISTINCT ");
        }
        sb.append("clip_id FROM ").append(unifiedTable);
        sb.append(" WHERE ").append(partitionCondition());
        sb.append(renderDatasetFilter(dataset, tagValues));
        sb.append(renderClipNoFilter(clipNoFilter, clipNoExact));
        sb.append(renderClipNos(clipNos));
        sb.append(renderResultSourceFilter(resultSources));
        sb.append(renderCursorCondition(cursor, direction, cursorInclusive));
        return sb.toString();
    }

    /**
     * 打标来源过滤片段：{@code AND result_source IN (#{query.resultSources[0]}, …)}；空列表返回空串。
     * 值经 #{…} 绑定，不占用 tagValues 下标。
     */
    protected String renderResultSourceFilter(List<String> resultSources) {
        if (resultSources == null || resultSources.isEmpty()) {
            return "";
        }
        StringBuilder sb = new StringBuilder(" AND result_source IN (");
        for (int i = 0; i < resultSources.size(); i++) {
            if (i > 0) {
                sb.append(", ");
            }
            sb.append("#{query.resultSources[").append(i).append("]}");
        }
        return sb.append(")").toString();
    }

    /**
     * dataset 过滤片段：{@code AND clip_id IN (SELECT item_no FROM ads_dm_dataset_item
     * WHERE dataset_id = #{query.datasetId} [AND version_id = #{query.versionId}]
     * AND item_type = 'CLIP' [AND create_time &gt; #{query.versionReleaseTime}] [预热状态过滤])}；
     * datasetId 为空时返回空串。仅版本增量（onlyVersionIncrement=true）时追加 create_time 下界。
     * 预热状态绑定值追加至 tagValues 尾部（渲染顺序与追加顺序一致）。
     */
    private String renderDatasetFilter(DatasetRefReqVO dataset, List<Object> tagValues) {
        if (dataset == null || dataset.getDatasetId() == null) {
            return "";
        }
        StringBuilder sb = new StringBuilder(" AND clip_id IN (SELECT item_no FROM ")
                .append(datasetItemTable)
                .append(" WHERE dataset_id = #{query.datasetId}");
        if (dataset.getVersionId() != null) {
            sb.append(" AND version_id = #{query.versionId}");
        }
        // SLICE 不参与标签分布链路取数，恒按 CLIP 过滤
        sb.append(" AND item_type = 'CLIP'");
        if (Boolean.TRUE.equals(dataset.getOnlyVersionIncrement())
                && dataset.getVersionReleaseTime() != null && !dataset.getVersionReleaseTime().isBlank()) {
            sb.append(" AND create_time > CAST(#{query.versionReleaseTime} AS DATETIME)");
        }
        List<String> clipPreheatStatusList = dataset.getClipPreheatStatusList();
        if (clipPreheatStatusList != null && !clipPreheatStatusList.isEmpty()) {
            sb.append(" AND preheat_status IN (");
            for (int i = 0; i < clipPreheatStatusList.size(); i++) {
                if (i > 0) {
                    sb.append(", ");
                }
                sb.append(tagValuePlaceholder(tagValues.size()));
                tagValues.add(clipPreheatStatusList.get(i));
            }
            sb.append(")");
        }
        List<GtPreheatStatusConditionReqVO> gtPreheatStatusList = dataset.getGtPreheatStatusList();
        if (gtPreheatStatusList != null && !gtPreheatStatusList.isEmpty()) {
            sb.append(" AND (");
            for (int i = 0; i < gtPreheatStatusList.size(); i++) {
                if (i > 0) {
                    sb.append(" OR ");
                }
                GtPreheatStatusConditionReqVO gt = gtPreheatStatusList.get(i);
                sb.append("get_json_string(gt_preheat_status, CONCAT('$.', ")
                        .append(tagValuePlaceholder(tagValues.size()))
                        .append(", '.status')) IN (");
                tagValues.add(gt.getLabelType());
                List<String> statuses = gt.getStatuses();
                if (statuses != null) {
                    for (int j = 0; j < statuses.size(); j++) {
                        if (j > 0) {
                            sb.append(", ");
                        }
                        sb.append(tagValuePlaceholder(tagValues.size()));
                        tagValues.add(statuses.get(j));
                    }
                }
                sb.append(")");
            }
            sb.append(")");
        }
        sb.append(")");
        return sb.toString();
    }

    /** tagValues 绑定占位符：{@code #{query.tagValues[i]}}（dataset 预热状态过滤绑定用） */
    private String tagValuePlaceholder(int index) {
        return "#{query.tagValues[" + index + "]}";
    }

    /**
     * Clip 编号过滤片段：长度=60（完整 clip_id）→ 精确等值，否则 LIKE '%…%'（与 metadata 源
     * clip_no LIKE 语义一致，两表标识同源）；clipNoFilter 为空返回空串。
     * 完整 SELECT 路径由此渲染，块级片段路径由 mapper XML unifiedFilter 承载。
     */
    private String renderClipNoFilter(String clipNoFilter, Boolean clipNoExact) {
        if (clipNoFilter == null || clipNoFilter.isBlank()) {
            return "";
        }
        if (Boolean.TRUE.equals(clipNoExact)) {
            return " AND clip_id = #{query.clipNoFilter}";
        }
        return " AND clip_id LIKE CONCAT('%', #{query.clipNoFilter}, '%')";
    }

    /**
     * clipNos 批量过滤片段（metadataFilter.clipNos 下推，精确 IN）：与 resultSources 同款索引绑定
     * （值经 #{…} 绑定，不占用 tagValues 下标）；空列表返回空串。
     */
    private String renderClipNos(List<String> clipNos) {
        if (clipNos == null || clipNos.isEmpty()) {
            return "";
        }
        StringBuilder sb = new StringBuilder(" AND clip_id IN (");
        for (int i = 0; i < clipNos.size(); i++) {
            if (i > 0) {
                sb.append(", ");
            }
            sb.append("#{query.clipNos[").append(i).append("]}");
        }
        return sb.append(")").toString();
    }

    /** WHERE 预过滤成员（行级 OR 只剪枝，不定语义） */
    private String joinWhereExprs(List<UnifiedGroupExpr> groupExprs) {
        List<String> parts = new ArrayList<>(groupExprs.size());
        for (UnifiedGroupExpr expr : groupExprs) {
            parts.add(expr.whereExpr());
        }
        return String.join(" OR ", parts);
    }

    /** HAVING 断言成员（组间 AND；组内跨行块自带括号，连接安全） */
    private String joinHavingExprs(List<UnifiedGroupExpr> groupExprs) {
        List<String> parts = new ArrayList<>(groupExprs.size());
        for (UnifiedGroupExpr expr : groupExprs) {
            parts.add(expr.havingExpr());
        }
        return String.join(" AND ", parts);
    }

    /**
     * 行域组循环提取，产出「WHERE 预过滤 + HAVING 断言」对：
     * EGO 行域 AND 平组 → scene 外提；组内需跨行求交 → 锚切簇跨行渲染；其余 → 行级谓词渲染
     */
    private void collectUnifiedGroupExprs(List<RowDomainGroup> rowDomainGroups, List<Object> tagValues,
                                          List<UnifiedGroupExpr> groupExprs, List<String> sceneWhereParts) {
        for (RowDomainGroup rdg : rowDomainGroups) {
            if (rdg.targetIdPredicate() == TargetIdPredicate.IS_NULL
                    && rdg.group().getLogic() == ConditionLogicEnum.AND
                    && (rdg.group().getChildren() == null || rdg.group().getChildren().isEmpty())
                    && !requiresClipLevelEgoIntersection(rdg.group())
                    && !containsMultiValueInAll(rdg.group())
                    && !containsNotInAll(rdg.group())) {
                String innerExpr = buildEgoRowDomainExpr(rdg, tagValues, sceneWhereParts);
                if (innerExpr != null) {
                    groupExprs.add(UnifiedGroupExpr.rowPredicate(innerExpr));
                }
            } else if (requiresClipLevelEgoIntersection(rdg.group()) || needsClipLevelIntersection(rdg.group())) {
                UnifiedGroupExpr expr = buildClipLevelExpr(rdg, tagValues);
                if (expr != null) {
                    groupExprs.add(expr);
                }
            } else {
                String expr = buildRowDomainExpr(rdg, tagValues);
                if (expr != null) {
                    groupExprs.add(UnifiedGroupExpr.rowPredicate(expr));
                }
            }
        }
    }

    /**
     * 行域组内条件树是否需要 clip 级跨行求交渲染（身份锚模型）：
     * <ul>
     *   <li>AND 平组单身份簇（首条件为锚、无 children）→ 行级；≥2 身份簇 / 锚前有无主条件 / 含 children → 跨行</li>
     *   <li>无锚组：异 field 多叶子 / 叶子与子树混排 / ≥2 子树 → 跨行；同 field AND 链、纯 OR 树、单叶子 → 行级</li>
     *   <li>identity-tag-codes 为空清单时锚判定不生效</li>
     * </ul>
     */
    private boolean needsClipLevelIntersection(ConditionGroupReqVO group) {
        if (group == null) {
            return false;
        }
        // 多值 IN_ALL（值间 AND）是 clip 级跨行存在性语义，NOT_IN_ALL（全称否定）要求对 clip 内
        // 全部行求值——两者在任何组逻辑下都不可行内渲染
        if (containsMultiValueInAll(group) || containsNotInAll(group)) {
            return true;
        }
        ConditionLogicEnum logic = group.getLogic() != null ? group.getLogic() : ConditionLogicEnum.AND;
        List<ConditionReqVO> conditions = group.getConditions() != null ? group.getConditions() : List.of();
        List<ConditionGroupReqVO> children = group.getChildren() != null ? group.getChildren() : List.of();
        if (logic == ConditionLogicEnum.AND) {
            int anchors = countIdentityAnchors(conditions);
            if (anchors > 0) {
                return anchors > 1 || !children.isEmpty() || !isIdentityAnchor(conditions.get(0).getField());
            }
            Set<String> fields = new HashSet<>();
            for (ConditionReqVO cond : conditions) {
                fields.add(cond.getField());
            }
            if (fields.size() > 1 || (!conditions.isEmpty() && !children.isEmpty()) || children.size() > 1) {
                return true;
            }
        }
        for (ConditionGroupReqVO child : children) {
            if (needsClipLevelIntersection(child)) {
                return true;
            }
        }
        return false;
    }

    /**
     * 行域组 → clip 级跨行求交渲染：whereExpr 为各断言单元行级条件的 OR 预过滤（带 target_id 谓词），
     * havingExpr 为括号包裹的 clip 级断言树。
     * 含 NOT_IN_ALL 时预过滤 = 正向断言所需行 ∪ 标签存在行（无标签行既不可能是违规行，
     * 也不满足存在性断言，可直接剪枝）；存在性表达式不可渲染时回退为行域谓词（无谓词时为 1 = 1）。
     */
    private UnifiedGroupExpr buildClipLevelExpr(RowDomainGroup rdg, List<Object> tagValues) {
        String predicateSql = usesTargetIdPredicate() && rdg.targetIdPredicate() != null
                ? rdg.targetIdPredicate().sql() : null;
        ClipLevelHavingAccumulator acc = new ClipLevelHavingAccumulator();
        String havingTree = buildClipLevelHaving(rdg.group(), predicateSql, tagValues, acc);
        if (havingTree == null || (!acc.hasNegative && acc.rowExprs.isEmpty())) {
            return null;
        }
        String whereExpr;
        if (acc.hasNegative && acc.negativePresentComplete) {
            List<String> neededRows = new ArrayList<>(acc.rowExprs.size() + acc.negativePresentExprs.size());
            neededRows.addAll(acc.rowExprs);
            neededRows.addAll(acc.negativePresentExprs);
            String joined = String.join(" OR ", neededRows);
            whereExpr = predicateSql == null
                    ? "(" + joined + ")"
                    : "(target_id " + predicateSql + " AND (" + joined + "))";
        } else if (acc.hasNegative) {
            whereExpr = predicateSql == null ? "(1 = 1)" : "(target_id " + predicateSql + ")";
        } else {
            whereExpr = predicateSql == null
                    ? "(" + String.join(" OR ", acc.rowExprs) + ")"
                    : "(target_id " + predicateSql + " AND (" + String.join(" OR ", acc.rowExprs) + "))";
        }
        return new UnifiedGroupExpr(whereExpr, "(" + havingTree + ")", true);
    }

    /**
     * clip 级断言树递归构建：AND 节点直接叶子按身份锚切簇（锚开簇、跟随属性归最近左侧锚、
     * 首锚前无主叶子独立成单元），身份簇间 AND；无锚 AND 组同 field 叶子同行归并；
     * OR 节点叶子各自成断言；子树递归并括号包裹。各单元行级条件收集到 rowExprs 供预过滤复用。
     * IN_ALL 值间 AND 叶子不进入身份簇同行链 / 同 field 归并——存在性横跨多行，独立展开为逐值断言单元。
     * NOT_IN_ALL 全称否定叶子渲染为「零命中」断言 {@code SUM(正命中) = 0}，不收集行级条件进预过滤
     * （任何行级剪枝都可能隐藏违规行），并置位 {@link ClipLevelHavingAccumulator#hasNegative}。
     */
    private String buildClipLevelHaving(ConditionGroupReqVO group, String predicateSql,
                                        List<Object> tagValues, ClipLevelHavingAccumulator acc) {
        String logic = group.getLogic() != null ? group.getLogic().name() : "AND";
        boolean isAnd = "AND".equals(logic);
        List<String> parts = new ArrayList<>();
        List<String> negativeAssertions = new ArrayList<>();
        Map<String, List<String>> unitByField = new LinkedHashMap<>();
        List<ConditionReqVO> conditions = group.getConditions() != null ? group.getConditions() : List.of();
        if (isAnd && countIdentityAnchors(conditions) > 0) {
            List<List<String>> units = new ArrayList<>();
            List<String> unitAnchorFields = new ArrayList<>();
            List<String> inAllAssertions = new ArrayList<>();
            for (ConditionReqVO cond : conditions) {
                if (cond.getOperator() == ConditionOperatorEnum.NOT_IN_ALL) {
                    addNotInAllAssertion(cond, predicateSql, tagValues, negativeAssertions, acc);
                    continue;
                }
                List<String> leafExprs = renderLeafAssertions(cond, tagValues);
                if (leafExprs.isEmpty()) {
                    continue;
                }
                if (leafExprs.size() > 1) {
                    inAllAssertions.add(multiValueAssertionBlock(leafExprs, predicateSql, acc.rowExprs));
                    continue;
                }
                String expr = leafExprs.get(0);
                if (isIdentityAnchor(cond.getField())) {
                    List<String> unit = new ArrayList<>();
                    unit.add(expr);
                    units.add(unit);
                    unitAnchorFields.add(cond.getField());
                } else if (!units.isEmpty()) {
                    units.get(units.size() - 1).add(expr);
                } else {
                    List<String> unit = new ArrayList<>();
                    unit.add(expr);
                    units.add(unit);
                    unitAnchorFields.add(null);
                }
            }
            List<String> identityAssertions = new ArrayList<>();
            List<String> orphanAssertions = new ArrayList<>();
            for (int i = 0; i < units.size(); i++) {
                List<String> unit = units.get(i);
                String unitExpr = unit.size() == 1 ? unit.get(0) : String.join(" AND ", unit);
                acc.rowExprs.add(unit.size() == 1 ? unitExpr : "(" + unitExpr + ")");
                String assertion = sumAssertion(unitExpr, predicateSql);
                if (unitAnchorFields.get(i) == null) {
                    orphanAssertions.add(assertion);
                } else {
                    identityAssertions.add(assertion);
                }
            }
            parts.addAll(identityAssertions);
            parts.addAll(orphanAssertions);
            parts.addAll(inAllAssertions);
            parts.addAll(negativeAssertions);
        } else if (!conditions.isEmpty()) {
            for (ConditionReqVO cond : conditions) {
                if (cond.getOperator() == ConditionOperatorEnum.NOT_IN_ALL) {
                    addNotInAllAssertion(cond, predicateSql, tagValues, negativeAssertions, acc);
                    continue;
                }
                List<String> leafExprs = renderLeafAssertions(cond, tagValues);
                if (leafExprs.isEmpty()) {
                    continue;
                }
                if (leafExprs.size() > 1) {
                    parts.add(multiValueAssertionBlock(leafExprs, predicateSql, acc.rowExprs));
                    continue;
                }
                String expr = leafExprs.get(0);
                if (isAnd) {
                    unitByField.computeIfAbsent(cond.getField(), k -> new ArrayList<>()).add(expr);
                } else {
                    acc.rowExprs.add(expr);
                    parts.add(sumAssertion(expr, predicateSql));
                }
            }
            if (isAnd) {
                for (List<String> unitExprs : unitByField.values()) {
                    String unit = unitExprs.size() == 1 ? unitExprs.get(0) : String.join(" AND ", unitExprs);
                    acc.rowExprs.add(unitExprs.size() == 1 ? unit : "(" + unit + ")");
                    parts.add(sumAssertion(unit, predicateSql));
                }
            }
            parts.addAll(negativeAssertions);
        }
        if (group.getChildren() != null) {
            for (ConditionGroupReqVO child : group.getChildren()) {
                String childExpr = buildClipLevelHaving(child, predicateSql, tagValues, acc);
                if (childExpr != null) {
                    parts.add("(" + childExpr + ")");
                }
            }
        }
        return parts.isEmpty() ? null : String.join(" " + logic + " ", parts);
    }

    /**
     * NOT_IN_ALL 全称否定断言：正命中谓词由子类叶子渲染（与 IN 同源），clip 级要求
     * 「该标签存在（至少一行标签非空）且行域内零命中列表值」——存在性断言 + 零命中断言；
     * 存在性表达式同时用于 WHERE 预过滤（无标签的行不可能是违规行，可直接剪枝）。
     * 命中谓词不可渲染时不产出断言
     */
    private void addNotInAllAssertion(ConditionReqVO cond, String predicateSql, List<Object> tagValues,
                                      List<String> negativeAssertions, ClipLevelHavingAccumulator acc) {
        String hitExpr = renderLeaf(cond, tagValues);
        if (hitExpr == null || hitExpr.isBlank()) {
            return;
        }
        String presentExpr = buildLeafPresentExpr(cond);
        String zero = zeroSumAssertion(hitExpr, predicateSql);
        if (presentExpr == null) {
            // 存在性表达式不可渲染：不产出存在性断言，预过滤回退为行域全量（语义退化为空真通过）
            negativeAssertions.add("(" + zero + ")");
            acc.negativePresentComplete = false;
        } else {
            acc.negativePresentExprs.add(presentExpr);
            // 存在性 + 零命中成对 AND 后整体包裹：OR 组下拆散成独立成员会被 OR 短路绕过存在性守卫
            negativeAssertions.add("(" + sumAssertion(presentExpr, predicateSql) + " AND " + zero + ")");
        }
        acc.hasNegative = true;
    }

    /** 单元行级谓词 → HAVING 存在性断言：SUM(CASE WHEN (target_id 谓词 AND 单元) THEN 1 ELSE 0 END) &gt; 0 */
    private String sumAssertion(String rowExpr, String predicateSql) {
        String full = predicateSql == null ? rowExpr : "target_id " + predicateSql + " AND (" + rowExpr + ")";
        return "SUM(CASE WHEN " + full + " THEN 1 ELSE 0 END) > 0";
    }

    /** 正命中谓词 → HAVING 全称否定断言：SUM(CASE WHEN (target_id 谓词 AND 正命中) THEN 1 ELSE 0 END) = 0 */
    private String zeroSumAssertion(String hitExpr, String predicateSql) {
        String full = predicateSql == null ? hitExpr : "target_id " + predicateSql + " AND (" + hitExpr + ")";
        return "SUM(CASE WHEN " + full + " THEN 1 ELSE 0 END) = 0";
    }

    /**
     * 多值 IN_ALL 断言展开：逐值 SUM(…)&gt;0 以 AND 连接并整体括号包裹（OR 组内为一个断言成员，
     * AND 组内等价逐成员 AND），逐值行级条件收集进 rowExprs 供 WHERE 预过滤复用同一占位符
     */
    private String multiValueAssertionBlock(List<String> leafExprs, String predicateSql, List<String> rowExprs) {
        List<String> assertions = new ArrayList<>(leafExprs.size());
        for (String expr : leafExprs) {
            rowExprs.add(expr);
            assertions.add(sumAssertion(expr, predicateSql));
        }
        return "(" + String.join(" AND ", assertions) + ")";
    }

    /**
     * 叶子断言渲染入口：field 白名单校验（防 SQL 注入，列名直接拼入 SQL）后交给
     * {@link #buildLeafAssertionExprs}；IN_ALL 叶子返回逐值断言列表，其余叶子单元素列表
     */
    private List<String> renderLeafAssertions(ConditionReqVO cond, List<Object> tagValues) {
        String field = cond.getField();
        if (field == null || !FIELD_WHITELIST.matcher(field).matches()) {
            logger.warn("Invalid field name '{}', skipping condition", field);
            return List.of();
        }
        return buildLeafAssertionExprs(cond, tagValues);
    }

    /** field 是否为身份（目标物类型）标签锚：identity-tag-codes 精确清单匹配，空清单时恒 false */
    private boolean isIdentityAnchor(String field) {
        List<String> codes = tagScopeProperties.getIdentityTagCodes();
        return field != null && codes != null && codes.contains(field);
    }

    /** 组内直接叶子的身份锚数量 */
    private int countIdentityAnchors(List<ConditionReqVO> conditions) {
        if (conditions == null) {
            return 0;
        }
        int count = 0;
        for (ConditionReqVO cond : conditions) {
            if (isIdentityAnchor(cond.getField())) {
                count++;
            }
        }
        return count;
    }

    /**
     * 组内（含子组）是否存在多值 IN_ALL 叶子：值间 AND 是 clip 级跨行存在性语义，不可行内渲染；
     * 单值 List 退化为「该值存在」，可行级渲染不强制
     */
    protected boolean containsMultiValueInAll(ConditionGroupReqVO group) {
        if (group == null) {
            return false;
        }
        if (group.getConditions() != null) {
            for (ConditionReqVO cond : group.getConditions()) {
                if (isMultiValueInAll(cond)) {
                    return true;
                }
            }
        }
        if (group.getChildren() != null) {
            for (ConditionGroupReqVO child : group.getChildren()) {
                if (containsMultiValueInAll(child)) {
                    return true;
                }
            }
        }
        return false;
    }

    private boolean isMultiValueInAll(ConditionReqVO cond) {
        return cond.getOperator() == ConditionOperatorEnum.IN_ALL
                && cond.getValue() instanceof List<?> list
                && list.size() > 1;
    }

    /**
     * 组内（含子组）是否存在 NOT_IN_ALL 叶子：全称否定要求 clip 行域内全部行都不命中列表，
     * 跨越单行语义，任何组逻辑下都不可行内渲染（与 IN_ALL 多值同理，且单值 List 也强制）
     */
    protected boolean containsNotInAll(ConditionGroupReqVO group) {
        if (group == null) {
            return false;
        }
        if (group.getConditions() != null) {
            for (ConditionReqVO cond : group.getConditions()) {
                if (cond.getOperator() == ConditionOperatorEnum.NOT_IN_ALL) {
                    return true;
                }
            }
        }
        if (group.getChildren() != null) {
            for (ConditionGroupReqVO child : group.getChildren()) {
                if (containsNotInAll(child)) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * clip 级断言收集器：rowExprs 为各存在性断言单元的行级条件（供 WHERE 预过滤复用同一占位符）；
     * negativePresentExprs 为 NOT_IN_ALL 的标签存在性表达式；hasNegative 表示组内存在全称否定断言；
     * negativePresentComplete=false 表示存在性表达式不可渲染（预过滤退化为行域谓词）
     */
    private static final class ClipLevelHavingAccumulator {

        private final List<String> rowExprs = new ArrayList<>();
        private final List<String> negativePresentExprs = new ArrayList<>();
        private boolean hasNegative;
        private boolean negativePresentComplete = true;
    }

    /**
     * 行域组渲染结果：WHERE 行级预过滤成员 + HAVING clip 级断言成员
     */
    private record UnifiedGroupExpr(String whereExpr, String havingExpr, boolean clipLevel) {

        static UnifiedGroupExpr rowPredicate(String expr) {
            return new UnifiedGroupExpr(expr, "SUM(CASE WHEN " + expr + " THEN 1 ELSE 0 END) > 0", false);
        }
    }

    // ==================== 块级布尔编译器（跨行域组间 OR → clip 集合布尔代数） ====================

    /**
     * 块级布尔编译入口：可单扫描因子合并进一个扫描子查询，不可行内渲染因子各自编译为独立集合，
     * 以 {@code clip_id IN (…)} 求交；游标不进块级子查询（由外层承载）
     */
    private String compileBlockBooleanExpr(List<ConditionGroupReqVO> foldedTagFilter, List<Object> tagValues,
                                           List<String> resultSources) {
        List<ConditionGroupReqVO> scanMembers = new ArrayList<>();
        List<ConditionGroupReqVO> indepMembers = new ArrayList<>();
        partitionBlockMembers(foldedTagFilter, scanMembers, indepMembers);
        List<String> factors = new ArrayList<>();
        if (!scanMembers.isEmpty()) {
            String scanSetSql = renderScanSetSql(tagFormRouter.splitByRowDomain(scanMembers), tagValues, resultSources);
            if (scanSetSql != null) {
                factors.add("clip_id IN (" + scanSetSql + ")");
            }
        }
        for (ConditionGroupReqVO member : indepMembers) {
            String setSql = compileSetSql(member, tagValues, resultSources);
            if (setSql != null) {
                factors.add("clip_id IN (" + setSql + ")");
            }
        }
        return factors.isEmpty() ? null : String.join(" AND ", factors);
    }

    /**
     * 单块 → 单列 clip_id 集合 SQL（递归下降）：OR 组各操作数独立编译后 UNION；
     * AND 组因子分堆，可单扫描因子合并、独立因子 IN 交
     */
    private String compileSetSql(ConditionGroupReqVO group, List<Object> tagValues, List<String> resultSources) {
        List<ConditionGroupReqVO> members = flattenBlockMembers(group);
        if (members.isEmpty()) {
            return null;
        }
        if (group.getLogic() == ConditionLogicEnum.OR) {
            List<String> branches = new ArrayList<>();
            for (ConditionGroupReqVO operand : members) {
                String branch = compileOperandSetSql(operand, tagValues, resultSources);
                if (branch != null) {
                    branches.add(branch);
                }
            }
            if (branches.isEmpty()) {
                return null;
            }
            return branches.size() == 1
                    ? branches.get(0)
                    : "SELECT clip_id FROM (" + String.join(" UNION ", branches) + ") t_or";
        }
        List<ConditionGroupReqVO> scanMembers = new ArrayList<>();
        List<ConditionGroupReqVO> indepMembers = new ArrayList<>();
        partitionBlockMembers(members, scanMembers, indepMembers);
        String scanSetSql = scanMembers.isEmpty() ? null
                : renderScanSetSql(tagFormRouter.splitByRowDomain(scanMembers), tagValues, resultSources);
        List<String> indepSets = new ArrayList<>();
        for (ConditionGroupReqVO member : indepMembers) {
            String setSql = compileSetSql(member, tagValues, resultSources);
            if (setSql != null) {
                indepSets.add(setSql);
            }
        }
        if (scanSetSql == null && indepSets.isEmpty()) {
            return null;
        }
        if (scanSetSql != null && indepSets.isEmpty()) {
            return scanSetSql;
        }
        if (scanSetSql == null && indepSets.size() == 1) {
            return indepSets.get(0);
        }
        String base = scanSetSql != null ? scanSetSql : indepSets.get(0);
        List<String> rest = scanSetSql != null ? indepSets : indepSets.subList(1, indepSets.size());
        List<String> conds = new ArrayList<>();
        for (String setSql : rest) {
            conds.add("clip_id IN (" + setSql + ")");
        }
        return "SELECT clip_id FROM (" + base + ") t_and WHERE " + String.join(" AND ", conds);
    }

    /** OR / AND 组的单个成员编译：行级可表达 → 单扫描子查询；否则递归集合级编译 */
    private String compileOperandSetSql(ConditionGroupReqVO member, List<Object> tagValues,
                                        List<String> resultSources) {
        if (tagFormRouter.isRowLevelRenderable(member)) {
            return renderScanSetSql(tagFormRouter.splitByRowDomain(List.of(member)), tagValues, resultSources);
        }
        return compileSetSql(member, tagValues, resultSources);
    }

    /** 块因子分两堆：可单扫描因子（同行域纯谓词）/ 需独立集合的因子 */
    private void partitionBlockMembers(List<ConditionGroupReqVO> members,
                                       List<ConditionGroupReqVO> scanMembers,
                                       List<ConditionGroupReqVO> indepMembers) {
        for (ConditionGroupReqVO member : members) {
            if (tagFormRouter.isRowLevelRenderable(member)) {
                scanMembers.add(member);
            } else {
                indepMembers.add(member);
            }
        }
    }

    /**
     * 组成员展开：OR 的直接叶子分别作为并集操作数；AND 的直接叶子整体保留为一个因子；children 保留边界
     */
    private List<ConditionGroupReqVO> flattenBlockMembers(ConditionGroupReqVO group) {
        List<ConditionGroupReqVO> members = new ArrayList<>();
        if (group.getConditions() != null && !group.getConditions().isEmpty()) {
            if (group.getLogic() == ConditionLogicEnum.OR) {
                for (ConditionReqVO cond : group.getConditions()) {
                    members.add(ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(cond), List.of()));
                }
            } else {
                members.add(ConditionGroupReqVO.of(ConditionLogicEnum.AND, group.getConditions(), List.of()));
            }
        }
        if (group.getChildren() != null) {
            members.addAll(group.getChildren());
        }
        return members;
    }

    /**
     * 行域组列表 → 单扫描集合子查询（恒产出完整集合子查询、不渲染游标）：
     * {@code SELECT clip_id FROM 表 WHERE 时间 [AND scene 外提] [AND 组间 OR 预过滤 GROUP BY clip_id HAVING 组间 AND]}
     */
    private String renderScanSetSql(List<RowDomainGroup> rowDomainGroups, List<Object> tagValues,
                                    List<String> resultSources) {
        List<UnifiedGroupExpr> groupExprs = new ArrayList<>();
        List<String> sceneWhereParts = new ArrayList<>();
        collectUnifiedGroupExprs(rowDomainGroups, tagValues, groupExprs, sceneWhereParts);
        if (groupExprs.isEmpty() && sceneWhereParts.isEmpty()) {
            return null;
        }
        StringBuilder sb = new StringBuilder("SELECT clip_id FROM ").append(unifiedTable);
        sb.append(" WHERE ").append(partitionCondition());
        sb.append(renderResultSourceFilter(resultSources));
        if (!sceneWhereParts.isEmpty()) {
            sb.append(" AND ").append(String.join(" AND ", sceneWhereParts));
        }
        if (groupExprs.size() == 1) {
            UnifiedGroupExpr single = groupExprs.get(0);
            sb.append(" AND ").append(single.whereExpr());
            if (single.clipLevel()) {
                sb.append(" GROUP BY clip_id HAVING ").append(single.havingExpr());
            }
        } else if (!groupExprs.isEmpty()) {
            sb.append(" AND (").append(joinWhereExprs(groupExprs)).append(")");
            sb.append(" GROUP BY clip_id HAVING ").append(joinHavingExprs(groupExprs));
        }
        return sb.toString();
    }

    /**
     * EGO 行域组 → {@link #isSceneTagsOnly} 命中的条件外提到外层 WHERE，其余留在
     * {@code (target_id IS NULL AND (…))} 分支；无剩余条件时返回 null
     */
    private String buildEgoRowDomainExpr(RowDomainGroup rdg, List<Object> tagValues,
                                         List<String> sceneWhereParts) {
        ConditionGroupReqVO group = rdg.group();
        List<ConditionReqVO> nonSceneConds = new ArrayList<>();
        for (ConditionReqVO cond : group.getConditions()) {
            if (isSceneTagsOnly(cond)) {
                String expr = renderLeaf(cond, tagValues);
                if (expr != null) {
                    sceneWhereParts.add(expr);
                }
            } else {
                nonSceneConds.add(cond);
            }
        }
        if (nonSceneConds.isEmpty()) {
            return null;
        }
        ConditionGroupReqVO innerGroup = ConditionGroupReqVO.of(ConditionLogicEnum.AND, nonSceneConds, List.of());
        String cond = buildWhereClauseByScope(innerGroup, tagValues);
        if (cond == null || cond.isBlank()) {
            return null;
        }
        return usesTargetIdPredicate()
                ? "(target_id IS NULL AND (" + cond + "))"
                : "(" + cond + ")";
    }

    /**
     * 单个行域组 → 行级谓词：{@code (target_id 谓词 AND (组内条件))}；组内条件全部不可渲染时返回 null
     */
    private String buildRowDomainExpr(RowDomainGroup rowDomainGroup, List<Object> tagValues) {
        String cond = buildWhereClauseByScope(rowDomainGroup.group(), tagValues);
        if (cond == null || cond.isBlank()) {
            logger.warn("Row domain group has no renderable condition, skipping");
            return null;
        }
        TargetIdPredicate predicate = rowDomainGroup.targetIdPredicate();
        String predicateSql = usesTargetIdPredicate() && predicate != null ? predicate.sql() : null;
        return predicateSql == null
                ? "(" + cond + ")"
                : "(target_id " + predicateSql + " AND (" + cond + "))";
    }

    /**
     * 递归遍历 ConditionGroupReqVO 树生成行级 WHERE 片段
     */
    private String buildWhereClauseByScope(ConditionGroupReqVO group, List<Object> tagValues) {
        if (group == null) {
            return null;
        }
        String logic = group.getLogic() != null ? group.getLogic().name() : "AND";
        List<String> parts = new ArrayList<>();

        if ("AND".equals(logic)
                && group.getConditions() != null && !group.getConditions().isEmpty()
                && isIdentityAnchor(group.getConditions().get(0).getField())) {
            String expr = buildIdentityRowExpr(group.getConditions(), tagValues);
            if (expr != null) {
                parts.add(expr);
            }
        } else if (group.getConditions() != null) {
            for (ConditionReqVO cond : group.getConditions()) {
                String expr = renderLeaf(cond, tagValues);
                if (expr != null) {
                    parts.add(expr);
                }
            }
        }

        if (group.getChildren() != null) {
            for (ConditionGroupReqVO child : group.getChildren()) {
                String childClause = buildWhereClauseByScope(child, tagValues);
                if (childClause != null && !childClause.isBlank()) {
                    parts.add("(" + childClause + ")");
                }
            }
        }

        return parts.isEmpty() ? null : String.join(" " + logic + " ", parts);
    }

    /**
     * 从首个身份开始顺序切组：只按精确清单开组，属性跟随最近身份，组内 AND
     */
    private String buildIdentityRowExpr(List<ConditionReqVO> conditions, List<Object> tagValues) {
        List<String> groups = new ArrayList<>();
        List<String> current = new ArrayList<>();
        for (ConditionReqVO cond : conditions) {
            if (isIdentityAnchor(cond.getField()) && !current.isEmpty()) {
                groups.add(String.join(" AND ", current));
                current.clear();
            }
            String expr = renderLeaf(cond, tagValues);
            if (expr != null) {
                current.add(expr);
            }
        }
        if (!current.isEmpty()) {
            groups.add(String.join(" AND ", current));
        }
        if (groups.isEmpty()) {
            return null;
        }
        return groups.size() == 1 ? groups.get(0) : "((" + String.join(") OR (", groups) + "))";
    }

    /**
     * 叶子渲染入口：field 白名单校验（防 SQL 注入，列名直接拼入 SQL）后交给子类；
     * protected 供帧范围补查等子类内渲染路径复用
     */
    protected String renderLeaf(ConditionReqVO cond, List<Object> tagValues) {
        String field = cond.getField();
        if (field == null || !FIELD_WHITELIST.matcher(field).matches()) {
            logger.warn("Invalid field name '{}', skipping condition", field);
            return null;
        }
        return buildLeafExpr(cond, tagValues);
    }

    /**
     * 游标条件渲染（双向）：NEXT 正向（&gt; / &gt;=），PREV 反向（&lt; / &lt;=）；cursor 为空返回空串
     */
    protected String renderCursorCondition(String cursor, DirectionEnum direction, boolean cursorInclusive) {
        if (cursor == null || cursor.isBlank()) {
            return "";
        }
        boolean prev = direction == DirectionEnum.PREV;
        String op = prev
                ? (cursorInclusive ? "<=" : "<")
                : (cursorInclusive ? ">=" : ">");
        return " AND clip_id " + op + " #{query.cursor}";
    }

    // ==================== 命中首尾帧补查（模板级渲染 + 执行委托） ====================

    /**
     * 命中首尾帧聚合查询构建：每个计算单元渲染为一对
     * {@code MIN/MAX(CASE WHEN 谓词 THEN frame_ts END)} 聚合列（别名 u{n}_first / u{n}_last），
     * 一次扫描由 XML 骨架按 (clip_id, target_id, result_source) 聚合——同一单元叶子同行求值、
     * 不同目标物按 target_id 分组，天然实现「TARGET 簇同一目标物同帧成立」与多目标分行，
     * 命中帧按 result_source 拆分以区分标签来源，SQL 中不出现 target_id 行域谓词
     * （与主查询 8dfa9eb 移除口径一致）；EGO 单元服务层再跨行合并。
     * 叶子渲染复用 {@link #buildLeafExpr}（白名单 + 值绑定），
     * 与候选查询对操作符的解释完全一致。
     * <p>
     * 刻意不带 HAVING：clip 成员资格已由 clip_id IN（主查询最终页）定死，各单元
     * MIN/MAX(CASE WHEN 本单元谓词) 独立聚合，OR 预过滤混入的异单元行对本单元产生
     * NULL、由服务层丢弃；照搬主查询的 HAVING SUM&gt;0 会按 (clip_id, target_id, result_source) 组
     * 误删「只命中部分单元」的组，丢失其他单元在该组的证据。
     * <p>
     * 渲染经由子类钩子（{@code viewName / toQueryDtRange / buildLeafExpr}）完成，
     * 但查询结果的消费方是 COMBINE 视图的 XML 骨架——执行入口
     * {@link #queryFrameRanges} 仅由支持帧范围补查的策略覆盖。
     *
     * @return 查询对象；全部单元不可渲染时返回 null（调用方跳过补查）
     */
    @Override
    public TagFrameRangeQuery buildFrameRangeQuery(List<TagFrameRangeUnit> units, List<String> clipNos, DtRange dtRange) {
        requireDt(dtRange);
        List<Object> tagValues = new ArrayList<>();
        List<String> caseColumns = new ArrayList<>();
        List<String> predicates = new ArrayList<>();
        for (TagFrameRangeUnit unit : units) {
            String predicate = renderUnitPredicate(unit, tagValues);
            if (predicate == null) {
                logger.warn("Frame range unit {} is not renderable on {}, skipping", unit.getUnitNo(), viewName());
                continue;
            }
            predicates.add(predicate);
            caseColumns.add("MIN(CASE WHEN " + predicate + " THEN frame_ts END) AS u" + unit.getUnitNo() + "_first");
            caseColumns.add("MAX(CASE WHEN " + predicate + " THEN frame_ts END) AS u" + unit.getUnitNo() + "_last");
        }
        if (caseColumns.isEmpty()) {
            return null;
        }
        DtRange range = toQueryDtRange(dtRange);
        return new TagFrameRangeQuery("clip_id, target_id, result_source, " + String.join(", ", caseColumns),
                String.join(" OR ", predicates), tagValues, clipNos, range.dtStart(), range.dtEnd());
    }

    /**
     * 执行帧范围聚合查询（单次批量）。默认不支持帧范围补查，返回空结果——
     * 切换到无对应实现的策略（如 FRAME 宽表）时服务层自然得到空、不回填也不报错；
     * 支持该能力的策略（COMBINE）覆盖本方法执行真实查询。
     */
    @Override
    public List<LinkedHashMap<String, Object>> queryFrameRanges(TagFrameRangeQuery query) {
        return List.of();
    }

    /** 单元谓词：TARGET 簇括号包裹（组间 OR 拼接时保持原子性），EGO 单元原样 */
    private String renderUnitPredicate(TagFrameRangeUnit unit, List<Object> tagValues) {
        String inner = renderGroupTree(unit.getPredicate(), tagValues);
        if (inner == null) {
            return null;
        }
        return unit.getScope() == TagScope.TARGET ? "(" + inner + ")" : inner;
    }

    /**
     * 单元内条件树渲染：叶子经 {@code renderLeaf}（白名单 + {@link #buildLeafExpr}），
     * 组按自身 logic（AND/OR）连接、子组括号包裹递归——OR 单元保留原始组结构语义
     */
    private String renderGroupTree(ConditionGroupReqVO group, List<Object> tagValues) {
        List<String> parts = new ArrayList<>();
        if (group.getConditions() != null) {
            for (ConditionReqVO cond : group.getConditions()) {
                String expr = renderLeaf(cond, tagValues);
                if (expr != null) {
                    parts.add(expr);
                }
            }
        }
        if (group.getChildren() != null) {
            for (ConditionGroupReqVO child : group.getChildren()) {
                String childExpr = renderGroupTree(child, tagValues);
                if (childExpr != null) {
                    parts.add("(" + childExpr + ")");
                }
            }
        }
        if (parts.isEmpty()) {
            return null;
        }
        String logic = group.getLogic() == ConditionLogicEnum.OR ? "OR" : "AND";
        return String.join(" " + logic + " ", parts);
    }

    // ==================== 叶子取值公共工具 ====================

    /**
     * IN_ALL 入参契约（fail-closed）：value 必须为非空 List；空 List / null / 非 List 标量抛
     * {@link ConditionValueInvalidException}——绝不 warn+skip（skip 一个值间 AND 叶子会静默放宽整组语义）
     */
    protected static List<?> requireInAllListValue(ConditionReqVO cond) {
        if (cond.getValue() instanceof List<?> list && !list.isEmpty()) {
            return list;
        }
        throw new ConditionValueInvalidException(
                cond.getField() + " 的 IN_ALL 条件值必须为非空 List（值间 AND：列表中每个值都需命中）");
    }

    /**
     * NOT_IN_ALL 入参契约（fail-closed）：value 必须为非空 List；空 List / null / 非 List 标量抛
     * {@link ConditionValueInvalidException}——全称否定一旦静默丢条件，整组语义会被放宽为全量
     */
    protected static List<?> requireNotInAllListValue(ConditionReqVO cond) {
        if (cond.getValue() instanceof List<?> list && !list.isEmpty()) {
            return list;
        }
        throw new ConditionValueInvalidException(
                cond.getField() + " 的 NOT_IN_ALL 条件值必须为非空 List（全称否定：clip 内所有行的该标签值都不得命中列表）");
    }

    /** 将 value（单值或 List）展平为字符串列表 */
    protected List<String> flattenValues(Object value) {
        List<String> values = new ArrayList<>();
        if (value instanceof List<?> list) {
            for (Object v : list) {
                values.add(String.valueOf(v));
            }
        } else if (value != null) {
            values.add(String.valueOf(value));
        }
        return values;
    }

    /** 将 Object 转为 Double，失败返回 null */
    protected Double toDouble(Object value) {
        if (value instanceof Number number) {
            return number.doubleValue();
        }
        try {
            return Double.parseDouble(String.valueOf(value));
        } catch (NumberFormatException e) {
            logger.warn("Cannot convert '{}' to Double", value);
            return null;
        }
    }
}
