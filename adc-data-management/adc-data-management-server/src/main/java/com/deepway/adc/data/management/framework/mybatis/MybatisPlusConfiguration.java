package com.deepway.adc.data.management.framework.mybatis;

import com.baomidou.mybatisplus.autoconfigure.ConfigurationCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * MyBatis-Plus 全局配置：注册 PostgresLocalDateTimeTypeHandler，
 * 使所有 LocalDateTime 字段兼容 PostgreSQL TIMESTAMPTZ 列。
 */
@Configuration
public class MybatisPlusConfiguration {

    @Bean
    public ConfigurationCustomizer postgresLocalDateTimeTypeHandlerCustomizer() {
        return configuration -> configuration.getTypeHandlerRegistry()
                .register(java.time.LocalDateTime.class, new PostgresLocalDateTimeTypeHandler());
    }
}
