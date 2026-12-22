package com.deepway.adc.datamini.manager.dingtalk;

import com.deepway.adc.datamini.manager.dto.DingTalkSendReqDTO;
import com.deepway.adc.datamini.manager.dto.DingTalkSendRespDTO;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;

/**
 * 钉钉旧版服务端 API Feign 客户端，access_token 通过 query 参数传递。
 */
@FeignClient(
        name = "miningDingTalkOapiFeignClient",
        url = "${dataclip.mining-task.dingtalk.oapi-base-url:https://oapi.dingtalk.com}"
)
public interface DingTalkOapiFeignClient {

    @PostMapping("/topapi/message/corpconversation/asyncsend_v2")
    DingTalkSendRespDTO asyncSendWorkNotice(@RequestParam("access_token") String accessToken,
                                            @RequestBody DingTalkSendReqDTO req);

}
