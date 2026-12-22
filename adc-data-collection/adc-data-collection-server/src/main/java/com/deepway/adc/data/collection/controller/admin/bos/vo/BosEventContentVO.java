package com.deepway.adc.data.collection.controller.admin.bos.vo;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

/**
 * BOS 事件 content 字段
 */
@Data
@JsonIgnoreProperties(ignoreUnknown = true)
public class BosEventContentVO {

    private String domain;

    private String bucket;

    private String object;

    @JsonProperty("etag")
    private String eTag;

    private String contentType;

    @JsonProperty("filesize")
    private Long fileSize;

    private String lastModified;

    private BosCredentialsVO credentials;

    private String xVars;

}
