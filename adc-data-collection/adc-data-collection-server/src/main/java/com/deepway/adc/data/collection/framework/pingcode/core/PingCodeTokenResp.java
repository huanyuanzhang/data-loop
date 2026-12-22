package com.deepway.adc.data.collection.framework.pingcode.core;

import com.fasterxml.jackson.annotation.JsonAlias;
import lombok.Data;

/**
 * PingCode OAuth2 授权响应。
 */
@Data
public class PingCodeTokenResp {

    @JsonAlias("access_token")
    private String accessToken;

    @JsonAlias("token_type")
    private String tokenType;

    @JsonAlias("expires_in")
    private long expiresIn;

}
