package com.deepway.adc.data.collection.framework.bos.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.cloud.context.config.annotation.RefreshScope;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * 百度 BOS 客户端配置
 */
@Component
@RefreshScope
@ConfigurationProperties(prefix = "adc.bos")
@Data
public class BosProperties {

    /**
     * BOS 服务端地址
     */
    private String endpoint = "https://bj.bcebos.com";

    /**
     * STS 服务端地址
     *
     * 百度官方文档要求 STS 端点固定使用 HTTP 协议（https://cloud.baidu.com/doc/BOS/s/Ojwvyrpgd），
     * 无论 BOS 服务的 endpoint 在哪里，STS 的 endpoint 都需配置为 http://sts.bj.baidubce.com。
     * 若内网 DNS 将该域名解析到不可达的 100.64.x.x 内部地址，可在部署环境通过 hosts 文件
     * 指向公网 IP（如 110.242.68.105），或通过 Nacos 配置 adc.bos.sts-endpoint 覆盖。
     */
    private String stsEndpoint;

    /**
     * Access Key ID
     */
    private String accessKeyId;

    /**
     * Secret Access Key
     */
    private String secretAccessKey;

    /**
     * BOS 预签名下载链接过期时间（分钟）
     */
    private int downloadExpirationMinutes = 60;

    /**
     * Trigger 数据上传 Bucket。
     */
    private String triggerBucketName = "adc-data-back-test";

    /**
     * Trigger 上传临时凭证有效期，默认 2 小时。
     */
    private int triggerStsDurationSeconds = 7200;

    /**
     * Trigger 上传对象前缀根目录。
     */
    private String triggerUploadPrefixRoot = "back_data/trigger_data";

    /**
     * Trigger 上传 STS 权限，限制为上传和分片上传相关操作。
     */
    private List<String> triggerStsPermissions = List.of(
            "PutObject",
            "AbortMultipartUpload",
            "ListParts",
            "CompleteMultipartUpload");

    /**
     * BOS Region。
     */
    private String region = "bj";
}
