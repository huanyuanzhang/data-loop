package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import com.deepway.adc.data.collection.api.tagging.dto.TagCategoryNodeDTO;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.util.List;

/**
 * 计划标签明细 VO，一行等于打标台面板上一个可点击按钮。
 *
 * <p>标签定义相关字段（名称、目录、值类型）由运营端从 mining 标签树取好后随圈选一并提交，
 * collection 侧只做快照落库，不反查 mining。</p>
 */
@Schema(description = "管理后台 - 计划标签明细 VO")
@Data
public class TagPlanItemVO {

    @Schema(description = "标签定义编码", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "标签编码不能为空")
    @Size(max = 64, message = "标签编码不能超过 64 个字符")
    private String tagCode;

    @Schema(description = "标签定义名称快照")
    @Size(max = 128, message = "标签名称不能超过 128 个字符")
    private String tagName;

    @Schema(description = "标签所属目录编码快照，用于面板二级分组")
    @Size(max = 64, message = "目录编码不能超过 64 个字符")
    private String categoryCode;

    @Schema(description = "标签所属目录链快照，从根到叶子 [{categoryCode, categoryName}]，面板据此还原多级目录树", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotEmpty(message = "目录链不能为空")
    private List<TagCategoryNodeDTO> categoryPath;

    @Schema(description = "标签值类型：ENUM / BOOL")
    @Size(max = 16, message = "值类型不能超过 16 个字符")
    private String valueType;

    @Schema(description = "标签值，ENUM 为枚举名称，BOOL 为 true / false", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "标签值不能为空")
    @Size(max = 128, message = "标签值不能超过 128 个字符")
    private String tagValue;

    @Schema(description = "面板内按钮排序号")
    private Integer sortOrder;
}
