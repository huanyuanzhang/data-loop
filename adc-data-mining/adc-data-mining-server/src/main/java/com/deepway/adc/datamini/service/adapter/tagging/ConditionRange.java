package com.deepway.adc.datamini.service.adapter.tagging;

import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionReqVO;
import com.deepway.adc.datamini.enums.ConditionOperatorEnum;
import com.deepway.adc.datamini.enums.ConditionValueTypeEnum;
import com.deepway.adc.datamini.framework.exception.ConditionValueInvalidException;
import lombok.Data;

import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * NUMBER 区间归一层（A+B 方案，设计文档 §4）：把多种 value 写法归一成
 * {@code {min, max, minInclusive, maxInclusive}}，三条渲染路径（存量 tags 列 / 统一宽表 /
 * DWD tag_value_num）共享同一渲染，后端原生支持四种开闭区间组合。
 * <p>
 * 值形态（键集白名单 = {min, max, minInclusive, maxInclusive}）：
 * <ul>
 *   <li>边界对象 {@code {"min":1,"max":10,"minInclusive":?,"maxInclusive":?}}——min/max 必须
 *       同时为<b>有限 JSON number</b>（数字串拒收）；开闭属性缺省 true，仅接受 JSON boolean
 *       （显式 null、字符串 "true" 一律非法，不宽容转型）</li>
 *   <li>{@code [1,10]} 数组——向后兼容别名，等价双闭；长度必须为 2，元素沿用 toDouble 宽松语义
 *       （数字串可解析、非数值非法）</li>
 * </ul>
 * 所有归一路径最终统一过 {@code Double.isFinite}（拒绝 NaN / ±Infinity / 解析溢出如 1e999）。
 * <p>
 * 精度说明：比较走 {@code CAST(col AS DOUBLE)}，边界统一转 double——超过 2^53 的整数或
 * &gt;15~16 位有效数字的边界存在舍入误差；标签值量级内不构成问题，不做额外校验。
 * <p>
 * 非法值一律抛 {@link ConditionValueInvalidException}（message 为定位明细，不含字段名前缀，
 * 由调用方补 {@code field 的 } 前缀）——绝不静默降级（丢条件 / 空桶 / 统计归零）。
 */
@Data
public class ConditionRange {

    /** 边界对象键集白名单：未知键（如 maxInclusve 拼写错误、{"form":1} 整体错位）判非法，不静默降级为双闭 */
    private static final Set<String> ALLOWED_KEYS = Set.of("min", "max", "minInclusive", "maxInclusive");

    private Double min;
    private Double max;
    private boolean minInclusive = true;
    private boolean maxInclusive = true;

    /**
     * 归一化区间值（严格校验，任一规则命中即抛 {@link ConditionValueInvalidException}）：
     * <ul>
     *   <li>{@code min == null} 或 {@code max == null}（缺失/显式 null 的单边对象）→ 非法
     *       （单边应使用 GTE/GT/LTE/LT + 标量）</li>
     *   <li>键集超出白名单 → 非法（防止拼错静默降级为双闭）</li>
     *   <li>开闭属性非 JSON boolean → 非法；键缺省 = true</li>
     *   <li>对象路径 min/max 非 JSON number、数组长度 ≠ 2、非数值 → 非法</li>
     *   <li>NaN / ±Infinity / 解析溢出 → 非法</li>
     *   <li>{@code min > max} → 非法（不自动交换，避免掩盖前端 bug）</li>
     *   <li>{@code min == max} 且任一开边界 → 非法（恒空区间，报错比返回空集更利于排查）</li>
     * </ul>
     *
     * @param value 条件值（JSON 反序列化后的 Map / List）
     * @return 归一化区间
     */
    public static ConditionRange parse(Object value) {
        if (value instanceof Map<?, ?> map) {
            // 键集白名单先行：未知键直接拒绝，不静默当全量、也不静默降级为双闭
            for (Object key : map.keySet()) {
                if (!(key instanceof String str) || !ALLOWED_KEYS.contains(str)) {
                    throw new ConditionValueInvalidException("value 含未知键 " + key);
                }
            }
            Object minRaw = map.get("min");
            Object maxRaw = map.get("max");
            if (minRaw == null || maxRaw == null) {
                throw new ConditionValueInvalidException(
                        "value.min 与 value.max 必须同时为 JSON number（单边区间请使用 GTE/GT/LTE/LT + 标量值）");
            }
            Double min = toBoundary(minRaw, "value.min");
            Double max = toBoundary(maxRaw, "value.max");
            boolean minInclusive = inclusiveFlag(map, "minInclusive");
            boolean maxInclusive = inclusiveFlag(map, "maxInclusive");
            return of(min, max, minInclusive, maxInclusive);
        }
        if (value instanceof List<?> list) {
            if (list.size() != 2) {
                throw new ConditionValueInvalidException(
                        "value 数组长度必须为 2（[min,max]），当前 " + list.size());
            }
            Double min = toLooseDouble(list.get(0), "value[0]");
            Double max = toLooseDouble(list.get(1), "value[1]");
            return of(min, max, true, true);
        }
        throw new ConditionValueInvalidException(
                "value 必须为边界对象 {\"min\":…,\"max\":…,\"minInclusive\":?,\"maxInclusive\":?} 或 [min,max] 数组");
    }

    /**
     * 遍历 tagFilter 校验全部叶子条件的值合法性（引擎入口 / 任务创建预检共用的无副作用入口）。
     * 与 tag-scope 开关无关；返回首个非法定位明细（{@code field 的 …}），null 表示全部通过。
     * <p>
     * 校验范围（设计 §2.2 / §4.1）：
     * <ul>
     *   <li>BETWEEN（STRING 类型除外，其走既有「不支持」告警路径）→ 边界对象 / 数组严格校验</li>
     *   <li>GT/GTE/LT/LTE 且 valueType 为 INT/NUMBER → 边界对象拒绝（比较类算子仅收标量，
     *       避免两套写法漂移）；标量值必须可解析为有限数值</li>
     *   <li>其余算子 / 类型保持既有语义，不在本期收敛</li>
     * </ul>
     */
    public static String validateFilter(List<ConditionGroupReqVO> tagFilter) {
        if (tagFilter == null || tagFilter.isEmpty()) {
            return null;
        }
        for (ConditionGroupReqVO group : tagFilter) {
            String detail = validateGroup(group);
            if (detail != null) {
                return detail;
            }
        }
        return null;
    }

    private static String validateGroup(ConditionGroupReqVO group) {
        if (group == null) {
            return null;
        }
        if (group.getConditions() != null) {
            for (ConditionReqVO cond : group.getConditions()) {
                String detail = validateLeaf(cond);
                if (detail != null) {
                    return detail;
                }
            }
        }
        if (group.getChildren() != null) {
            for (ConditionGroupReqVO child : group.getChildren()) {
                String detail = validateGroup(child);
                if (detail != null) {
                    return detail;
                }
            }
        }
        return null;
    }

    private static String validateLeaf(ConditionReqVO cond) {
        if (cond == null || cond.getOperator() == null) {
            return null;
        }
        ConditionOperatorEnum operator = cond.getOperator();
        String locate = cond.getField() == null ? "" : cond.getField() + " 的 ";
        if (operator == ConditionOperatorEnum.BETWEEN) {
            if (cond.getValueType() == ConditionValueTypeEnum.STRING) {
                // STRING 的 BETWEEN 走既有「不支持算子」告警路径（语义漂移收敛不混做，§9.2）
                return null;
            }
            try {
                parse(cond.getValue());
                return null;
            } catch (ConditionValueInvalidException e) {
                return locate + e.getMessage();
            }
        }
        if (operator == ConditionOperatorEnum.GT || operator == ConditionOperatorEnum.GTE
                || operator == ConditionOperatorEnum.LT || operator == ConditionOperatorEnum.LTE) {
            if (cond.getValueType() != ConditionValueTypeEnum.INT
                    && cond.getValueType() != ConditionValueTypeEnum.NUMBER) {
                // 非数值比较（STRING/BOOLEAN/TIMESTAMP/未标注）保持既有语义，不在本期
                return null;
            }
            if (cond.getValue() instanceof Map) {
                return locate + "value 不能为边界对象（比较类算子仅收标量值，双边区间请用 BETWEEN）";
            }
            try {
                parseScalar(cond.getValue());
                return null;
            } catch (ConditionValueInvalidException e) {
                return locate + e.getMessage();
            }
        }
        return null;
    }

    /**
     * 渲染区间谓词：双闭走 {@code col BETWEEN ? AND ?}（SQL 不变）；其余三种开闭组合渲染为
     * 带括号的行级 AND 复合式（{@code (col >= ? AND col < ?)}，整体括号防与组内 OR 混接时优先级出错）。
     * 两个边界值追加到 tagValues，占位符下标从 base 起算——占位符下标与 tagValues 追加顺序、
     * 数量严格一致（核心不变量）。
     *
     * @param column    已按类型包装的列表达式（如 CAST(scene_tags['x'] AS DOUBLE)）
     * @param tagValues 值收集列表
     * @param base      起始占位符下标
     * @return SQL 谓词片段
     */
    public String render(String column, List<Object> tagValues, int base) {
        tagValues.add(min);
        tagValues.add(max);
        if (minInclusive && maxInclusive) {
            return column + " BETWEEN #{query.tagValues[" + base + "]} AND #{query.tagValues[" + (base + 1) + "]}";
        }
        return "(" + column + " " + (minInclusive ? ">=" : ">") + " #{query.tagValues[" + base + "]}"
                + " AND " + column + " " + (maxInclusive ? "<=" : "<") + " #{query.tagValues[" + (base + 1) + "]})";
    }

    private static ConditionRange of(Double min, Double max, boolean minInclusive, boolean maxInclusive) {
        if (min > max) {
            throw new ConditionValueInvalidException(
                    "value.min(" + formatBoundary(min) + ") 不能大于 value.max(" + formatBoundary(max) + ")");
        }
        if (min.equals(max) && (!minInclusive || !maxInclusive)) {
            throw new ConditionValueInvalidException(
                    "value.min 与 value.max 相等（" + formatBoundary(min) + "）且存在开边界，区间恒空");
        }
        ConditionRange range = new ConditionRange();
        range.setMin(min);
        range.setMax(max);
        range.setMinInclusive(minInclusive);
        range.setMaxInclusive(maxInclusive);
        return range;
    }

    /** 对象路径：仅接受 JSON number（数字串拒收），归一后统一过 Double.isFinite */
    private static Double toBoundary(Object raw, String label) {
        if (!(raw instanceof Number number)) {
            throw new ConditionValueInvalidException(label + " 必须为 JSON number（数字串不接受）");
        }
        double value = number.doubleValue();
        if (!Double.isFinite(value)) {
            throw new ConditionValueInvalidException(label + " 不是有限数值（NaN/Infinity 不允许）");
        }
        return value;
    }

    /** 数组别名路径：沿用 toDouble 宽松语义（数字串可解析、非数值仍非法），归一后统一过 Double.isFinite */
    private static Double toLooseDouble(Object raw, String label) {
        Double value = null;
        if (raw instanceof Number number) {
            value = number.doubleValue();
        } else if (raw != null) {
            try {
                value = Double.parseDouble(String.valueOf(raw));
            } catch (NumberFormatException ignored) {
                // 非数值 → 下方的统一拒绝分支
            }
        }
        if (value == null || !Double.isFinite(value)) {
            throw new ConditionValueInvalidException(label + " 不是有限数值（NaN/Infinity 不允许）");
        }
        return value;
    }

    /** 单边标量（GTE/GT/LTE/LT）宽松解析：数字串可解析、非数值/NaN/Infinity 非法 */
    private static void parseScalar(Object value) {
        if (value == null) {
            throw new ConditionValueInvalidException("value 不是有限数值（非数值/NaN/Infinity 不允许）");
        }
        toLooseDouble(value, "value");
    }

    /** 开闭属性：键缺省 = true（闭区间为默认）；显式 null、字符串 "true" 等一律判非法，不宽容转型 */
    private static boolean inclusiveFlag(Map<?, ?> map, String key) {
        if (!map.containsKey(key)) {
            return true;
        }
        Object raw = map.get(key);
        if (raw instanceof Boolean flag) {
            return flag;
        }
        throw new ConditionValueInvalidException(
                "value." + key + " 必须为 JSON boolean（true/false），当前 " + describe(raw));
    }

    /** 数值展示：整数值去 .0 尾巴（与设计示例 value.min(10) 对齐） */
    private static String formatBoundary(double value) {
        if (value == Math.rint(value) && Math.abs(value) < 1e15) {
            return String.valueOf((long) value);
        }
        return String.valueOf(value);
    }

    private static String describe(Object raw) {
        return raw == null ? "null" : "[" + raw.getClass().getSimpleName() + "] " + raw;
    }
}
