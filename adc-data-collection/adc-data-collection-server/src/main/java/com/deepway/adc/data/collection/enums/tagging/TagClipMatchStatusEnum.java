package com.deepway.adc.data.collection.enums.tagging;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * CLIP 台账匹配状态。
 */
@Getter
@AllArgsConstructor
public enum TagClipMatchStatusEnum {

    /** 待匹配，尚未计算。 */
    PENDING(1, "待匹配"),
    /** 已匹配有结果，match_tag_count > 0。 */
    MATCHED(2, "已匹配有结果"),
    /** 已匹配无命中，match_tag_count = 0。 */
    NO_HIT(3, "已匹配无命中"),
    /** 匹配失败，match_error 记录原因。 */
    FAILED(4, "匹配失败");

    private final Integer code;
    private final String name;
}
