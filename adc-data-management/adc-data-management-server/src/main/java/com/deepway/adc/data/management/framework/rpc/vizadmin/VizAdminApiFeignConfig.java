package com.deepway.adc.data.management.framework.rpc.vizadmin;

import com.deepway.adc.data.management.framework.viz.config.VizProperties;
import com.fasterxml.jackson.databind.JsonNode;
import feign.RequestInterceptor;
import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Bean;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;

/**
 * admin API 网关 Feign 配置：在服务端注入鉴权头，token 不落前端
 */
@RequiredArgsConstructor
public class VizAdminApiFeignConfig {

    private final VizProperties vizProperties;

    @Bean
    public RequestInterceptor vizAdminApiAuthInterceptor() {
        return template -> {
            template.header(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE);
            template.header(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_JSON_VALUE);
            template.header("tenant-id", vizProperties.getAdminApiTenantId());
            template.header("visit-tenant-id", vizProperties.getAdminApiTenantId());
            if (vizProperties.adminApiConfigured()) {
                template.header(HttpHeaders.AUTHORIZATION,
                        "Bearer " + vizProperties.getAdminApiToken());
            }
        };
    }
}
