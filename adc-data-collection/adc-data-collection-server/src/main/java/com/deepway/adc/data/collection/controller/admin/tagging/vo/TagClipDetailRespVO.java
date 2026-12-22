package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.time.LocalDateTime;
import java.util.List;

/**
 * CLIP 台账详情 Response VO。
 */
@Schema(description = "管理后台 - CLIP 台账详情 Response VO")
@Data
@EqualsAndHashCode(callSuper = true)
public class TagClipDetailRespVO extends TagClipRespVO {

    @Schema(description = "上游标准化回调消息体 JSON")
    private String msgBody;

    @Schema(description = "最后更新时间")
    private LocalDateTime updateTime;

    @Schema(description = "接收延迟毫秒数")
    private Long receiveDelayMs;

    @Schema(description = "最近一次匹配时间所在季度的标签结果")
    private List<TagClipResultRespVO> results;
}
