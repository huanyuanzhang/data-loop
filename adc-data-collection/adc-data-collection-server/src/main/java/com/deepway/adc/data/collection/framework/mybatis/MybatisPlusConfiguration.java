package com.deepway.adc.data.collection.framework.mybatis;

import com.baomidou.mybatisplus.autoconfigure.ConfigurationCustomizer;
import com.baomidou.mybatisplus.core.handlers.MetaObjectHandler;
import com.deepway.adc.data.collection.framework.mybatis.handler.DataCollectionDBFieldHandler;
import com.deepway.adc.data.collection.framework.mybatis.typehandler.PostgresLocalDateTimeTypeHandler;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;

import java.time.LocalDateTime;

/**
 * Register PostgreSQL-compatible LocalDateTime handling for TIMESTAMPTZ columns.
 */
@Configuration
public class MybatisPlusConfiguration {

    @Bean
    public ConfigurationCustomizer postgresLocalDateTimeTypeHandlerCustomizer() {
        return configuration -> configuration.getTypeHandlerRegistry()
                .register(LocalDateTime.class, new PostgresLocalDateTimeTypeHandler());
    }

    /**
     * 覆盖框架默认的 MetaObjectHandler，使不继承 BaseDO 的 DO 也能自动填充时间字段。
     */
    @Bean
    @Primary
    public MetaObjectHandler dataCollectionDBFieldHandler() {
        return new DataCollectionDBFieldHandler();
    }

}
