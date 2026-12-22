package com.deepway.adc.data.management.framework.rpc.simulation;

import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import feign.Client;
import feign.RequestInterceptor;
import feign.RequestTemplate;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.annotation.Bean;

/**
 * 仿真平台 Feign 配置（拦截器自动注入 tenant-id 请求头）
 */
@Slf4j
public class SimPreheatFeignConfig {

    @Bean
    public RequestInterceptor simPreheatTenantInterceptor() {
        // 拦截器在调用方线程执行：tenant-id 取当前线程租户上下文，由调用方负责设置
        return template -> {
            Long tenantId = TenantContextHolder.getTenantId();
            if (tenantId != null) {
                template.header("tenant-id", String.valueOf(tenantId));
            }
        };
    }

    @Bean
    public Client simPreheatFeignHttpClient() {
        return new feign.okhttp.OkHttpClient();
    }
}
