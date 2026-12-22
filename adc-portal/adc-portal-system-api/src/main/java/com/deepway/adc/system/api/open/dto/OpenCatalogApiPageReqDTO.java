package com.deepway.adc.system.api.open.dto;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

@Schema(name = "RPC 服务 - 开放平台公开目录分页 Request DTO")
@Data
public class OpenCatalogApiPageReqDTO extends PageParam {

    @Schema(description = "关键字，匹配 API 名称、路径与描述", example = "车辆")
    private String keyword;

    @Schema(description = "服务组编号", example = "1")
    private Long groupId;

}
