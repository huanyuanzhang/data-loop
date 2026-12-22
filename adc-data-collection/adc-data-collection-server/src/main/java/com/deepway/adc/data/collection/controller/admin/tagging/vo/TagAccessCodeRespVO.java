package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 人员访问码 Response VO。
 */
@Schema(description = "管理后台 - 人员访问码 Response VO")
@Data
public class TagAccessCodeRespVO {

    @Schema(description = "访问码ID")
    private Long id;

    @Schema(description = "访问码明文")
    private String accessCode;

    @Schema(description = "打标人员姓名")
    private String tagger;

    @Schema(description = "过期时间")
    private LocalDateTime expireTime;

    @Schema(description = "码状态：1生效中，2已过期，3已停用")
    private Integer codeStatus;

    @Schema(description = "最近一次成功登录时间")
    private LocalDateTime lastUsedTime;

    @Schema(description = "备注")
    private String remark;

    @Schema(description = "创建时间")
    private LocalDateTime createTime;
}
