package com.deepway.adc.datamini.service.dto.tagger;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * 判定命中项：clip 应当被该 tagger 以该目标版本打标（缺口写入的输入）
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class RequirementMatchItem {

    private Long taggerId;

    private String taggerCode;

    private String taggerName;

    /** 目标版本 = 当前 ACTIVE 版本（发起时作为声明版本，§6 防线①②） */
    private String targetVersion;
}
