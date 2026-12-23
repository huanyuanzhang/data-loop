package com.deepway.mining.interfaces.rest;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 门户直连鉴权装配。mining.auth.enabled=true（默认）即装锁；本地调试台可置 false 还原裸接口。
 * 开关关闭时不注册过滤器，/api/search/** 行为与改造前完全一致。
 */
@Configuration
public class PortalAuthConfiguration {
    private static final Logger log = LoggerFactory.getLogger(PortalAuthConfiguration.class);

    @Bean
    @ConditionalOnProperty(name = "mining.auth.enabled", havingValue = "true", matchIfMissing = true)
    public FilterRegistrationBean<PortalTokenAuthFilter> portalTokenAuthFilterRegistration(
            @Value("${mining.auth.portal-base-url:}") String portalBaseUrl,
            @Value("${mining.auth.token-check-path:/rpc-api/system/oauth2/token/check}") String tokenCheckPath,
            @Value("${mining.auth.verify-cache-seconds:60}") long verifyCacheSeconds,
            @Value("${mining.auth.check-timeout-seconds:5}") int checkTimeoutSeconds,
            ObjectMapper json
    ) {
        PortalTokenVerifier verifier;
        if (portalBaseUrl == null || portalBaseUrl.isBlank()) {
            // 不 fail-fast 停服：test02 已承载对内召回，缺核验地址时只锁需要 token 的路径
            log.warn("mining.auth.enabled=true 但未配置 mining.auth.portal-base-url：需要 token 的请求将一律 503，仅不带 Authorization 的 /api/internal/** 自律头调用可用");
            verifier = accessToken -> {
                throw new PortalTokenVerifier.Unavailable("未配置 mining.auth.portal-base-url，无法核验门户 token");
            };
        } else {
            verifier = new CachingPortalTokenVerifier(
                    new HttpPortalTokenVerifier(portalBaseUrl.trim(), tokenCheckPath.trim(), json, checkTimeoutSeconds),
                    verifyCacheSeconds);
        }
        FilterRegistrationBean<PortalTokenAuthFilter> registration =
                new FilterRegistrationBean<>(new PortalTokenAuthFilter(verifier, json));
        registration.setName("portalTokenAuthFilter");
        registration.addUrlPatterns("/api/search/*", "/api/media/*", "/api/internal/*", "/api/config/*");
        registration.setOrder(0);
        return registration;
    }
}
