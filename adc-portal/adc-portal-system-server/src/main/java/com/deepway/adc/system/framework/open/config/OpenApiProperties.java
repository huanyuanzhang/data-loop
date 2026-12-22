package com.deepway.adc.system.framework.open.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.cloud.context.config.annotation.RefreshScope;
import org.springframework.context.annotation.Configuration;

/**
 * 开放平台 API 定义配置
 *
 * <p>迁移前该默认值由 adc-open 的 {@code adc.open.invocation.default-timeout} 承担，
 * 但落库动作发生在管控面，因此随管控面一起迁到 portal。</p>
 */
@Data
@Configuration
@RefreshScope
@ConfigurationProperties(prefix = "adc.open.api")
public class OpenApiProperties {

    /**
     * API 未配置超时时间时落库的默认转发超时，毫秒
     */
    private Integer defaultTimeoutMs = 5000;

}
