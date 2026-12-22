package com.deepway.adc.data.management.framework.dingtalk;

import cn.hutool.http.HttpRequest;
import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.data.management.framework.biz.config.DataBizProperties;
import jakarta.annotation.Resource;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang.StringUtils;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.concurrent.Executor;

/**
 * 钉钉自定义机器人通知发送工具。
 * <p>
 * 使用全局默认机器人配置（adc.data.biz.ding-talk-alert-webhook / ding-talk-alert-secret），
 * 数据入湖告警统一走 {@link #sendIngestAlert(String)} 或 {@link #sendIngestAlertMarkdown}。
 * 使用前提：钉钉群添加自定义机器人，安全设置二选一：自定义关键词（消息 text 需包含关键词，
 * 由消息前缀保证；markdown 的 title 不参与匹配）或加签（配置 secret，自动计算签名）。
 * 通知失败只记日志，绝不抛出异常影响业务主流程；注意钉钉机器人限流 20 条/分钟，
 * 高频告警场景调用方需自行去重/限频。
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class DingTalkAlertSender {

    /** 数据入湖告警统一前缀：包含关键词「告警」，匹配机器人自定义关键词安全设置 */
    private static final String INGEST_ALERT_PREFIX = "【数据入湖告警】";

    private static final int TIMEOUT_MILLIS = 5000;
    private static final String SIGN_ALGORITHM = "HmacSHA256";

    private final DataBizProperties dataBizProperties;

    /** 告警发送专用线程池：异步发送，不阻塞调用方主流程 */
    @Resource(name = "dingTalkAlertExecutor")
    private Executor dingTalkAlertExecutor;

    /**
     * 数据入湖告警（纯文本）：使用全局默认机器人发送，统一「【数据入湖告警】」前缀
     *
     * @param content 告警内容（不含前缀），支持 \n 换行
     */
    public void sendIngestAlert(String content) {
        sendText(dataBizProperties.getDingTalkAlertWebhook(),
                dataBizProperties.getDingTalkAlertSecret(),
                INGEST_ALERT_PREFIX + content);
    }

    /**
     * 数据入湖告警（markdown）：使用全局默认机器人发送，text 自动加「【数据入湖告警】」标题保证关键词命中；
     * 支持 [text](url) 链接、加粗等 markdown 语法；@人 需在 text 中写 @手机号 并同时传 atMobiles
     *
     * @param title     消息标题（仅用于会话列表预览，不参与关键词匹配）
     * @param text      markdown 正文（不含告警标题），支持 \n 换行；@人 时需包含 @手机号 文本
     * @param atMobiles 需要@的手机号列表，可为 null
     * @param atAll     是否@所有人
     */
    public void sendIngestAlertMarkdown(String title, String text, List<String> atMobiles, boolean atAll) {
        JSONObject body = new JSONObject();
        body.put("msgtype", "markdown");
        JSONObject markdown = new JSONObject();
        markdown.put("title", INGEST_ALERT_PREFIX + title);
        markdown.put("text", "### " + INGEST_ALERT_PREFIX + "\n" + text);
        body.put("markdown", markdown);
        JSONObject at = new JSONObject();
        if (atMobiles != null && !atMobiles.isEmpty()) {
            at.put("atMobiles", atMobiles);
        }
        if (atAll) {
            at.put("isAtAll", true);
        }
        if (!at.isEmpty()) {
            body.put("at", at);
        }
        doSend(body);
    }

    /**
     * 使用全局默认机器人发送纯文本通知
     *
     * @param content 完整消息文本，需包含机器人配置的关键词（如前缀「【告警】」），支持 \n 换行
     */
    public void sendText(String content) {
        sendText(dataBizProperties.getDingTalkAlertWebhook(),
                dataBizProperties.getDingTalkAlertSecret(), content);
    }

    private void sendText(String webhook, String secret, String content) {
        JSONObject body = new JSONObject();
        body.put("msgtype", "text");
        JSONObject text = new JSONObject();
        text.put("content", content);
        body.put("text", text);
        doSend(body);
    }

    /**
     * 异步发送：提交到专用线程池，网络 IO（5s 超时）不阻塞调用方主流程
     */
    private void doSend(JSONObject body) {
        try {
            dingTalkAlertExecutor.execute(() -> doSendSync(body));
        } catch (Exception e) {
            // 提交失败（线程池拒绝等）同样只记日志，不影响业务主流程
            log.warn("[DingTalkAlertSender][钉钉告警任务提交失败, body:{}]", body.toJSONString(), e);
        }
    }

    private void doSendSync(JSONObject body) {
        try {
            if (!Boolean.TRUE.equals(dataBizProperties.getDingTalkAlertEnabled())) {
                // 总开关关闭：只记日志不推送
                log.info("[DingTalkAlertSender][钉钉告警推送开关关闭,跳过发送, body:{}]", body.toJSONString());
                return;
            }
            String webhook = dataBizProperties.getDingTalkAlertWebhook();
            if (StringUtils.isEmpty(webhook)) {
                log.warn("[DingTalkAlertSender][钉钉机器人 webhook 未配置,跳过发送, body:{}]", body.toJSONString());
                return;
            }

            String url = signIfConfigured(webhook);
            String response = HttpRequest.post(url)
                    .header("Content-Type", "application/json;charset=utf-8")
                    .body(body.toJSONString())
                    .timeout(TIMEOUT_MILLIS)
                    .execute()
                    .body();

            // 钉钉返回 {"errcode":0,"errmsg":"ok"}，非 0 视为失败（关键词不匹配/限流/签名错误等）
            JSONObject resp = JSONObject.parseObject(response);
            Integer errcode = resp == null ? null : resp.getInteger("errcode");
            if (errcode == null || errcode != 0) {
                log.warn("[DingTalkAlertSender][钉钉通知发送失败, errcode:{}, errmsg:{}, body:{}]",
                        errcode, resp == null ? null : resp.get("errmsg"), body.toJSONString());
            }
        } catch (Exception e) {
            // 通知属于旁路逻辑，任何异常不得影响业务主流程
            log.warn("[DingTalkAlertSender][钉钉通知发送异常, body:{}]", body.toJSONString(), e);
        }
    }

    /**
     * 配置了加签密钥时计算签名追加到 URL：sign = Base64(HmacSHA256(timestamp + "\n" + secret))
     */
    private String signIfConfigured(String webhook) {
        String secret = dataBizProperties.getDingTalkAlertSecret();
        if (StringUtils.isEmpty(secret)) {
            return webhook;
        }
        try {
            long timestamp = System.currentTimeMillis();
            Mac mac = Mac.getInstance(SIGN_ALGORITHM);
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), SIGN_ALGORITHM));
            byte[] signData = mac.doFinal((timestamp + "\n" + secret).getBytes(StandardCharsets.UTF_8));
            String sign = URLEncoder.encode(
                    Base64.getEncoder().encodeToString(signData), StandardCharsets.UTF_8);
            return webhook + "&timestamp=" + timestamp + "&sign=" + sign;
        } catch (Exception e) {
            // 签名失败降级为不签名发送（安全设置为关键词时可正常发送）
            log.warn("[DingTalkAlertSender][钉钉加签计算失败,降级为无签名发送]", e);
            return webhook;
        }
    }

}
