package com.deepway.adc.datamini.controller.vo.tag;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 标签树目录下标签分页查询请求 VO。
 */
@Schema(description = "管理后台 - 标签树目录下标签分页查询 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
public class TagTreeTagPageReqVO extends PageParam {

    @Schema(description = "查询范围：CURRENT_CHANGE、ACTIVE、VERSION", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "标签树查询范围不能为空")
    private String scope;

    @Schema(description = "目录编码", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "目录编码不能为空")
    private String categoryCode;

    @Schema(description = "标签编码或名称关键字")
    private String keyword;

    @Schema(description = "标签值类型")
    private String valueType;

    @Schema(description = "标签状态")
    private Integer status;

    @Schema(description = "指定版本编码，scope 为 VERSION 时必填")
    private String tagTreeVersionCode;
}
