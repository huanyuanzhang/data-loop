package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 车辆候选 Response VO。
 */
@Schema(description = "管理后台 - 车辆候选 Response VO")
@Data
public class TagVehicleRespVO {

    @Schema(description = "车辆ID")
    private Long id;

    @Schema(description = "车编号")
    private String vehicleNo;

    @Schema(description = "备注")
    private String remark;

    @Schema(description = "创建时间")
    private LocalDateTime createTime;
}
