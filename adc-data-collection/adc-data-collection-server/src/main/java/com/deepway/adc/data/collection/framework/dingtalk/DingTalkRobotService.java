package com.deepway.adc.data.collection.framework.dingtalk;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.net.URI;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 钉钉自定义机器人 Webhook 消息发送服务。
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class DingTalkRobotService {

    private final DingTalkRobotFeignClient dingTalkRobotFeignClient;

    /**
     * 发送 text 类型消息到钉钉群机器人。
     *
     * @param webhookUrl 机器人完整 Webhook URL
     * @param content    消息正文
     * @param atMobiles  被 @ 人手机号
     */
    public void sendText(String webhookUrl, String content, List<String> atMobiles) {
        try {
            if (!StringUtils.hasText(webhookUrl)) {
                return;
            }

            Map<String, Object> text = new LinkedHashMap<>();
            text.put("content", content);

            Map<String, Object> at = new LinkedHashMap<>();
            at.put("atMobiles", atMobiles == null ? List.of() : atMobiles);
            at.put("isAtAll", false);

            Map<String, Object> body = new LinkedHashMap<>();
            body.put("msgtype", "text");
            body.put("text", text);
            body.put("at", at);

            Map<String, Object> response = dingTalkRobotFeignClient.sendWebhook(URI.create(webhookUrl), body);
            Object errCode = response != null ? response.get("errcode") : null;
            if (errCode != null && !"0".equals(String.valueOf(errCode))) {
                log.warn("sendText,钉钉机器人发送失败,response={}", response);
            }
        } catch (Exception e) {
            log.warn("sendText,钉钉机器人发送异常,webhookUrl={},Exception={}", webhookUrl, e.getMessage(), e);
        }
    }
}
