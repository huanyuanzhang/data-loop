package com.deepway.adc.datamini.enums;

/**
 * Clip 查询来源
 * <p>
 * 决定最终组装 Clip 详情时是否需要拉取标签信息：数据集与检索导出链路不消费标签，
 * 可跳过标签查询；挖掘检索需要返回完整标签信息。
 */
public enum ClipQuerySourceEnum {

    /** 挖掘检索 */
    MINING_SEARCH,

    /** 数据集 */
    DATASET,

    /** 检索导出 */
    EXPORT;

    /**
     * 是否需要返回标签信息：未传来源按挖掘检索处理，保持既有调用方行为不变。
     */
    public static boolean needTagInfo(ClipQuerySourceEnum source) {
        return source == null || source == MINING_SEARCH;
    }
}
