package com.deepway.adc.system.controller.open.vo.servicegroup;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Schema(description = "管理后台 - 开放平台服务组创建/修改 Request VO")
@Data
public class ServiceGroupSaveReqVO {

    @Schema(description = "主键，修改时必填")
    private Long id;

    @Schema(description = "服务组名称", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "服务组名称不能为空")
    @Size(max = 128, message = "服务组名称长度不能超过128")
    private String name;

    @Schema(description = "描述")
    @Size(max = 512, message = "描述长度不能超过512")
    private String description;

}
