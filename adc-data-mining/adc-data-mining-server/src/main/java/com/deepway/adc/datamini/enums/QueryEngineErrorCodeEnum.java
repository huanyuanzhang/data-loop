package com.deepway.adc.datamini.enums;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.Arrays;
import java.util.Optional;

/**
 * 查询引擎错误码与错误串前缀。
 * <p>
 * 引擎内部用「错误串」在 adapter → executor → engine 之间传递失败原因，形如 {@code 前缀:细节}
 * （如 {@code source_timeout:metadata}）；出响应时错误串映射为 errorCode，细节部分作为 message。
 * 形态拒绝与区间值非法（20004/20005/20006）的错误串直接以错误码开头，冒号后即产品文案。
 * <p>
 * 10007 是兜底码：dt 缺失（确定性，重试也不会变好）与引擎未知错误（可重试）共用同一码值，
 * 判重试必须走 {@link #isDeterministic}（按 message 前缀区分），不能只看错误码。
 */
@Getter
@AllArgsConstructor
public enum QueryEngineErrorCodeEnum {

    /** 数据源查询超时（可重试）。 */
    SOURCE_TIMEOUT("10003", "source_timeout", "数据源查询超时"),

    /** 全部数据源均不可用（可重试）。 */
    ALL_SOURCES_UNAVAILABLE("10004", "all_sources_unavailable", "全部数据源不可用"),

    /** 单个数据源不可用（可重试）。 */
    SOURCE_UNAVAILABLE("10005", "source_unavailable", "数据源不可用"),

    /** 数据源熔断已打开，本次未发起调用（可重试）。 */
    SOURCE_CIRCUIT_OPEN("10006", "source_circuit_open", "数据源熔断开启"),

    /** 缺少采集时间范围（collectTime），无法派生 dt 分区（确定性，R1）。 */
    DT_MISSING("10007", "missing_collect_time", "缺少采集时间范围，无法派生 dt 分区"),

    /** OR 组内目标物/帧级否定条件，集合差无法表达 A OR NOT B（确定性，2.7 / 2.9）。 */
    FORM_REJECTED_OR_NEGATION("20004", "20004", "标签条件形态拒绝：OR 组内目标物或帧级否定"),

    /** 条件仅能在帧级数据上求值，frame-driven-enabled 关闭时拒绝（确定性，2.9）。 */
    FORM_REJECTED_FRAME_DRIVEN("20005", "20005", "标签条件形态拒绝：仅能在帧级数据上求值"),

    /**
     * 标签条件区间值非法（确定性，NUMBER 区间 A+B 方案）：边界对象/数组校验失败、
     * 比较类算子配边界对象等。用 {@link #error(String)} 携带定位明细产出 {@code 20006:detail}。
     */
    CONDITION_RANGE_INVALID("20006", "20006", "标签条件区间值非法"),

    /**
     * OR 条件块内包含分属自车行/参与者行（跨行域）的条件（确定性，组间 OR 组合语义）：
     * 行级 OR 无法正确表达跨行域块组合，Phase 1（cross-domain-or-enabled=false）拒绝，
     * 放开后由块级布尔编译器以 UNION 表达；同时承载 joiner 协议拒绝
     * （joiner 仅顶层组有效，嵌套子组不允许设置），文案区分。
     */
    FORM_REJECTED_CROSS_DOMAIN_OR("20007", "20007", "标签条件形态拒绝：OR 条件块跨行域"),

    /**
     * 打标来源过滤非法（确定性）：resultSources 含 null / 空白 / 不在 TagResultSourceEnum
     * 中的 code。fail-closed 拒绝，避免静默返回空结果误导排查。
     */
    RESULT_SOURCE_INVALID("20008", "20008", "打标来源非法");

    private final String value;
    private final String errorPrefix;
    private final String description;

    /**
     * 按错误串前缀匹配枚举项；声明顺序即匹配优先级。
     *
     * @param error 引擎内部错误串
     * @return 命中的枚举项，未命中任何前缀时为空
     */
    public static Optional<QueryEngineErrorCodeEnum> matchError(String error) {
        return Arrays.stream(values()).filter(item -> error.startsWith(item.getErrorPrefix())).findFirst();
    }

    /**
     * 错误串 → 对外错误码。未命中任何前缀时与 dt 缺失共用 10007 兜底码。
     *
     * @param error 引擎内部错误串
     * @return 对外错误码
     */
    public static String resolveCode(String error) {
        return matchError(error).map(QueryEngineErrorCodeEnum::getValue).orElse(DT_MISSING.getValue());
    }

    /**
     * 是否为确定性错误（重试也不会变好）：形态拒绝（20004/20005）与区间值非法（20006）、
     * 跨行域 OR / joiner 协议拒绝（20007）恒为确定性；
     * 10007 仅 dt 缺失前缀为确定性，其余未知错误归可重试。
     *
     * @param code    对外错误码
     * @param message 对外错误文案，dt 缺失时仍带 {@code missing_collect_time} 前缀
     * @return true = 确定性错误，直接置 FAILED 不重试
     */
    public static boolean isDeterministic(String code, String message) {
        if (FORM_REJECTED_OR_NEGATION.getValue().equals(code)
                || FORM_REJECTED_FRAME_DRIVEN.getValue().equals(code)
                || CONDITION_RANGE_INVALID.getValue().equals(code)
                || FORM_REJECTED_CROSS_DOMAIN_OR.getValue().equals(code)
                || RESULT_SOURCE_INVALID.getValue().equals(code)) {
            return true;
        }
        return DT_MISSING.getValue().equals(code) && message != null && message.startsWith(DT_MISSING.getErrorPrefix());
    }

    /**
     * 错误串是否为「本前缀:细节」形态。
     *
     * @param error 引擎内部错误串
     * @return true = 带细节，可用 {@link #detail} 剥离
     */
    public boolean hasDetail(String error) {
        return error.startsWith(getErrorPrefix() + ":");
    }

    /**
     * 剥掉「本前缀:」取细节；错误串不以该前缀开头时原样返回。
     *
     * @param error 引擎内部错误串
     * @return 细节部分（数据源名 / 产品文案）
     */
    public String detail(String error) {
        return hasDetail(error) ? error.substring(getErrorPrefix().length() + 1) : error;
    }

    /**
     * 拼装「本前缀:细节」错误串，供 adapter / executor 发射错误时使用，
     * 与 {@link #detail} 共用同一前缀来源，避免两端字面量各写一份。
     *
     * @param detail 细节（数据源名 / 产品文案）
     * @return 引擎内部错误串
     */
    public String error(String detail) {
        return getErrorPrefix() + ":" + detail;
    }
}
