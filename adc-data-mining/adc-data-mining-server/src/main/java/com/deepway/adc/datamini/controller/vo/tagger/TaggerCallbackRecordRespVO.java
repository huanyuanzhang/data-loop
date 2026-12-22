package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 回调到达记录响应（失败记录查询行）
 */
@Data
@Schema(description = "回调到达记录响应")
public class TaggerCallbackRecordRespVO {

    @Schema(description = "记录自增主键", example = "1")
    private Long id;

    @Schema(description = "流水线 ID")
    private String pipelineId;

    @Schema(description = "平台 run 实例 ID")
    private String pipelineRunId;

    @Schema(description = "clip 业务编号")
    private String clipNo;

    @Schema(description = "tagger 编码（无 results 无 inputs 的 item 级失败为 ''）")
    private String taggerCode;

    @Schema(description = "已登记 tagger 的 ID；未登记为 NULL")
    private Long taggerId;

    @Schema(description = "平台原始 status 原样")
    private String resultStatus;

    @Schema(description = "归一执行状态：SUCCESS / FAILED")
    private String execStatus;

    @Schema(description = "失败原因归一分类；成功为 NULL")
    private String errorCode;

    @Schema(description = "失败详情原文（截断 1024）")
    private String errorMessage;

    @Schema(description = "实际运行版本原样")
    private String actualVersion;

    @Schema(description = "到达记录时间")
    private LocalDateTime createdAt;
}
