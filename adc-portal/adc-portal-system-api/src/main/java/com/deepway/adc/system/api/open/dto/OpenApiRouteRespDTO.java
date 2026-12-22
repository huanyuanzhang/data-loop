package com.deepway.adc.system.api.open.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/**
 * 开放平台 API 路由 Response DTO。
 *
 * <p>返回 List 而非 Map：缓存中 path:method → 鉴权信息 的 Map 形态及其 JSON 结构完全内聚在 adc-open，
 * portal 不参与缓存值的读写，只在变更时删除键。</p>
 */
@Schema(name = "RPC 服务 - 开放平台 API 路由 Response DTO")
@Data
public class OpenApiRouteRespDTO {

    @Schema(description = "对外路径，不含 /open 前缀", requiredMode = Schema.RequiredMode.REQUIRED, example = "/vehicle/position")
    private String path;

    @Schema(description = "HTTP 方法", requiredMode = Schema.RequiredMode.REQUIRED, example = "POST")
    private String method;

    @Schema(description = "API 业务标识，仅用于日志与审计留痕", requiredMode = Schema.RequiredMode.REQUIRED, example = "vehicle.position.query")
    private String apiCode;

    @Schema(description = "调用类型，参见 InvokeTypeEnum 枚举：HTTP / FEIGN", requiredMode = Schema.RequiredMode.REQUIRED, example = "FEIGN")
    private String invokeType;

    @Schema(description = "Nacos 服务名，仅 invokeType=FEIGN 时使用", example = "adc-data-collection")
    private String serviceName;

    @Schema(description = "后端地址 host:port，仅 invokeType=HTTP 时使用", example = "10.0.0.12:8080")
    private String serviceUrl;

    @Schema(description = "转发超时，单位毫秒", requiredMode = Schema.RequiredMode.REQUIRED, example = "5000")
    private Integer timeoutMs;

    @Schema(description = "租户校验，参见 TenantCheckEnum 枚举：1=需要租户，2=无需租户", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    private Integer tenantCheck;

}
