package com.deepway.adc.datamini.manager.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

import java.io.Serializable;

/**
 * 钉钉旧版 gettoken 响应（{"errcode":0,"access_token":"...","expires_in":7200}）。
 */
@Data
public class DingTalkTokenRespDTO implements Serializable, DingTalkOapiRespDTO {

    private Integer errcode;

    private String errmsg;

    /**
     * access_token 有效期，单位秒。
     */
    @JsonProperty("expires_in")
    private Long expireIn;

    @JsonProperty("access_token")
    private String accessToken;

}
