package com.deepway.adc.datamini.enums;

/**
 * Tagger 注册状态（设计文档 §4.2）
 * <p>
 * OFFLINE：不参与实时打标与缺口计算（已有缺口冻结，不删除），账本数据全部保留。
 */
public enum TaggerStatusEnum {
    /** 在线：参与实时打标判定 */
    ONLINE,
    /** 离线：停止参与判定，历史保留 */
    OFFLINE
}
