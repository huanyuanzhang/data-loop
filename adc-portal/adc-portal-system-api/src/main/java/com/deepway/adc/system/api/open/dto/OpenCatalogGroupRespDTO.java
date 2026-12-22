package com.deepway.adc.system.api.open.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

@Schema(name = "RPC 服务 - 开放平台公开目录服务组 Response DTO")
@Data
public class OpenCatalogGroupRespDTO {

    @Schema(description = "服务组编号", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    private Long id;

    @Schema(description = "服务组名称", requiredMode = Schema.RequiredMode.REQUIRED, example = "车辆数据服务")
    private String name;

    @Schema(description = "组内已发布 API 数量", requiredMode = Schema.RequiredMode.REQUIRED, example = "8")
    private Integer apiCount;

}
