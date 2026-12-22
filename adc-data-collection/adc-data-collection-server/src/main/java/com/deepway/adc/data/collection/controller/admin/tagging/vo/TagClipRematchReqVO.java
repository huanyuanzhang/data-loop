package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.util.List;

/**
 * CLIP 手动重匹配 Request VO。按台账ID批量触发「先删后写」重匹配。
 */
@Schema(description = "管理后台 - CLIP 手动重匹配 Request VO")
@Data
public class TagClipRematchReqVO {

    @Schema(description = "CLIP 台账ID集合", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotEmpty(message = "台账ID不能为空")
    @Size(max = 200, message = "单次重匹配不能超过 200 条")
    private List<@NotNull(message = "台账ID不能为空") Long> ids;

    @Schema(description = "重匹配原因，为空时默认取「当前操作人登录用户名 + 重算」", requiredMode = Schema.RequiredMode.NOT_REQUIRED)
    @Size(max = 256, message = "重匹配原因不能超过 256 个字符")
    private String reason;
}
