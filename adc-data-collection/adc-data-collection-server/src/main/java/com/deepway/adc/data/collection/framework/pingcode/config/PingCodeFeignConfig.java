package com.deepway.adc.data.collection.framework.pingcode.config;

import com.deepway.adc.data.collection.framework.pingcode.core.PingCodeTokenManager;
import feign.Client;
import feign.RequestInterceptor;
import feign.RequestTemplate;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.annotation.Bean;

/**
 * PingCode Feign 配置。
 */
@Slf4j
@RequiredArgsConstructor
public class PingCodeFeignConfig {

    private final PingCodeTokenManager tokenManager;

    @Bean
    public RequestInterceptor pingCodeAuthInterceptor() {
        return new RequestInterceptor() {
            @Override
            public void apply(RequestTemplate template) {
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

}
