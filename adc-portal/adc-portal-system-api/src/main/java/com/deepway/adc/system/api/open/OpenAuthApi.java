package com.deepway.adc.system.api.open;

import com.deepway.adc.framework.common.enums.RpcConstants;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.system.api.open.dto.OpenApiRouteRespDTO;
import com.deepway.adc.system.enums.ApiConstants;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.Parameters;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;

import java.util.List;

@FeignClient(name = RpcConstants.SYSTEM_NAME)
@Tag(name = "RPC 服务 - 开放平台鉴权")
public interface OpenAuthApi {

    String PREFIX = ApiConstants.PREFIX + "/open/auth";

    @GetMapping(PREFIX + "/list-api-route")
    @Operation(summary = "获得应用已授权且已发布的 API 路由清单")
    @Parameter(name = "appId", description = "应用编号", example = "1024", required = true)
    CommonResult<List<OpenApiRouteRespDTO>> listApiRoute(@RequestParam("appId") Long appId);

    @GetMapping(PREFIX + "/is-tenant-authorized")
    @Operation(summary = "校验应用是否已获得指定租户的授权")
    @Parameters({
            @Parameter(name = "appId", description = "应用编号", example = "1024", required = true),
            @Parameter(name = "tenantId", description = "租户编号", example = "1", required = true),
    })
    CommonResult<Boolean> isTenantAuthorized(@RequestParam("appId") Long appId,
                                             @RequestParam("tenantId") Long tenantId);

}
