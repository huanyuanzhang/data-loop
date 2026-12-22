package com.deepway.adc.data.management.framework.bos.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 百度 BOS 非连接类配置。
 * 连接参数（endpoint / access-key / secret-key）统一收敛到 {@code adc.object-storage.clients.bos}，
 * 全应用只保留一个 BOS 客户端单例（{@code BosUtil}）。
 */
@Component
@ConfigurationProperties(prefix = "adc.bos")
@Data
public class BosProperties {

    /**
     * BOS 预签名下载链接过期时间（分钟）
     */
    private int downloadExpirationMinutes = 60;
}
