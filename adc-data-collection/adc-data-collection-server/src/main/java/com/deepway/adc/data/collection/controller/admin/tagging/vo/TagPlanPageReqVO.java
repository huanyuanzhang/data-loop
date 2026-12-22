package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 打标计划分页 Request VO。
 */
@Schema(description = "管理后台 - 打标计划分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
public class TagPlanPageReqVO extends PageParam {

    @Schema(description = "计划名称，模糊")
    private String planName;

    @Schema(description = "计划状态：2进行中，5已关闭")
    private Integer planStatus;

    @Schema(description = "计划号，精确")
    private String planNo;
}
