package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * 标签目录启用状态修改请求 VO。
 */
@Schema(description = "管理后台 - 标签目录状态修改 Request VO")
@Data
public class TagCategoryStatusReqVO {

    @Schema(description = "待修改状态的目录编码。")
    @NotBlank(message = "目录编码不能为空")
    @Pattern(regexp = "^cate_[a-z0-9_]+$", message = "目录编码必须以 cate_ 开头，且只能包含小写字母、数字和下划线")
    @Size(max = 64, message = "目录编码不能超过 64 个字符")
    private String categoryCode;

    @Schema(description = "目录启用状态。")
    @NotNull(message = "状态不能为空")
    private Integer status;
}
