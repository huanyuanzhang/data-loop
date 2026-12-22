package com.deepway.adc.data.management.framework.pingcode.config;

import cn.hutool.extra.spring.SpringUtil;
import com.deepway.adc.data.management.framework.pingcode.core.PingCodeTokenManager;
import feign.Client;
import feign.RequestInterceptor;
import feign.RequestTemplate;
import feign.Response;
import feign.RetryableException;
import feign.Retryer;
import feign.codec.ErrorDecoder;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.annotation.Bean;

import java.util.Date;
import java.util.concurrent.TimeUnit;

/**
 * PingCode Feign 配置（拦截器自动注入 Bearer Token + 401 自动重试）
 */
@Slf4j
public class PingCodeFeignConfig {

    @Bean
    public RequestInterceptor pingCodeAuthInterceptor() {
        return new RequestInterceptor() {
            @Override
            public void apply(RequestTemplate template) {
                PingCodeTokenManager tokenManager = SpringUtil.getBean(PingCodeTokenManager.class);
                String bearerToken = tokenManager.getBearerToken();
                if (bearerToken != null) {
                    template.header("Authorization", bearerToken);
                } else {
                    log.warn("[pingCodeAuthInterceptor][PingCode Token 获取失败]");
                }
            }
        };
    }

    @Bean
    public Client pingCodeFeignHttpClient() {
        return new feign.okhttp.OkHttpClient();
    }

    /**
     * 401 时清除缓存 token，触发 Feign Retryer 重试（重试时拦截器会重新获取新 token）
     */
    @Bean
    public ErrorDecoder pingCodeErrorDecoder() {
        return (methodKey, response) -> {
            if (response.status() == 401) {
                log.warn("[pingCodeErrorDecoder][401 Unauthorized, 清除 token 缓存并重试] method={}", methodKey);
                try {
                    SpringUtil.getBean(PingCodeTokenManager.class).invalidateToken();
                } catch (Exception e) {
                    log.error("[pingCodeErrorDecoder][invalidateToken 失败]", e);
                }
                return new RetryableException(
                        response.status(), "PingCode token invalid, retrying with fresh token",
                        response.request().httpMethod(), null,
                        new Date(System.currentTimeMillis() + 1000),
                        response.request());
            }
            return new ErrorDecoder.Default().decode(methodKey, response);
        };
    }

    /**
     * 允许 1 次重试（仅用于 401 token 刷新场景）
     */
    @Bean
    public Retryer pingCodeRetryer() {
        return new Retryer.Default(100, TimeUnit.SECONDS.toMillis(1), 2);
    }

}
