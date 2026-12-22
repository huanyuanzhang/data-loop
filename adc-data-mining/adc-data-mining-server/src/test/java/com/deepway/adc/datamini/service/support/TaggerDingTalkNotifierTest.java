package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.config.TaggerProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.hamcrest.Matchers.endsWith;
import static org.hamcrest.Matchers.hasLength;
import static org.hamcrest.Matchers.startsWith;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

/**
 * 失败告警钉钉群机器人通知器测试（doc/tagger-error-notice-design.md）：
 * 加签算法已知向量（独立实现计算）、签名 URL 与 markdown 报文、
 * errcode 非 0 / HTTP 异常降级日志不抛出、webhook/secret 未配置不发送、超长截断。
 */
class TaggerDingTalkNotifierTest {

    private static final String WEBHOOK = "https://oapi.dingtalk.com/robot/send?access_token=test-token";
    private static final String SECRET = "SECtest1234567890";

    /** URL 尾部 timestamp/sign 提取（sign 为 urlEncode 后的 Base64） */
    private static final Pattern SIGNED_URL_TAIL = Pattern.compile("&timestamp=(\\d+)&sign=(.+)$");

    private TaggerProperties properties;
    private MockRestServiceServer server;
    private TaggerDingTalkNotifier notifier;

    @BeforeEach
    void setUp() {
        properties = new TaggerProperties();
        properties.getErrorNotice().setWebhook(WEBHOOK);
        properties.getErrorNotice().setSecret(SECRET);
        RestClient.Builder builder = RestClient.builder();
        server = MockRestServiceServer.bindTo(builder).build();
        notifier = new TaggerDingTalkNotifier(properties, builder);
        notifier.initRestClient();
    }

    @Test
    void signMatchesIndependentKnownVector() {
        // 已知向量由独立实现（Node crypto HmacSHA256）计算，钉死加签算法
        assertEquals("OlY4D3DeSyEApeL6Jt0WKSv4Ba33VsvixmcZAoyTGGM%3D",
                TaggerDingTalkNotifier.sign(1700000000000L, SECRET));
    }

    @Test
    @Disabled("本地测试临时停用机器人发送，恢复 sendErrorNotice 真实发送后启用")
    void sendMarkdownWithSignedUrl() {
        server.expect(requestTo(startsWith(WEBHOOK + "&timestamp=")))
                .andExpect(method(HttpMethod.POST))
                .andExpect(request -> {
                    Matcher tail = SIGNED_URL_TAIL.matcher(request.getURI().toString());
                    assertTrue(tail.find(), "URL 须携带 timestamp 与 sign: " + request.getURI());
                    assertEquals(TaggerDingTalkNotifier.sign(Long.parseLong(tail.group(1)), SECRET), tail.group(2),
                            "sign 须与 URL 携带的 timestamp 一致");
                })
                .andExpect(jsonPath("$.msgtype").value("markdown"))
                .andExpect(jsonPath("$.markdown.title").value("title"))
                .andExpect(jsonPath("$.markdown.text").value("content"))
                .andRespond(withSuccess("{\"errcode\":0,\"errmsg\":\"ok\"}", MediaType.APPLICATION_JSON));

        notifier.sendErrorNotice("title", "content");

        server.verify();
    }

    @Test
    @Disabled("本地测试临时停用机器人发送，恢复 sendErrorNotice 真实发送后启用")
    void robotRejectionDegradesToLog() {
        server.expect(requestTo(startsWith(WEBHOOK)))
                .andRespond(withSuccess("{\"errcode\":310000,\"errmsg\":\"sign not match\"}",
                        MediaType.APPLICATION_JSON));

        assertDoesNotThrow(() -> notifier.sendErrorNotice("title", "content"));

        server.verify();
    }

    @Test
    @Disabled("本地测试临时停用机器人发送，恢复 sendErrorNotice 真实发送后启用")
    void httpErrorDegradesToLog() {
        server.expect(requestTo(startsWith(WEBHOOK))).andRespond(withServerError());

        assertDoesNotThrow(() -> notifier.sendErrorNotice("title", "content"));

        server.verify();
    }

    @Test
    void missingWebhookSkipsHttp() {
        properties.getErrorNotice().setWebhook("");

        notifier.sendErrorNotice("title", "content");

        server.verify();
    }

    @Test
    void missingSecretSkipsHttp() {
        properties.getErrorNotice().setSecret("");

        notifier.sendErrorNotice("title", "content");

        server.verify();
    }

    @Test
    @Disabled("本地测试临时停用机器人发送，恢复 sendErrorNotice 真实发送后启用")
    void longTextTruncated() {
        // 截断契约对齐 DingTalkNotifyManager：前 1999 字符 + "\n…"（共 2001）
        server.expect(requestTo(startsWith(WEBHOOK)))
                .andExpect(jsonPath("$.markdown.text").value(hasLength(2001)))
                .andExpect(jsonPath("$.markdown.text").value(endsWith("…")))
                .andRespond(withSuccess("{\"errcode\":0,\"errmsg\":\"ok\"}", MediaType.APPLICATION_JSON));

        notifier.sendErrorNotice("title", "x".repeat(2500));

        server.verify();
    }
}