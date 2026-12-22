package com.deepway.adc.datamini.config;

import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * OpenAPI / Swagger 配置
 */
@Configuration
public class OpenApiConfiguration {

    @Bean
    public OpenAPI dataMiningOpenApi() {
        return new OpenAPI()
                .info(new Info()
                        .title("ADC Data Mining API")
                        .version("1.0")
                        .description("数据挖掘 - Clip 多模态场景检索模块"));
    }
}
