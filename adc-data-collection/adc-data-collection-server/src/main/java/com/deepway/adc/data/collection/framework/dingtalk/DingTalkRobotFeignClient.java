package com.deepway.adc.data.collection.framework.dingtalk;

import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;

import java.net.URI;
import java.util.Map;

/**
 * 钉钉自定义机器人 Webhook Feign 客户端。
 */
@FeignClient(name = "dingTalkRobotFeignClient", url = "https://oapi.dingtalk.com")
public interface DingTalkRobotFeignClient {

    @PostMapping(consumes = "application/json")
    Map<String, Object> sendWebhook(URI webhookUrl, @RequestBody Map<String, Object> body);
}
