package com.deepway.adc.datamini.service.adapter.tagging;

import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionReqVO;
import com.deepway.adc.datamini.controller.vo.clip.DatasetRefReqVO;
import com.deepway.adc.datamini.enums.ConditionLogicEnum;
import com.deepway.adc.datamini.enums.ConditionOperatorEnum;
import com.deepway.adc.datamini.enums.ConditionValueTypeEnum;
import com.deepway.adc.datamini.enums.DirectionEnum;
import com.deepway.adc.datamini.enums.TagTableModeEnum;
import com.deepway.adc.datamini.framework.exception.ConditionValueInvalidException;
import com.deepway.adc.datamini.dal.mapper.selectdb.dto.TagClipRow;
import com.deepway.adc.datamini.repository.query.tag.TagFrameRangeQuery;
import com.deepway.adc.datamini.repository.query.tag.TagSearchQuery;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver.DtRange;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;

/**
 * 合并视图 {@code v_tag_result_retrieval} 检索策略：clip / frame 标签合并在单列 {@code tags}
 * （variant，tag_code → 去重值数组），数仓按帧级别组织数据，自车与目标物标签同行存储，无 target_id 行域区分。
 * <ul>
 *   <li>时间范围：collectTime 派生的日期区间直接约束 {@code clip_start_date}</li>
 *   <li>成员比较：{@code ARRAY_CONTAINS(CAST(tags['code'] AS ARRAY<T>), ?)}</li>
 *   <li>数值比较：{@code ARRAY_SIZE(ARRAY_FILTER(x -> x 谓词, CAST(tags['code'] AS ARRAY<T>))) > 0}</li>
 * </ul>
 */
@Slf4j
@Component
public class CombineTagQueryBuilder extends AbstractTagTableQueryBuilder {

    @Override
    public TagTableModeEnum mode() {
        return TagTableModeEnum.COMBINE;
    }

    @Override
    public List<TagClipRow> query(TagSearchQuery query) {
        return tagSearchRepository.tagSearchClipCombine(query);
    }

    @Override
    public long count(TagSearchQuery query) {
        return tagSearchRepository.tagSearchCountCombine(query);
    }

    @Override
    public String renderQuerySql(TagSearchQuery query) {
        return tagSearchRepository.renderTagSearchClipCombineSql(query);
    }

    @Override
    protected String viewName() {
        return "v_tag_result_retrieval";
    }

    @Override
    protected String partitionCondition() {
        return "clip_start_date BETWEEN #{query.dtStart} AND #{query.dtEnd}";
    }

    /** clip_start_date 为 DATE 列，绑定值转 ISO 日期（yyyy-MM-dd） */
    @Override
    protected DtRange toQueryDtRange(DtRange dtRange) {
        return new DtRange(toIsoDate(dtRange.dtStart()), toIsoDate(dtRange.dtEnd()));
    }

    /** 不依赖 mapper XML 中 frame 视图骨架：块级片段包装为完整 SELECT（dataset / clipNo / result_source 过滤随头部渲染） */
    @Override
    protected String finalizeBlockClause(String blockClause, DatasetRefReqVO dataset, String clipNoFilter,
                                         Boolean clipNoExact, List<String> clipNos, String cursor,
                                         DirectionEnum direction, boolean cursorInclusive,
                                         List<String> resultSources, List<Object> tagValues) {
        return unifiedQueryHead(true, dataset, clipNoFilter, clipNoExact, clipNos, cursor, direction, cursorInclusive,
                tagValues, resultSources)
                + " AND (" + blockClause + ")";
    }

    @Override
    protected boolean usesTargetIdPredicate() {
        return false;
    }

    /**
     * combine 视图的 tags 列为去重值数组（同一 tag_code 在自车行和各参与者行的值合并）——
     * 多个 EGO 条件用行级 AND 在自车行单行求值会恒空（自车行 tags 仅包含各 tag_code 最新帧值，
     * 两个不同 tag_code 的 ARRAY_CONTAINS 同行 AND 可能恒空），需按 clip 级跨行求交渲染：
     * WHERE OR 预过滤 + GROUP BY clip_id HAVING 逐条件 SUM &gt; 0 AND。
     * 组内含多值 IN_ALL（值间 AND）时同样强制 clip 级——值间 AND 是 clip 级跨行存在性语义；
     * 单值 List 退化为「该值存在」，保持行级。
     */
    @Override
    protected boolean requiresClipLevelEgoIntersection(ConditionGroupReqVO group) {
        if (group == null || group.getLogic() != ConditionLogicEnum.AND) {
            return false;
        }
        if (containsMultiValueInAll(group)) {
            return true;
        }
        List<ConditionReqVO> conditions = group.getConditions();
        if (conditions == null || conditions.size() <= 1) {
            return false;
        }
        java.util.Set<String> fields = new java.util.HashSet<>();
        for (ConditionReqVO cond : conditions) {
            fields.add(cond.getField());
        }
        return fields.size() > 1;
    }

    @Override
    protected String buildLeafExpr(ConditionReqVO cond, List<Object> tagValues) {
        String column = "tags['" + cond.getField() + "']";
        ConditionOperatorEnum operator = cond.getOperator() != null ? cond.getOperator() : ConditionOperatorEnum.EQ;
        Object value = cond.getValue();
        switch (operator) {
            case EXISTS:
                return column + " IS NOT NULL";
            case EQ:
            case CONTAINS:
                return buildContainsAnyExpr(cond, column, value, tagValues);
            case IN:
                if (!(value instanceof List<?> list) || list.isEmpty()) {
                    log.warn("IN operator requires non-empty list value for tag '{}', skipping", cond.getField());
                    return null;
                }
                return buildContainsAnyExpr(cond, column, value, tagValues);
            case IN_ALL:
                // 行级路径仅承接单值 List（多值已被路由强制 clip 级）与 fail-closed 校验兜底；
                // 值间 OR 渲染与 IN 同源，单值退化为「该值存在」
                requireInAllListValue(cond);
                return buildContainsAnyExpr(cond, column, value, tagValues);
            case NOT_IN:
                String anyExpr = buildContainsAnyExpr(cond, column, value, tagValues);
                return anyExpr == null ? null : "(" + column + " IS NULL OR NOT " + anyExpr + ")";
            case NOT_IN_ALL:
                // 全称否定：叶子只负责渲染正命中谓词（与 IN 同源），
                // clip 级语义由 HAVING SUM(正命中) = 0 求值
                requireNotInAllListValue(cond);
                return buildContainsAnyExpr(cond, column, value, tagValues);
            case GT:
            case GTE:
            case LT:
            case LTE:
                return buildCompareExpr(cond, column, operator, value, tagValues);
            case BETWEEN:
                return buildBetweenExpr(cond, column, value, tagValues);
            default:
                log.warn("Unsupported operator {} for tag '{}' on {}, skipping", operator, cond.getField(), viewName());
                return null;
        }
    }

    /** 任一值命中：ARRAY_CONTAINS(arr, ?)，多值为 (ARRAY_CONTAINS(arr, ?) OR …) */
    private String buildContainsAnyExpr(ConditionReqVO cond, String column, Object value, List<Object> tagValues) {
        String elementType = elementType(cond.getValueType(), false);
        String arrayExpr = arrayExpr(column, elementType);
        List<String> parts = new ArrayList<>();
        for (String raw : flattenValues(value)) {
            Object bound = bindValue(raw, elementType);
            if (bound == null) {
                continue;
            }
            parts.add("ARRAY_CONTAINS(" + arrayExpr + ", " + placeholder(tagValues.size()) + ")");
            tagValues.add(bound);
        }
        if (parts.isEmpty()) {
            log.warn("No valid value for tag '{}' operator {}, skipping", cond.getField(), cond.getOperator());
            return null;
        }
        return parts.size() == 1 ? parts.get(0) : "(" + String.join(" OR ", parts) + ")";
    }

    /**
     * IN_ALL 值间 AND 叶子 → 逐值断言表达式（clip 级 HAVING 单元粒度）：每个值一条
     * ARRAY_CONTAINS(arr, ?)，与 WHERE 预过滤复用同一占位符（值只绑定一次）；
     * 其余算子沿用默认单元素行为
     */
    @Override
    protected List<String> buildLeafAssertionExprs(ConditionReqVO cond, List<Object> tagValues) {
        if (cond.getOperator() != ConditionOperatorEnum.IN_ALL) {
            return super.buildLeafAssertionExprs(cond, tagValues);
        }
        List<?> values = requireInAllListValue(cond);
        String elementType = elementType(cond.getValueType(), false);
        String arrayExpr = arrayExpr("tags['" + cond.getField() + "']", elementType);
        List<String> exprs = new ArrayList<>();
        for (Object raw : values) {
            Object bound = bindValue(String.valueOf(raw), elementType);
            if (bound == null) {
                continue;
            }
            exprs.add("ARRAY_CONTAINS(" + arrayExpr + ", " + placeholder(tagValues.size()) + ")");
            tagValues.add(bound);
        }
        if (exprs.isEmpty()) {
            log.warn("No valid value for tag '{}' operator IN_ALL, skipping", cond.getField());
            return List.of();
        }
        return exprs;
    }

    /** NOT_IN_ALL 的「标签存在」行级表达式：tags 中该 code 键存在（无值绑定） */
    @Override
    protected String buildLeafPresentExpr(ConditionReqVO cond) {
        return "tags['" + cond.getField() + "'] IS NOT NULL";
    }

    /** 单边比较：ARRAY_SIZE(ARRAY_FILTER(x -> x op ?, arr)) > 0 */
    private String buildCompareExpr(ConditionReqVO cond, String column, ConditionOperatorEnum operator,
                                    Object value, List<Object> tagValues) {
        String elementType = elementType(cond.getValueType(), true);
        if ("STRING".equals(elementType)) {
            log.warn("Comparison operator {} not supported for STRING tag '{}', skipping", operator, cond.getField());
            return null;
        }
        Object raw = value instanceof List<?> list && list.size() == 1 ? list.get(0) : value;
        Object bound = raw == null ? null : bindValue(String.valueOf(raw), elementType);
        if (bound == null) {
            return null;
        }
        String op = switch (operator) {
            case GT -> ">";
            case GTE -> ">=";
            case LT -> "<";
            default -> "<=";
        };
        String predicate = "x " + op + " " + placeholder(tagValues.size());
        tagValues.add(bound);
        return anyElementMatches(predicate, arrayExpr(column, elementType));
    }

    /**
     * 区间：委托 {@link ConditionRange} 归一（四种开闭组合 / [min,max] 别名），非法值 fail-closed 抛错，
     * 绝不静默丢条件
     */
    private String buildBetweenExpr(ConditionReqVO cond, String column, Object value, List<Object> tagValues) {
        ConditionRange range;
        try {
            range = ConditionRange.parse(value);
        } catch (ConditionValueInvalidException e) {
            log.warn("Invalid BETWEEN value for tag '{}' on column '{}': {}", cond.getField(), column, e.getMessage());
            throw new ConditionValueInvalidException(cond.getField() + " 的 " + e.getMessage());
        }
        int base = tagValues.size();
        tagValues.add(range.getMin());
        tagValues.add(range.getMax());
        String predicate = "x " + (range.isMinInclusive() ? ">=" : ">") + " " + placeholder(base)
                + " AND x " + (range.isMaxInclusive() ? "<=" : "<") + " " + placeholder(base + 1);
        return anyElementMatches(predicate, arrayExpr(column, "DOUBLE"));
    }

    private String anyElementMatches(String predicate, String arrayExpr) {
        return "ARRAY_SIZE(ARRAY_FILTER(x -> " + predicate + ", " + arrayExpr + ")) > 0";
    }

    private String arrayExpr(String column, String elementType) {
        return "CAST(" + column + " AS ARRAY<" + elementType + ">)";
    }

    private String placeholder(int index) {
        return "#{query.tagValues[" + index + "]}";
    }

    /** 元素类型：valueType 为空时成员比较按 STRING、大小比较按 DOUBLE */
    private String elementType(ConditionValueTypeEnum valueType, boolean comparison) {
        if (valueType == null) {
            return comparison ? "DOUBLE" : "STRING";
        }
        return switch (valueType) {
            case INT, NUMBER -> "DOUBLE";
            case BOOLEAN -> "BOOLEAN";
            case TIMESTAMP -> "DATETIME";
            case STRING -> "STRING";
        };
    }

    private Object bindValue(String raw, String elementType) {
        return switch (elementType) {
            case "DOUBLE" -> toDouble(raw);
            case "BOOLEAN" -> Boolean.valueOf(raw);
            default -> raw;
        };
    }

    private String toIsoDate(String basicDate) {
        return LocalDate.parse(basicDate, DateTimeFormatter.BASIC_ISO_DATE).toString();
    }

    // ==================== 命中首尾帧补查（COMBINE 视图执行入口） ====================

    @Override
    public boolean supportsFrameRangeQuery() {
        return true;
    }

    /**
     * 执行帧范围聚合查询（单次批量，Repository 单层委托）：基类模板只负责渲染，
     * COMBINE 视图的真实执行由本覆盖提供——XML 骨架 {@code tagFrameRangeCombine}
     * 承载 FROM / 时间范围 / clipNos IN / GROUP BY clip_id, target_id, result_source。
     */
    @Override
    public List<LinkedHashMap<String, Object>> queryFrameRanges(TagFrameRangeQuery query) {
        return tagSearchRepository.tagFrameRangeCombine(query);
    }
}
