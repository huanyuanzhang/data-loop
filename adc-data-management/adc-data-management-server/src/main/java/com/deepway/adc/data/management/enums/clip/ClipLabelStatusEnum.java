package com.deepway.adc.data.management.enums.clip;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.Arrays;

/**
 * Clip 标注状态枚举
 */
@Getter
@AllArgsConstructor
public enum ClipLabelStatusEnum {

    LABELING(1, "标注中"),
    ACCEPTED(2, "已验收");

    private final Integer status;

    private final String desc;

    public static boolean isValid(Integer status) {
        return status != null && Arrays.stream(values()).anyMatch(e -> e.status.equals(status));
    }

}
