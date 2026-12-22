package com.deepway.adc.datamini.service.dto.tagger;

import lombok.Data;

/**
 * 回调到达记录窗口失败详情示例行（失败监控告警数据口径，设计文档 doc/tagger-error-notice-design.md）：
 * 每个 (tagger, error_code) 组取最近的最多 N 条去重 error_message，供告警快速确认具体失败内容。
 */
@Data
public class TaggerCallbackFailSampleBO {

    /** tagger 编码（记录行原样；'' = 无 results 无 inputs 的兜底哨兵行，与聚合行口径一致） */
    private String taggerCode;

    /** 失败原因归一分类（resolveErrorCode 口径） */
    private String errorCode;

    /** 失败详情原文（到达时已截断 1024 留证；告警展示再截断 100） */
    private String errorMessage;
}