package com.deepway.adc.data.management.framework.viz.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

/**
 * Clip 可视化（cloud_viewer）配置
 */
@Component
@ConfigurationProperties(prefix = "adc.viz")
@Data
public class VizProperties {

    /**
     * admin API 网关地址（标签树等第三方管理接口）
     */
    private String adminApiBase = "https://adc-gw-test.deepway-inc.com";

    /**
     * admin API 鉴权 token（Bearer，未配置时标签相关接口返回错误）
     */
    private String adminApiToken;

    /**
     * 租户 ID（tenant-id / visit-tenant-id 请求头）
     */
    private String adminApiTenantId = "1";

    /**
     * admin API 是否已配置鉴权
     */
    public boolean adminApiConfigured() {
        return StringUtils.hasText(adminApiToken);
    }
}
