package com.deepway.adc.datamini.service.support;

/**
 * 登记表一行的身份：标签编码 + 选项值。
 *
 * <p>{@code tagValue} 为空串表示标签级哨兵行——「这个标签打过标」，与值类型无关；
 * 非空表示 ENUM 的某个具体选项被打过标。</p>
 */
public record TagUsageKey(String tagCode, String tagValue) {

    /**
     * 标签级哨兵行的 tag_value 取值。用空串而不是 NULL，因为 PostgreSQL 的唯一索引不约束 NULL，
     * 用 NULL 就挡不住同一个标签被反复插入哨兵行。
     */
    public static final String SENTINEL_TAG_VALUE = "";

    public static TagUsageKey ofTag(String tagCode) {
        return new TagUsageKey(tagCode, SENTINEL_TAG_VALUE);
    }

    public static TagUsageKey ofValue(String tagCode, String tagValue) {
        return new TagUsageKey(tagCode, tagValue);
    }
}
