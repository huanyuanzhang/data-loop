package com.deepway.adc.datamini.service.adapter.tagging;

import com.deepway.adc.datamini.controller.vo.clip.ConditionReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.enums.ConditionOperatorEnum;
import com.deepway.adc.datamini.enums.ConditionValueTypeEnum;
import com.deepway.adc.datamini.enums.TagTableModeEnum;
import com.deepway.adc.datamini.framework.exception.ConditionValueInvalidException;
import com.deepway.adc.datamini.dal.mapper.selectdb.dto.TagClipRow;
import com.deepway.adc.datamini.repository.query.tag.TagSearchQuery;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver.DtRange;
import com.deepway.adc.datamini.service.dto.query.TagScope;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.regex.Pattern;

/**
 * 标签检索 FRAME 策略 — v_tag_result_frame 宽表（scene_tags / extra_tags / frame_tags 三列按范围分开存储）
 * <p>
 * 结构性渲染（行域分组、身份簇、跨行求交、块级布尔编译）继承自 {@link AbstractTagTableQueryBuilder}，
 * 本类负责物理表相关渲染与执行：
 * <ul>
 *   <li>叶子条件按 tagCode 范围解析到 scene_tags / extra_tags / frame_tags 列并渲染标量比较</li>
 *   <li>scene_tags 条件在 clip 内全部行冗余一致，EGO 行域中外提到外层 WHERE</li>
 *   <li>时间范围：宽表 dt 分区列当前不可用，以 1==1 占位（dtRange 仍为必填）</li>
 *   <li>stats 模式查询构建（分布统计复用）</li>
 * </ul>
 */
@Slf4j
@Component
public class TaggingQueryBuilder extends AbstractTagTableQueryBuilder {

    /**
     * field 白名单正则：只允许字母、数字、点、下划线
     */
    private static final Pattern FIELD_WHITELIST = Pattern.compile("^[a-zA-Z0-9_.]+$");

    /**
     * DWD 模式标记：stats 的 groupColumns 用，表示不按 ego/target 列区分（DWD 扁平列统一 tag_code/tag_value）
     */
    public static final String DUAL_COLUMN_SEPARATOR = "tag_code,tag_value";

    @Resource
    private TagScopeRegistry tagScopeRegistry;

    @Override
    public TagTableModeEnum mode() {
        return TagTableModeEnum.FRAME;
    }

    @Override
    public List<TagClipRow> query(TagSearchQuery query) {
        return tagSearchRepository.tagSearchClipUnified(query);
    }

    @Override
    public long count(TagSearchQuery query) {
        return tagSearchRepository.tagSearchCountUnified(query);
    }

    @Override
    public String renderQuerySql(TagSearchQuery query) {
        return tagSearchRepository.renderTagSearchClipUnifiedSql(query);
    }

    @Override
    protected String viewName() {
        return "v_tag_result_frame";
    }

    /** ⚠️ 宽表 dt 分区列当前环境不可用，暂以 1==1 占位（就绪后改回 dt BETWEEN #{query.dtStart} AND #{query.dtEnd}，R1） */
    @Override
    protected String partitionCondition() {
        return "1==1";
    }

    @Override
    protected String buildLeafExpr(ConditionReqVO cond, List<Object> tagValues) {
        return buildConditionExprByScope(cond, "", TagTable.CLIP_UNIFIED, tagValues);
    }

    /**
     * IN_ALL 值间 AND 叶子 → 逐值断言表达式（clip 级 HAVING 单元粒度）：每个值一条行级谓词，
     * 多列范围（未知 / 多范围 tagCode）时逐值 OR 覆盖全部可能列，与 WHERE 预过滤复用同一占位符
     * （值只绑定一次）；其余算子沿用默认单元素行为
     */
    @Override
    protected List<String> buildLeafAssertionExprs(ConditionReqVO cond, List<Object> tagValues) {
        if (cond.getOperator() != ConditionOperatorEnum.IN_ALL) {
            return super.buildLeafAssertionExprs(cond, tagValues);
        }
        List<?> values = requireInAllListValue(cond);
        List<String> columns = resolveColumns(cond.getField(), "", TagTable.CLIP_UNIFIED);
        List<String> exprs = new ArrayList<>();
        for (Object raw : values) {
            Object bound = String.valueOf(raw);
            List<String> colPreds = new ArrayList<>(columns.size());
            for (String column : columns) {
                colPreds.add(buildTypedColumn(column, cond.getValueType())
                        + " = #{query.tagValues[" + tagValues.size() + "]}");
                tagValues.add(bound);
            }
            exprs.add(colPreds.size() == 1 ? colPreds.get(0) : "(" + String.join(" OR ", colPreds) + ")");
        }
        return exprs;
    }

    /**
     * NOT_IN_ALL 的「标签存在」行级表达式：按范围解析到的列逐列 IS NOT NULL，多列 OR
     * （与叶子列解析同源，无值绑定）。用于存在性断言与 WHERE 预过滤
     */
    @Override
    protected String buildLeafPresentExpr(ConditionReqVO cond) {
        List<String> columns = resolveColumns(cond.getField(), "", TagTable.CLIP_UNIFIED);
        if (columns.isEmpty()) {
            return null;
        }
        List<String> parts = new ArrayList<>(columns.size());
        for (String column : columns) {
            parts.add(column + " IS NOT NULL");
        }
        return parts.size() == 1 ? parts.get(0) : "(" + String.join(" OR ", parts) + ")";
    }

    /**
     * scene_tags 在同一 clip 的所有行（自车行与各参与者行）中冗余一致，仅渲染到 scene_tags 列的条件
     * 可从 EGO 行域组提升到外层 WHERE，无需跨行求交。
     */
    @Override
    protected boolean isSceneTagsOnly(ConditionReqVO cond) {
        List<String> columns = resolveColumns(cond.getField(), "", TagTable.CLIP_UNIFIED);
        return columns.size() == 1 && columns.get(0).contains("scene_tags");
    }

    /**
     * stats 模式查询（DWD 模型 v5）：clipIds 已保证交集语义，stats 无需 tag WHERE 条件
     * <p>
     * DWD 扁平列模型下 stats 直接按 tag_code/tag_value 分组统计，
     * 不再依赖 json_extract/explode（旧 DWS JSON 列方案全部作废）。
     *
     * @param groupColumns  与 groupTags 一一对应（DWD 模型统一为 DUAL_COLUMN_SEPARATOR）
     * @param resultSources 打标来源过滤（result_source IN），随 clipIds 人群收窄一并下推到 tag 行；空=不过滤
     */
    public TagSearchQuery convertForStats(List<ConditionGroupReqVO> branches, String groupBy, List<String> groupTags,
                                          List<String> groupColumns, List<String> clipIds, int limit,
                                          DtRange dtRange, List<String> resultSources) {
        requireDt(dtRange);
        // DWD 模型：clipIds 已保证交集语义，stats 不需要 tag WHERE 条件
        return new TagSearchQuery(
                "stats",
                null,       // tagWhereClause — DWD stats 不需要
                null,       // tagValues
                null,       // cursor
                limit,
                0,          // offset
                clipIds,
                groupBy,
                groupTags,
                groupColumns,
                dtRange.dtStart(),
                dtRange.dtEnd(),
                null,       // direction — stats 无游标
                null,       // cursorInclusive
                null, null, // datasetId, versionId
                null, null, // clipPreheatStatusList, gtPreheatStatusList — stats 无 dataset 子查询
                null, null, // onlyVersionIncrement, versionReleaseTime — stats 无 dataset 子查询
                null, null, // clipNoFilter, clipNoExact — stats 不下推 clipNo
                null,       // clipNos
                resultSources
        );
    }

    /**
     * 统计分组列解析（DWD 模式 v5）：
     * <ul>
     *   <li>EGO / TARGET / 未知 → DWD 扁平列标记（tag_code/tag_value），不再区分列</li>
     *   <li>含 FRAME → 空字符串（clip 表无帧级标签数据）</li>
     * </ul>
     */
    public String resolveStatsColumn(String tagCode) {
        EnumSet<TagScope> scopes = tagScopeRegistry.scopeOf(tagCode);
        if (scopes.contains(TagScope.FRAME)) {
            return "";
        }
        // DWD 模型：EGO/TARGET/未知统一用 tag_code/tag_value 扁平列
        return DUAL_COLUMN_SEPARATOR;
    }


    // ==================== 叶子列解析（按范围映射到 scene_tags / extra_tags / frame_tags） ====================

    /**
     * 单条 ConditionReqVO → 按范围解析后的列访问表达式（核心，对应设计文档 2.1）
     * <p>
     * 多列（未知/多范围两列 OR 兜底）时各列独立绑定值，第二列占位符下标从
     * 第一列已占用值之后起算，最后整体 OR 连接。
     */
    private String buildConditionExprByScope(ConditionReqVO cond, String alias,
                                             TagTable table, List<Object> tagValues) {
        String field = cond.getField();
        if (field == null || !FIELD_WHITELIST.matcher(field).matches()) {
            log.warn("Invalid field name '{}', skipping condition", field);
            return null;
        }
        List<String> columns = resolveColumns(field, alias, table);
        if (columns.isEmpty()) {
            // 2.3 约束 1：FRAME 范围条件绝对不能出现在 clip 表 WHERE（恒空漏召），防御性跳过
            log.warn("Condition field '{}' has no renderable column on table {}, skipping (2.3 constraint)", field, table);
            return null;
        }
        List<String> exprs = new ArrayList<>();
        for (String column : columns) {
            String expr = buildColumnExpr(cond, column, tagValues);
            if (expr != null) {
                exprs.add(expr);
            }
        }
        if (exprs.isEmpty()) {
            return null;
        }
        return exprs.size() == 1 ? exprs.get(0) : "(" + String.join(" OR ", exprs) + ")";
    }

    /**
     * 按 tagCode 范围与目标表解析列访问表达式（设计文档 2.1 列渲染映射）：
     * <ul>
     *   <li>clip 表：EGO → scene_tags['c']；TARGET → extra_tags['c']；未知/多范围 {EGO,TARGET} → 两列</li>
     *   <li>frame 表：统一 tags['c']（三种范围同列，R4）</li>
     *   <li>含 FRAME（clip 表）→ 空列表（禁止渲染，2.3 约束 1）</li>
     * </ul>
     *
     * @return 单列时 1 个元素；未知/多范围（EGO+TARGET）时 2 个元素，由调用方 OR 连接
     */
    private List<String> resolveColumns(String field, String alias, TagTable table) {
        if (table == TagTable.FRAME) {
            // frame 表因全量冗余，EGO/TARGET/FRAME 三种范围统一渲染 tags['code']（2.1 / R4）
            return List.of(alias + "tags['" + field + "']");
        }
        if (table == TagTable.CLIP_UNIFIED) {
            // 统一宽表：三列并存，EGO/TARGET/FRAME 按范围各自渲染；多范围相关列全量 OR；
            // 未知 tagCode → 归 scene_tags 单列（行域不明时不加 target_id 谓词，无需两列兜底）
            EnumSet<TagScope> scopes = tagScopeRegistry.scopeOf(field);
            List<String> columns = new ArrayList<>();
            if (scopes.contains(TagScope.EGO)) {
                columns.add(alias + "scene_tags['" + field + "']");
            }
            if (scopes.contains(TagScope.TARGET)) {
                columns.add(alias + "extra_tags['" + field + "']");
            }
            if (scopes.contains(TagScope.FRAME)) {
                columns.add(alias + "frame_tags['" + field + "']");
            }
            return columns.isEmpty() ? List.of(alias + "scene_tags['" + field + "']") : columns;
        }
        EnumSet<TagScope> scopes = tagScopeRegistry.scopeOf(field);
        if (scopes.contains(TagScope.FRAME)) {
            // 含 FRAME 的多范围：形态判定已保证此类条件不会进 clip 表查询（走形态 C），防御性不产出
            return List.of();
        }
        boolean ego = scopes.contains(TagScope.EGO);
        boolean target = scopes.contains(TagScope.TARGET);
        if (ego && target) {
            // 多范围 {EGO, TARGET}（2.9）：两列 OR 一次查询搞定
            return List.of(alias + "scene_tags['" + field + "']", alias + "extra_tags['" + field + "']");
        }
        if (ego) {
            return List.of(alias + "scene_tags['" + field + "']");
        }
        if (target) {
            return List.of(alias + "extra_tags['" + field + "']");
        }
        // 未知 tagCode（2.1 / 2.8）：两列 OR 兜底，覆盖 EGO/TARGET 两种可能
        return List.of(alias + "scene_tags['" + field + "']", alias + "extra_tags['" + field + "']");
    }

    // ==================== 叶子表达式构建（列参数化） =====================

    /**
     * 单条 ConditionReqVO + 单列 → 条件表达式（含 #{} 占位符绑定，从当前 tagValues 尾部起算下标）
     * <ul>
     *   <li>STRING → 等值比较（直接 tags['field'] = value）</li>
     *   <li>INT/NUMBER/BOOLEAN/TIMESTAMP → 按类型 CAST 后比较</li>
     *   <li>valueType 为空 → 原始列表达式（向后兼容）</li>
     *   <li>IN → 显式多值匹配：{@code column IN (#{v1}, #{v2}, …)}，
     *       要求 value 为非空 List（单元素 List 也走 IN 形式，与 EQ 单值 = 语义区分）</li>
     * </ul>
     */
    private String buildColumnExpr(ConditionReqVO cond, String column, List<Object> tagValues) {
        ConditionOperatorEnum operator = cond.getOperator();
        Object value = cond.getValue();
        ConditionValueTypeEnum valueType = cond.getValueType();

        int base = tagValues.size();

        // STRING 数组语义单独处理
        if (valueType == ConditionValueTypeEnum.STRING) {
            return buildStringExpr(cond, column, operator, value, tagValues, base);
        }

        String typedColumn = buildTypedColumn(column, valueType);

        switch (operator) {
            case EQ:
            case CONTAINS:
                return buildInExpr(typedColumn, value, false, tagValues, base);
            case IN:
                return buildExplicitInExpr(typedColumn, value, tagValues, base);
            case IN_ALL:
                return buildInAllOrExpr(cond, typedColumn, value, tagValues, base);
            case NOT_IN:
                return buildInExpr(typedColumn, value, true, tagValues, base);
            case NOT_IN_ALL:
                // 全称否定：叶子只负责渲染正命中谓词（与 IN 同源，多列 OR 由外层拼装），
                // clip 级语义由 HAVING SUM(正命中) = 0 求值
                requireNotInAllListValue(cond);
                return buildExplicitInExpr(typedColumn, value, tagValues, base);
            case EXISTS:
                return column + " IS NOT NULL";
            case GT:
            case GTE:
            case LT:
            case LTE:
                return buildSingleValueExpr(typedColumn, operator, value, tagValues, base);
            case BETWEEN:
                return buildBetweenExpr(cond.getField(), typedColumn, value, tagValues, base);
            case LIKE:
                log.warn("LIKE operator is not supported yet, skipping field '{}'", column);
                return null;
            default:
                log.warn("Unknown operator '{}', skipping field '{}'", operator, column);
                return null;
        }
    }

    /**
     * 按 valueType 生成类型化列访问表达式：
     * INT/NUMBER → CAST(col AS DOUBLE)；BOOLEAN → CAST(... AS BOOLEAN)；
     * TIMESTAMP → CAST(... AS DATETIME)；null → 原始列
     */
    private String buildTypedColumn(String column, ConditionValueTypeEnum valueType) {
        if (valueType == null) {
            return column;
        }
        return switch (valueType) {
            case INT, NUMBER -> "CAST(" + column + " AS DOUBLE)";
            case BOOLEAN -> "CAST(" + column + " AS BOOLEAN)";
            case TIMESTAMP -> "CAST(" + column + " AS DATETIME)";
            case STRING -> column;
        };
    }

    /**
     * STRING 条件表达式：col = value（直接等值比较）
     * 单值 → 单个 =；多值 → OR 连接；NOT_IN → (col IS NULL OR NOT(...))（2.7 问题① NULL 陷阱修复）；
     * IN → 显式多值匹配 col IN (?, ?, …)（要求非空 List）；
     * 比较类算子对字符串无意义，告警后跳过。
     */
    private String buildStringExpr(ConditionReqVO cond, String column, ConditionOperatorEnum operator,
                                   Object value, List<Object> tagValues, int base) {
        switch (operator) {
            case EQ:
            case CONTAINS:
                return buildStringEqualsExpr(column, value, false, tagValues, base);
            case IN:
                return buildExplicitInExpr(column, value, tagValues, base);
            case IN_ALL:
                return buildInAllOrExpr(cond, column, value, tagValues, base);
            case NOT_IN:
                return buildStringEqualsExpr(column, value, true, tagValues, base);
            case NOT_IN_ALL:
                // 全称否定：叶子只负责渲染正命中谓词（与 IN 同源），clip 级由 HAVING SUM(正命中) = 0 求值
                requireNotInAllListValue(cond);
                return buildExplicitInExpr(column, value, tagValues, base);
            case EXISTS:
                return column + " IS NOT NULL";
            case GT:
            case GTE:
            case LT:
            case LTE:
            case BETWEEN:
                log.warn("Operator '{}' is not supported for STRING array tag '{}', skipping", operator, column);
                return null;
            default:
                log.warn("Unknown operator '{}', skipping field '{}'", operator, column);
                return null;
        }
    }

    /**
     * 枚举/字符串值表达式：单值走 =，多值走 IN (…)，negate 时走 (col IS NULL OR col NOT IN (…))
     * （2.7 问题①：否定遇 NULL 须保留该行，「不包含」语义）
     */
    private String buildInExpr(String column, Object value, boolean negate,
                               List<Object> tagValues, int base) {
        List<String> values = flattenValues(value);
        if (values.isEmpty()) {
            return null;
        }

        StringBuilder sb = new StringBuilder(column);
        if (values.size() == 1 && !negate) {
            sb.append(" = #{query.tagValues[").append(base).append("]}");
        } else {
            sb.append(negate ? " NOT IN (" : " IN (");
            for (int i = 0; i < values.size(); i++) {
                if (i > 0) {
                    sb.append(", ");
                }
                sb.append("#{query.tagValues[").append(base + i).append("]}");
            }
            sb.append(")");
        }
        tagValues.addAll(values);
        // 2.7 问题① NULL 陷阱修复：col 为 NULL（该行压根没打这个标签）时 NOT 结果为 NULL 而非 TRUE，
        // 该行会被滤掉，而这正是「不包含」语义要保留的部分
        return negate ? "(" + column + " IS NULL OR " + sb + ")" : sb.toString();
    }

    /**
     * 显式 IN 表达式：{@code column IN (#{v1}, #{v2}, …)}
     * <p>
     * 与 {@link #buildInExpr} 的差异：
     * <ul>
     *   <li>校验：value 必须是<b>非空 List</b>；null / 空 List / 非 List 标量 → 记录告警并返回 null（条件跳过）</li>
     *   <li>渲染：始终输出 {@code IN (…)} 形式，即便列表只有 1 个元素，也不退化为 {@code =}
     *       — 保持 "IN 多值匹配任一" 与 "EQ 单值 = " 的语义区分，避免调用方通过值长度隐式改变算子语义</li>
     * </ul>
     * 存量路径（{@link #buildColumnExpr}）与统一宽表路径共用此叶子渲染。
     */
    private String buildExplicitInExpr(String column, Object value, List<Object> tagValues, int base) {
        if (!(value instanceof List<?> list) || list.isEmpty()) {
            log.warn("IN operator requires non-empty List value, got '{}', skipping column '{}'", value, column);
            return null;
        }
        List<String> values = flattenValues(value);
        if (values.isEmpty()) {
            return null;
        }

        StringBuilder sb = new StringBuilder(column).append(" IN (");
        for (int i = 0; i < values.size(); i++) {
            if (i > 0) {
                sb.append(", ");
            }
            sb.append("#{query.tagValues[").append(base + i).append("]}");
        }
        sb.append(")");
        tagValues.addAll(values);
        return sb.toString();
    }

    /**
     * IN_ALL 行级渲染（值间 OR 预过滤）：fail-closed 校验非空 List 后逐值 {@code col = ?}，
     * 多值 OR 链整体括号。行级路径仅承接单值 List（多值已被路由强制 clip 级走逐值断言），
     * 单值退化为「该值存在」（等价 CONTAINS）；不采用 {@code IN (…)} 形态以保持与 HAVING
     * 逐值断言单元的渲染一致性。值绑定沿用显式 IN 的宽松语义（字符串化）
     */
    private String buildInAllOrExpr(ConditionReqVO cond, String column, Object value,
                                    List<Object> tagValues, int base) {
        List<?> list = requireInAllListValue(cond);
        List<String> parts = new ArrayList<>(list.size());
        for (int i = 0; i < list.size(); i++) {
            parts.add(column + " = #{query.tagValues[" + (base + i) + "]}");
            tagValues.add(String.valueOf(list.get(i)));
        }
        return parts.size() == 1 ? parts.get(0) : "(" + String.join(" OR ", parts) + ")";
    }

    /**
     * STRING 等值比较表达式：col = #{…}
     * 多值 → col = v1 OR col = v2；negate → (col IS NULL OR NOT (...))（2.7 问题① 修复）
     */
    private String buildStringEqualsExpr(String column, Object value, boolean negate,
                                         List<Object> tagValues, int base) {
        List<String> values = flattenValues(value);
        if (values.isEmpty()) {
            return null;
        }

        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < values.size(); i++) {
            if (i > 0) {
                sb.append(" OR ");
            }
            sb.append(column).append(" = #{query.tagValues[").append(base + i).append("]}");
        }
        tagValues.addAll(values);
        // 2.7 问题① NULL 陷阱修复（同 buildInExpr）
        return negate ? "(" + column + " IS NULL OR NOT (" + sb + "))" : sb.toString();
    }


    /**
     * 数值单值表达式：col > / >= / < / <= #{…}
     */
    private String buildSingleValueExpr(String column, ConditionOperatorEnum operator,
                                        Object value, List<Object> tagValues, int base) {
        Double single = toDouble(value);
        if (single == null) {
            return null;
        }
        tagValues.add(single);
        String op = switch (operator) {
            case GT -> ">";
            case GTE -> ">=";
            case LT -> "<";
            case LTE -> "<=";
            default -> "=";
        };
        return column + " " + op + " #{query.tagValues[" + base + "]}";
    }

    /**
     * 数值区间表达式（A+B 方案，设计 §2.1/§5）：委托 {@link ConditionRange} 归一后渲染。
     * <p>
     * 支持边界对象（四种开闭组合）与 {@code [min,max]} 数组别名（等价双闭，向后兼容）；
     * 双闭走 {@code col BETWEEN ? AND ?}（SQL 不变），开闭组合走带括号的行级 AND 复合式
     * （整体括号防与组内 OR 混接时优先级出错）。
     * <p>
     * 归一失败（非法值）→ log.warn + 抛 {@link ConditionValueInvalidException}
     * （fail-closed 保险丝：<b>绝不 return null 静默丢条件</b>——丢条件的后果是结果集偏大
     * 而非报错，排查成本极高；正常流量由引擎入口预检 100% 拦截，此分支仅在调用点绕过预检时兜底）。
     *
     * @param field  标签字段名（定位明细用）
     * @param column 已按类型包装的列表达式（如 CAST(scene_tags['x'] AS DOUBLE)）
     */
    private String buildBetweenExpr(String field, String column, Object value, List<Object> tagValues, int base) {
        try {
            return ConditionRange.parse(value).render(column, tagValues, base);
        } catch (ConditionValueInvalidException e) {
            log.warn("Invalid BETWEEN value for tag '{}' on column '{}': {}", field, column, e.getMessage());
            throw new ConditionValueInvalidException(field + " 的 " + e.getMessage());
        }
    }

    /**
     * 目标表（2.1 列渲染映射）：CLIP → scene_tags/extra_tags；FRAME → 统一 tags；
     * CLIP_UNIFIED → 统一宽表三列并存（scene_tags / extra_tags / frame_tags）
     */
    private enum TagTable {
        // clip 表：按范围渲染 scene_tags / extra_tags 两列
        CLIP,
        // frame 表：统一渲染 tags 一列
        FRAME,
        // clip 统一宽表：scene_tags / extra_tags / frame_tags 三列并存
        CLIP_UNIFIED
    }
}
