package com.deepway.adc.data.management.enums.clip;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 产物血缘关系类型枚举
 */
@Getter
@AllArgsConstructor
public enum ArtifactLineageRelationEnum {

    DERIVED_FROM("DERIVED_FROM", "派生自"),
    VERSION_OF("VERSION_OF", "版本于");

    private final String relation;

    private final String desc;

}
