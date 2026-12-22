package com.deepway.adc.datamini.framework.util;

import com.deepway.adc.datamini.enums.QueryConstants;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.UUID;

/**
 * 查询 ID 生成器
 */
public final class QueryIdGenerator {

    private static final DateTimeFormatter DATE_FMT = DateTimeFormatter.ofPattern("yyyyMMdd");

    private QueryIdGenerator() {
    }

    /**
     * 生成查询 ID，格式：q_yyyyMMdd_{shortUuid}
     */
    public static String generateQueryId() {
        String datePart = LocalDate.now().format(DATE_FMT);
        String uuidPart = UUID.randomUUID().toString().replace("-", "").substring(0, 8);
        return QueryConstants.QUERY_ID_PREFIX + datePart + "_" + uuidPart;
    }

    /**
     * 生成请求 ID，格式：req_{shortUuid}
     */
    public static String generateRequestId() {
        String uuidPart = UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        return QueryConstants.REQUEST_ID_PREFIX + uuidPart;
    }
}
