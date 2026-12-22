package com.deepway.adc.data.collection.api.tagging.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;

/**
 * 打标台打开作业 Request DTO。选车后按服务端当前业务日期复用或新建作业。
 */
@Schema(description = "打标台 - 打开作业 Request DTO")
@Data
public class TagStationOpenTaskReqDTO {

    @Schema(description = "会话令牌", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "会话令牌不能为空")
    private String stationToken;

    @Schema(description = "选定的车编号，必须在计划白名单内", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "车编号不能为空")
    private String vehicleNo;
}
