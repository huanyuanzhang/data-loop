package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * 车辆候选新增 Request VO。车辆池是运营创建计划时的可选来源，不是权威主数据。
 */
@Schema(description = "管理后台 - 车辆候选新增 Request VO")
@Data
public class TagVehicleSaveReqVO {

    @Schema(description = "车编号，如 E2521_2286，全表唯一", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "车编号不能为空")
    @Size(max = 64, message = "车编号不能超过 64 个字符")
    private String vehicleNo;

    @Schema(description = "备注，可填车型、所属区域等")
    @Size(max = 512, message = "备注不能超过 512 个字符")
    private String remark;
}
