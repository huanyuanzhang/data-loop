package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.enums.TagResultSourceEnum;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;

/**
 * 打标来源（result_source）过滤入参的校验与归一化工具。
 * <p>
 * 非法 code 必须 fail-closed 拒绝（静默返回空结果会误导排查），
 * 引擎与分布统计入口共用同一份判定。
 */
public final class TagResultSourceCodes {

    private TagResultSourceCodes() {
    }

    /**
     * 返回首个非法来源 code（null / 空白 / 不在 {@link TagResultSourceEnum} 中）；全部合法返回 null。
     */
    public static String firstInvalid(List<String> resultSources) {
        if (resultSources == null) {
            return null;
        }
        for (String source : resultSources) {
            if (source == null || source.isBlank()
                    || TagResultSourceEnum.of(source.trim()) == null) {
                return source;
            }
        }
        return null;
    }

    /**
     * trim + 保序去重；null / 空列表返回 null（视为不过滤）。调用前应已通过 {@link #firstInvalid} 校验。
     */
    public static List<String> normalize(List<String> resultSources) {
        if (resultSources == null || resultSources.isEmpty()) {
            return null;
        }
        LinkedHashSet<String> normalized = new LinkedHashSet<>();
        for (String source : resultSources) {
            if (source != null && !source.isBlank()) {
                normalized.add(source.trim());
            }
        }
        return normalized.isEmpty() ? null : new ArrayList<>(normalized);
    }

    /**
     * 是否存在有效来源值（trim 后非空）。
     */
    public static boolean hasAny(List<String> resultSources) {
        if (resultSources == null || resultSources.isEmpty()) {
            return false;
        }
        for (String source : resultSources) {
            if (source != null && !source.isBlank()) {
                return true;
            }
        }
        return false;
    }
}
