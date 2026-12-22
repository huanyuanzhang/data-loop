package com.deepway.adc.data.management.controller.admin.viz.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.io.Serializable;

/**
 * BOS STS 临时上传凭证响应 VO（字段与 adc-label BosStsTokenRespVO 对齐，
 * 前端 bosUpload.ts 风格的直传代码可直接复用）
 */
@Data
@Schema(description = "BOS STS 临时上传凭证")
public class VizStsTokenRespVO implements Serializable {

    @Schema(description = "临时 Access Key ID")
    private String accessKeyId;

    @Schema(description = "临时 Secret Access Key")
    private String secretAccessKey;

    @Schema(description = "会话 Token（用于签名）")
    private String sessionToken;

    @Schema(description = "过期时间")
    private String expiration;

    @Schema(description = "Bucket 名 称（从 clipRoot 解析）")
    private String bucket;

    @Schema(description = "BOS Endpoint")
    private String endpoint;

    @Schema(description = "允许上传的路径前缀（clip key + \"/\"，拼接上传 key 时直接前置）")
    private String allowedPrefix;
}
