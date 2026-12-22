package com.deepway.adc.system.api.open.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * 开放平台公开目录 API 详情 Response DTO。
 *
 * <p>比列表多两段 Schema 文本，供门户详情页渲染参数表与示例；
 * 同样不含 invokeType / serviceName / serviceUrl，后端地址与服务发现方式不得透出到公开门户。</p>
 */
@Schema(name = "RPC 服务 - 开放平台公开目录 API 详情 Response DTO")
@Data
public class OpenCatalogApiDetailRespDTO {

    @Schema(description = "API 业务标识", requiredMode = Schema.RequiredMode.REQUIRED, example = "vehicle.position.query")
    private String apiCode;

    @Schema(description = "API 名称", requiredMode = Schema.RequiredMode.REQUIRED, example = "车辆位置查询")
    private String name;

    @Schema(description = "对外路径，不含 /open 前缀", requiredMode = Schema.RequiredMode.REQUIRED, example = "/vehicle/position")
    private String path;

    @Schema(description = "HTTP 方法", requiredMode = Schema.RequiredMode.REQUIRED, example = "POST")
    private String method;

    @Schema(description = "租户校验，参见 TenantCheckEnum 枚举：1=需要租户，2=无需租户", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    private Integer tenantCheck;

    @Schema(description = "所属服务组编号集合", example = "[1, 2]")
    private List<Long> groupIds;

    @Schema(description = "API 描述", example = "按车架号查询最新上报位置")
    private String description;

    @Schema(description = "入参定义，JSON Schema 文本；入参位置由 method 推导：GET=查询串，其余=请求体", requiredMode = Schema.RequiredMode.REQUIRED)
    private String requestSchema;

    @Schema(description = "出参定义，JSON Schema 文本，只描述响应体 data 字段", requiredMode = Schema.RequiredMode.REQUIRED)
    private String responseSchema;

}
