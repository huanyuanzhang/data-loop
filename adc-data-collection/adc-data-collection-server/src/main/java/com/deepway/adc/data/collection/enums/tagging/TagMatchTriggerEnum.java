package com.deepway.adc.data.collection.enums.tagging;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * CLIP 匹配触发类型，写入 infra_tag_result.source_ext.matchTrigger。仅两个取值，无补偿触发。
 */
@Getter
@AllArgsConstructor
public enum TagMatchTriggerEnum {

    /** CLIP 新消息到来触发。 */
    CLIP_ARRIVED("CLIP_ARRIVED", "CLIP新消息"),
    /** 运营按 CLIP ID 重新匹配触发。 */
    MANUAL_REMATCH("MANUAL_REMATCH", "手动重匹配");

    private final String code;
    private final String name;
}
