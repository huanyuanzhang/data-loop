package com.deepway.adc.data.collection.enums.tagging;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 打标记录录入方式。
 */
@Getter
@AllArgsConstructor
public enum TagInputModeEnum {

    /** 实时打点，时间由服务端盖章。 */
    REALTIME(1, "实时打点"),
    /** 手工补录，显式指定起止。 */
    MANUAL(2, "手工补录");

    private final Integer code;
    private final String name;
}
