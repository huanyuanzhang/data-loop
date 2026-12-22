package com.deepway.adc.data.management.framework.storage.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.cloud.context.config.annotation.RefreshScope;
import org.springframework.stereotype.Component;

import java.util.Map;

/**
 * 通用对象存储客户端配置：不限于数据同步，多业务共用。
 * key: 存储协议 scheme（oss / bos / s3），与 {@code StoragePathUtil.schemeOf(path)} 口径一致。
 */
@Component
@ConfigurationProperties(prefix = "adc.object-storage")
@RefreshScope
@Data
public class ObjectStorageProperties {

    /**
     * 存储协议基础配置：scheme -> 连接配置
     */
    private Map<String, ClientConfig> clients;

    /**
     * 单个存储协议的连接配置
     */
    @Data
    public static class ClientConfig {

        /**
         * 服务 endpoint
         */
        private String endpoint;

        /**
         * 签名 region（S3 兼容存储用，如 cn-hangzhou / us-east-1）
         */
        private String region;

        /**
         * 是否路径风格寻址（SeaweedFS=true；阿里云 OSS 走虚拟主机风格=false）
         */
        private Boolean pathStyleAccess = false;

        private String accessKey;

        private String secretKey;
    }
}
