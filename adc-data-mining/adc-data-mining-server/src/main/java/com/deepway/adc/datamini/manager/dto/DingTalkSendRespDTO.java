package com.deepway.adc.datamini.manager.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import lombok.Data;

import java.io.Serializable;

/**
 * 钉钉发送工作通知响应。
 */
@Data
public class DingTalkSendRespDTO implements Serializable, DingTalkOapiRespDTO {

    private Integer errcode;

    private String errmsg;

    @JsonAlias("task_id")
    private Long taskId;

}
