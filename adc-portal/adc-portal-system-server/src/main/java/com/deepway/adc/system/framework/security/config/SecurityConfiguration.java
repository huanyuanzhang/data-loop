package com.deepway.adc.system.framework.security.config;

import com.deepway.adc.framework.common.enums.RpcConstants;
import com.deepway.adc.framework.security.config.AuthorizeRequestsCustomizer;
import com.deepway.adc.system.enums.ApiConstants;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AuthorizeHttpRequestsConfigurer;

/**
 * System 模块的 Security 配置
 */
@Configuration(proxyBeanMethods = false, value = "systemSecurityConfiguration")
public class SecurityConfiguration {

    @Bean("systemAuthorizeRequestsCustomizer")
    public AuthorizeRequestsCustomizer authorizeRequestsCustomizer() {
        return new AuthorizeRequestsCustomizer() {

            @Override
            public void customize(AuthorizeHttpRequestsConfigurer<HttpSecurity>.AuthorizationManagerRequestMatcherRegistry registry) {
                // TODO 芋艿：这个每个项目都需要重复配置，得捉摸有没通用的方案
                // Swagger 接口文档
                registry.requestMatchers("/v3/api-docs/**").permitAll()
                        .requestMatchers("/webjars/**").permitAll()
                        .requestMatchers("/swagger-ui").permitAll()
                        .requestMatchers("/swagger-ui/**").permitAll();
                // Druid 监控
                registry.requestMatchers("/druid/**").permitAll();
                // Spring Boot Actuator 的安全配置
                registry.requestMatchers("/actuator").permitAll()
                        .requestMatchers("/actuator/**").permitAll();
                // RPC 服务的安全配置
                registry.requestMatchers(ApiConstants.PREFIX + "/**", RpcConstants.INFRA_PREFIX + "/**").permitAll();
                // ========== 登录前需要访问的接口（必须允许匿名访问）==========
//                 认证接口
                registry.requestMatchers("/admin-api/system/auth/**").permitAll();
                // 验证码接口
                registry.requestMatchers("/admin-api/system/captcha/**").permitAll();
                // 租户接口（登录界面获取租户信息）
                registry.requestMatchers("/admin-api/system/tenant/get-id-by-name").permitAll();
                registry.requestMatchers("/admin-api/system/tenant/simple-list").permitAll();
                registry.requestMatchers("/admin-api/system/tenant/get-by-website").permitAll();
                // OAuth2 接口
                registry.requestMatchers("/admin-api/system/oauth2/**").permitAll();
            }

        };
    }

}
