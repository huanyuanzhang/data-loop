package com.deepway.adc.data.collection.controller.admin.bos.vo;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.Data;

/**
 * BOS 事件通知临时授权凭证
 *
 * @see <a href="https://cloud.baidu.com/doc/BOS/s/mkkp8dyb8">推送事件消息</a>
 */
@Data
@JsonIgnoreProperties(ignoreUnknown = true)
public class BosCredentialsVO {

    private String accessKeyId;

    private String secretAccessKey;

    private String sessionToken;

    private String expiration;

}
