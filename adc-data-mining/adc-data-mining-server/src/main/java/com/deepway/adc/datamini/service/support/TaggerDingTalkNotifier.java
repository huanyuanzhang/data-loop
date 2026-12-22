package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.config.TaggerProperties;
import jakarta.annotation.PostConstruct;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClient;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.Base64;
import java.util.Map;

/**
 * Tagger 失败监控告警钉钉通知器（doc/tagger-error-notice-design.md）。
 * <p>
 * 发送方式为钉钉群自定义机器人 webhook（error-notice.webhook/secret），
 * 安全设置采用加签：URL 追加 timestamp 与 HmacSHA256(timestamp + "\n" + secret) 签名，
 * 消息体为 markdown。webhook/secret 未配置或发送失败均降级为日志，任何异常不影响告警扫描主流程。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class TaggerDingTalkNotifier {

    /** markdown 内容最大长度，超长截断，避免超出钉钉限制 */
    private static final int MAX_TEXT_LENGTH = 2000;

    private final TaggerProperties taggerProperties;

    /** 超时经 spring.http.client.connect-timeout/read-timeout 配置（Boot 自动装配到 builder） */
    private final RestClient.Builder restClientBuilder;

    private RestClient restClient;

    @PostConstruct
    void initRestClient() {
        this.restClient = restClientBuilder.build();
    }

    /**
     * 发送失败告警：群机器人 webhook 一次发送（markdown 消息，加签校验）。
     */
    public void sendErrorNotice(String title, String markdownContent) {
        TaggerProperties.ErrorNotice cfg = taggerProperties.getErrorNotice();
        String webhook = cfg.getWebhook();
        String secret = cfg.getSecret();
        if (!StringUtils.hasText(webhook) || !StringUtils.hasText(secret)) {
            log.error("[TaggerDingTalkNotifier] 群机器人未配置（error-notice.webhook/secret），告警降级日志: title={}, content={}", title, markdownContent);
            return;
        }
        try {
            long timestamp = System.currentTimeMillis();
            String url = webhook + "&timestamp=" + timestamp + "&sign=" + sign(timestamp, secret);
            Map<String, Object> body = Map.of("msgtype", "markdown", "markdown",
                    Map.of("title", title, "text", truncate(markdownContent)));
            RobotResponse resp = restClient.post()
                    .uri(URI.create(url))
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(body)
                    .retrieve()
                    .body(RobotResponse.class);
            if (resp != null && Integer.valueOf(0).equals(resp.getErrcode())) {
                log.info("[TaggerDingTalkNotifier] 群机器人告警发送成功, title={}", title);
                return;
            }
            log.warn("[TaggerDingTalkNotifier] 群机器人告警发送失败, title={}, resp={}", title, resp);
        } catch (Exception e) {
            log.warn("[TaggerDingTalkNotifier] 群机器人告警发送异常, title={}, error={}", title, e.getMessage(), e);
        }
    }

    /**
     * 加签：stringToSign = timestamp + "\n" + secret，HmacSHA256(secret) 后 Base64 再 urlEncode。
     */
    static String sign(long timestamp, String secret) {
        try {
            String stringToSign = timestamp + "\n" + secret;
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] signData = mac.doFinal(stringToSign.getBytes(StandardCharsets.UTF_8));
            return URLEncoder.encode(Base64.getEncoder().encodeToString(signData), StandardCharsets.UTF_8);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("钉钉机器人加签失败", e);
        }
    }

    private String truncate(String content) {
        if (content == null) {
            return "";
        }
        return content.length() <= MAX_TEXT_LENGTH ? content : content.substring(0, MAX_TEXT_LENGTH - 1) + "\n…";
    }

    /** 群机器人响应（errcode=0 成功） */
    @Data
    static class RobotResponse {

        private Integer errcode;

        private String errmsg;
    }
}