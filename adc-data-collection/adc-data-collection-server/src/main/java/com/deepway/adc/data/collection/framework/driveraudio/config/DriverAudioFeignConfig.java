package com.deepway.adc.data.collection.framework.driveraudio.config;

import feign.Client;
import org.springframework.context.annotation.Bean;

/**
 * 驾驶员语音平台 Feign 配置。
 */
public class DriverAudioFeignConfig {

    @Bean
    public Client driverAudioFeignHttpClient() {
        return new feign.okhttp.OkHttpClient();
    }

}