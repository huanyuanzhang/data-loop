package com.deepway.adc.datamini.manager.dingtalk;

import com.deepway.adc.datamini.manager.dto.DingTalkTokenRespDTO;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;

import java.util.Map;

/**
 * 钉钉新版服务端 API Feign 客户端，仅用于获取 access_token。
 */
@FeignClient(
        name = "miningDingTalkTokenFeignClient",
        url = "${dataclip.mining-task.dingtalk.base-url:https://api.dingtalk.com}"
)
public interface DingTalkTokenFeignClient {

    @PostMapping("/v1.0/oauth2/accessToken")
    DingTalkTokenRespDTO getAccessToken(@RequestBody Map<String, String> req);

}
