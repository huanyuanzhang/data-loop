package com.deepway.adc.system.controller.open.vo.servicegroup;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

@Schema(description = "管理后台 - 开放平台服务组 Response VO")
@Data
public class ServiceGroupRespVO {

    @Schema(description = "主键")
    private Long id;

    @Schema(description = "服务组名称")
    private String name;

    @Schema(description = "描述")
    private String description;

    @Schema(description = "启用状态：1=启用，2=禁用")
    private Integer enabledStatus;

    @Schema(description = "创建人")
    private String creator;

    @Schema(description = "创建时间")
    private LocalDateTime createTime;

    @Schema(description = "更新人")
    private String updater;

    @Schema(description = "更新时间")
    private LocalDateTime updateTime;

}
