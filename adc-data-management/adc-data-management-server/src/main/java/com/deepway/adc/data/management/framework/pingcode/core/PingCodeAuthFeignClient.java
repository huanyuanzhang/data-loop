package com.deepway.adc.data.management.framework.pingcode.core;

import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;

/**
 * PingCode OAuth2 授权 Feign 客户端（独立于业务接口，无认证拦截器）
 */
@FeignClient(
        name = "pingCodeAuthFeignClient",
        url = "${adc.pingcode.base-url:https://pingcode.deepway.com/open}"
)
public interface PingCodeAuthFeignClient {

    /**
     * 获取 access_token
     */
    @GetMapping("/v1/auth/token")
    PingCodeTokenResp authToken(@RequestParam("grant_type") String grantType,
                                @RequestParam("client_id") String clientId,
                                @RequestParam("client_secret") String clientSecret);

}