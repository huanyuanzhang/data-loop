package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * 标签定义新增或修改请求 VO。
 */
@Schema(description = "管理后台 - 标签定义新增/修改 Request VO")
@Data
public class TagDefinitionSaveReqVO {

    @Schema(description = "保存模式：CREATE-新增，UPDATE-修改", requiredMode = Schema.RequiredMode.REQUIRED, example = "CREATE")
    @NotBlank(message = "保存模式不能为空")
    private String saveMode;

    @Schema(description = "全局唯一的标签编码。")
    @NotBlank(message = "标签编码不能为空")
    @Pattern(regexp = "^tag_[a-z0-9_]+$", message = "标签编码必须以 tag_ 开头，且只能包含小写字母、数字和下划线")
    @Size(max = 64, message = "标签编码不能超过 64 个字符")
    private String tagCode;

    @Schema(description = "标签名称。")
    @NotBlank(message = "标签名称不能为空")
    @Size(max = 32, message = "标签名称不能超过 32 个字符")
    private String tagName;

    @Schema(description = "标签直接所属的目录编码。")
    @NotBlank(message = "所属目录编码不能为空")
    private String categoryCode;

    @Schema(description = "标签值类型。")
    @NotBlank(message = "标签值类型不能为空")
    private String valueType;

    @Schema(description = "标签值配置 JSON；ENUM 为名称字符串数组，NUMBER 可为 min/max 对象")
    private String valueConfig;

    @Schema(description = "标签值单位。")
    @Size(max = 32, message = "标签值单位不能超过 32 个字符")
    private String valueUnit;

    @Schema(description = "标签用途说明。")
    private String description;

    @Schema(description = "标签启用状态。")
    private Integer status;
}
