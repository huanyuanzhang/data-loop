package com.deepway.adc.datamini.service.dto.tagger;

import lombok.Data;

/**
 * 回调到达记录窗口失败聚合行（失败监控告警数据口径，设计文档 doc/tagger-error-notice-design.md）：
 * 按 (error_code, tagger) 分组的窗口内失败统计。
 */
@Data
public class TaggerCallbackFailStatBO {

    /** 失败原因归一分类（resolveErrorCode 口径；平台未知取值归 OTHER） */
    private String errorCode;

    /** 已登记 tagger 的 ID；未登记为 NULL */
    private Long taggerId;

    /** tagger 编码（记录行原样，未登记也有值；'' = 无 results 无 inputs 的兜底哨兵行） */
    private String taggerCode;

    /** 该组失败结果行数 */
    private long failCnt;

    /** 该组涉及 clip 数（组内去重） */
    private long clipCnt;
}
