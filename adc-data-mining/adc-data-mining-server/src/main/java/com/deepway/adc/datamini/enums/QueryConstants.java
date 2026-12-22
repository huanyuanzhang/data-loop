package com.deepway.adc.datamini.enums;

/**
 * 查询常量
 */
public final class QueryConstants {

    private QueryConstants() {
    }

    /** 默认分页大小 */
    public static final int DEFAULT_PAGE_SIZE = 20;

    /** 默认页码 */
    public static final int DEFAULT_PAGE_NUM = 1;

    /** 默认排序字段 */
    public static final String DEFAULT_SORT_FIELD = "collectTime";

    /** 默认排序方向 */
    public static final String DEFAULT_SORT_DIRECTION = "DESC";

    /** 最大嵌套深度 */
    public static final int MAX_NESTING_DEPTH = 3;

    /** 查询 ID 前缀 */
    public static final String QUERY_ID_PREFIX = "q_";

    /** 请求 ID 前缀 */
    public static final String REQUEST_ID_PREFIX = "req_";

    /** 删除标记：未删除 */
    public static final int DELETED_NO = 0;
}
