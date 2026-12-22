package com.deepway.adc.datamini.service.dto.query;

import java.util.List;

/** 单源查询结果 */
public record SourceQueryResult(
        List<String> clipIds,
        long hitCount,
        long totalCount,
        long costMs,
        boolean isTimeout,
        String errorMsg
) {
    public static SourceQueryResult empty(long costMs) {
        return new SourceQueryResult(List.of(), 0, 0, costMs, false, null);
    }

    public static SourceQueryResult timeout(long costMs, String errorMsg) {
        return new SourceQueryResult(List.of(), 0, 0, costMs, true, errorMsg);
    }

    public static SourceQueryResult error(long costMs, String errorMsg) {
        return new SourceQueryResult(List.of(), 0, 0, costMs, false, errorMsg);
    }
}
