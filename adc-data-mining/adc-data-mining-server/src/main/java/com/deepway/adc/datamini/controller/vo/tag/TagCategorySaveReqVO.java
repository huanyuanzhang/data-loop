package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * 标签目录新增或修改请求 VO。
 */
@Schema(description = "管理后台 - 标签目录新增/修改 Request VO")
@Data
public class TagCategorySaveReqVO {

    @Schema(description = "保存模式：CREATE-新增，UPDATE-修改", requiredMode = Schema.RequiredMode.REQUIRED, example = "CREATE")
    @NotBlank(message = "保存模式不能为空")
    private String saveMode;

    @Schema(description = "父目录编码，根目录不传或传空字符串", example = "cate_road")
    @Pattern(regexp = "^$|^cate_[a-z0-9_]+$", message = "父目录编码必须以 cate_ 开头，且只能包含小写字母、数字和下划线")
    @Size(max = 64, message = "父目录编码不能超过 64 个字符")
    private String parentCategoryCode;

    @Schema(description = "目录编码", requiredMode = Schema.RequiredMode.REQUIRED, example = "cate_road")
    @NotBlank(message = "目录编码不能为空")
    @Pattern(regexp = "^cate_[a-z0-9_]+$", message = "目录编码必须以 cate_ 开头，且只能包含小写字母、数字和下划线")
    @Size(max = 64, message = "目录编码不能超过 64 个字符")
    private String categoryCode;

    @Schema(description = "目录名称", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "目录名称不能为空")
    @Size(max = 128, message = "目录名称不能超过 128 个字符")
    private String categoryName;

    @Schema(description = "排序号", example = "1")
    private Integer sortOrder;

    @Schema(description = "目录描述")
    private String description;
}
