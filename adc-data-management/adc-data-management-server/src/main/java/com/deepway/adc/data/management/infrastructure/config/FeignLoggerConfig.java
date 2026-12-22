package com.deepway.adc.data.management.infrastructure.config;

import feign.Logger;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class FeignLoggerConfig {

    @Bean
    public Logger.Level logLevel() {
        return Logger.Level.BASIC;
    }

}
