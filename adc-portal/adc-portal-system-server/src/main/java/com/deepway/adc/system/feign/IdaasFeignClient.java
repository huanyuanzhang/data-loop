package com.deepway.adc.system.feign;

import com.deepway.adc.system.feign.dto.IdaasUserRespDTO;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;

/**
 * IDaaS Feign 客户端
 *
 * @author deepway
 */
@FeignClient(name = "idaas-service", url = "${idaas.api-url}")
public interface IdaasFeignClient {

    /**
     * 获取用户信息
     *
     * @param appCode 应用编码
     * @param authorization 授权Token
     * @param poolCode 用户池编码
     * @return 用户信息
     */
    @GetMapping("/idaasweb/user/getOne")
    IdaasUserRespDTO getUser(@RequestHeader("Appcode") String appCode,
                             @RequestHeader("Authorization") String authorization,
                             @RequestHeader("Poolcode") String poolCode);

}
