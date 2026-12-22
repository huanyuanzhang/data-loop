package com.deepway.adc.system.api.open;

import com.deepway.adc.framework.common.enums.RpcConstants;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.system.api.open.dto.OpenAppCredentialRespDTO;
import com.deepway.adc.system.enums.ApiConstants;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;

@FeignClient(name = RpcConstants.SYSTEM_NAME)
@Tag(name = "RPC 服务 - 开放平台应用")
public interface OpenAppApi {

    String PREFIX = ApiConstants.PREFIX + "/open/app";

    @GetMapping(PREFIX + "/get-by-app-key")
    @Operation(summary = "根据 appKey 获得开放平台应用凭证")
    @Parameter(name = "appKey", description = "应用签名标识", example = "ak_7f3d9c2e8b1a4056", required = true)
    CommonResult<OpenAppCredentialRespDTO> getAppByAppKey(@RequestParam("appKey") String appKey);

}
