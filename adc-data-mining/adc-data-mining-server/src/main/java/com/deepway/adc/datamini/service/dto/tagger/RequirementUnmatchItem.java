package com.deepway.adc.datamini.service.dto.tagger;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * 判定未命中项（可观测：单 clip 判定接口返回给前端解释"为什么不打标"）
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class RequirementUnmatchItem {

    /** 未命中原因：来源类型不匹配（或未配置该来源的启用规则） */
    public static final String REASON_SCOPE_NOT_MATCHED = "SCOPE_NOT_MATCHED";
    /** 未命中原因：clip 创建时间在适用时间窗之外 */
    public static final String REASON_TIME_WINDOW_OUT = "TIME_WINDOW_OUT";
    /** 未命中原因：tagger 无 ACTIVE 版本（未激活或已全部废弃） */
    public static final String REASON_NO_ACTIVE_VERSION = "NO_ACTIVE_VERSION";

    private Long taggerId;

    private String taggerCode;

    private String taggerName;

    private String reason;
}
