package com.deepway.adc.data.collection.framework.bos.config;

import com.baidubce.auth.DefaultBceCredentials;
import com.baidubce.services.bos.BosClient;
import com.baidubce.services.bos.BosClientConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.util.StringUtils;

/**
 * 百度 BOS 客户端配置
 */
@Configuration
public class BosClientConfig {

    @Bean
    public BosClient bosClient(BosProperties bosProperties) {
        if (!StringUtils.hasText(bosProperties.getAccessKeyId())) {
            return null;
        }
        BosClientConfiguration config = new BosClientConfiguration();
        config.setCredentials(new DefaultBceCredentials(
                bosProperties.getAccessKeyId(),
                bosProperties.getSecretAccessKey()));
        config.setEndpoint(bosProperties.getEndpoint());
        return new BosClient(config);
    }

}
