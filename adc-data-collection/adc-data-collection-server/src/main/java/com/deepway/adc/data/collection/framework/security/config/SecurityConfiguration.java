package com.deepway.adc.data.collection.framework.security.config;

import com.deepway.adc.data.collection.enums.ApiConstants;
import com.deepway.adc.framework.security.config.AuthorizeRequestsCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AuthorizeHttpRequestsConfigurer;

/**
 * 数据采集模块的 Security 配置（生产环境）
 */
@Configuration(proxyBeanMethods = false, value = "dataCollectionSecurityConfiguration")
public class SecurityConfiguration {

    @Bean("dataCollectionAuthorizeRequestsCustomizer")
    public AuthorizeRequestsCustomizer authorizeRequestsCustomizer() {
        return new AuthorizeRequestsCustomizer() {

            @Override
            public void customize(AuthorizeHttpRequestsConfigurer<HttpSecurity>.AuthorizationManagerRequestMatcherRegistry registry) {
                // ========== 基础设施 ==========
                // Swagger 接口文档
                registry.requestMatchers("/v3/api-docs/**").permitAll()
                        .requestMatchers("/webjars/**").permitAll()
                        .requestMatchers("/swagger-ui/**").permitAll();
                // Druid 监控
                registry.requestMatchers("/druid/**").permitAll();
                // Spring Boot Actuator
                registry.requestMatchers("/actuator/**").permitAll();

                // ========== 内部 RPC 调用 ==========
                // 业务管理接口前缀（健康检查等）
                registry.requestMatchers(ApiConstants.PREFIX + "/**").permitAll();
                // Feign 契约前缀（对外打标台等），走 adc-common 的 /rpc-api 约定
                registry.requestMatchers(ApiConstants.RPC_PREFIX + "/**").permitAll();
                // ========== Trigger 前端查询接口（GET 只读）==========

                // ========== 本地调试用接口（生产环境注释掉）==========
                // BOS 事件回调
                // registry.requestMatchers("/admin-api/data/bos/**").permitAll()
                //         .requestMatchers("/admin-api/sts/**").permitAll();
                // Kafka 模拟测试接口
                // registry.requestMatchers("/trigger-kafka/**").permitAll()
                //         .requestMatchers("/admin-api/collection/api/trigger-kafka/**").permitAll();
                // 入湖测试接口
                // registry.requestMatchers("/datalake/trigger-data-file/**").permitAll()
                //         .requestMatchers("/admin-api/collection/trigger/data-files/retry-datalake").permitAll();
                // 手动触发上报（调试用）
//                 registry.requestMatchers("/admin-api/collection/trigger/**").permitAll();
//                registry.requestMatchers("/admin-api/api/**").permitAll();
            }

        };
    }

}
