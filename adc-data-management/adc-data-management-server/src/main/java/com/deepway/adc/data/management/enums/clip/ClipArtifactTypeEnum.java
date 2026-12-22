package com.deepway.adc.data.management.enums.clip;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * Clip产物类型枚举
 */
@Getter
@AllArgsConstructor
public enum ClipArtifactTypeEnum {

    RAW_SEGMENT("clip.raw_segment", "原始切片片段"),
    MCAP("clip.mcap", "MCAP格式片段"),
    CALIB("clip.calib", "标定数据"),
    GT("gt", "GT标注产物");

    private final String type;

    private final String desc;

}
