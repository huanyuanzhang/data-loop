package com.deepway.adc.datamini.manager.dingtalk;

import com.deepway.adc.datamini.config.MiningTaskProperties;
import com.deepway.adc.datamini.manager.dto.DingTalkOapiRespDTO;
import com.deepway.adc.datamini.manager.dto.DingTalkSendReqDTO;
import com.deepway.adc.datamini.manager.dto.DingTalkSendRespDTO;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.util.Map;
import java.util.Set;
import java.util.function.Function;

/**
 * 钉钉工作通知 Manager（发送方式对齐 collection 服务 DingTalkNotifyService）。
 * <p>
 * 与 collection 的差异：钉钉 userId 由调用方（挖掘任务通知链路）按
 * creatorUserId → 社交绑定 → openid 查库得到，本 Manager 不做 userId 解析。
 * 未开启开关、未配置 agentId、token 获取失败、发送失败均降级为日志告警，返回 false。
 */
@Component
@Slf4j
public class DingTalkNotifyManager {

    /** 钉钉 token 失效相关错误码：40014 不合法、88/42001 已过期。 */
    private static final Set<Integer> TOKEN_EXPIRED_ERRCODES = Set.of(40014, 88, 42001);

    /** 文本消息内容最大长度，超长截断，避免超出钉钉限制。 */
    private static final int MAX_TEXT_LENGTH = 2000;

    @Resource
    private MiningTaskProperties miningTaskProperties;
    @Resource
    private DingTalkTokenManager dingTalkTokenManager;
    @Resource
    private DingTalkOapiFeignClient dingTalkOapiFeignClient;

    /**
     * 给指定钉钉用户发送 markdown 工作通知（支持超链接）。
     */
    public boolean sendWorkNotice(String userId, String title, String markdownContent) {
        MiningTaskProperties.DingTalk dingTalk = miningTaskProperties.getDingtalk();
        if (!dingTalk.isEnabled()) {
            log.info("sendWorkNotice,钉钉通知开关关闭,跳过,userId={}", userId);
            return false;
        }
        if (!StringUtils.hasText(userId)) {
            log.warn("sendWorkNotice,钉钉 userId 为空,跳过");
            return false;
        }
        if (dingTalk.getAgentId() == null) {
            log.warn("sendWorkNotice,dataclip.mining-task.dingtalk.agent-id 未配置,跳过,userId={}", userId);
            return false;
        }
        try {
            DingTalkSendReqDTO req = buildSendReq(userId, title, markdownContent);
            DingTalkSendRespDTO resp = invokeWithTokenRetry(token -> dingTalkOapiFeignClient.asyncSendWorkNotice(token, req));
            if (isSuccess(resp)) {
                log.info("sendWorkNotice,钉钉工作通知发送成功,userId={},taskId={}", userId, resp.getTaskId());
                return true;
            }
            log.warn("sendWorkNotice,钉钉工作通知发送失败,userId={},resp={}", userId, resp);
            return false;
        } catch (Exception e) {
            log.warn("sendWorkNotice,钉钉工作通知发送异常,userId={},Exception={}", userId, e.getMessage(), e);
            return false;
        }
    }

    /**
     * 带 token 过期重试的 oapi 调用：响应为 token 失效错误码时，失效缓存换新 token 重试一次。
     */
    private <T extends DingTalkOapiRespDTO> T invokeWithTokenRetry(Function<String, T> invoker) {
        T resp = invoke(invoker);
        if (resp != null && resp.getErrcode() != null && TOKEN_EXPIRED_ERRCODES.contains(resp.getErrcode())) {
            log.warn("invokeWithTokenRetry,access_token 已失效,主动刷新后重试,errcode={}", resp.getErrcode());
            dingTalkTokenManager.invalidateAccessToken();
            resp = invoke(invoker);
        }
        return resp;
    }

    private <T> T invoke(Function<String, T> invoker) {
        String accessToken = dingTalkTokenManager.getAccessToken();
        return StringUtils.hasText(accessToken) ? invoker.apply(accessToken) : null;
    }

    private boolean isSuccess(DingTalkOapiRespDTO resp) {
        return resp != null && Integer.valueOf(0).equals(resp.getErrcode());
    }

    private DingTalkSendReqDTO buildSendReq(String userId, String title, String markdownContent) {
        MiningTaskProperties.DingTalk dingTalk = miningTaskProperties.getDingtalk();
        DingTalkSendReqDTO req = new DingTalkSendReqDTO();
        req.setAgentId(dingTalk.getAgentId());
        req.setUseridList(userId);
        req.setToAllUser(false);
        req.setMsg(Map.of("msgtype", "markdown", "markdown",
                Map.of("title", title, "text", truncate(markdownContent))));
        return req;
    }

    private String truncate(String content) {
        if (content == null) {
            return "";
        }
        return content.length() <= MAX_TEXT_LENGTH ? content : content.substring(0, MAX_TEXT_LENGTH - 1) + "\n…";
    }

}
