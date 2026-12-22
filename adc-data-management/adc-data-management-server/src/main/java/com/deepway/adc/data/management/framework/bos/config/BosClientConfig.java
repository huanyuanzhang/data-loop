package com.deepway.adc.data.management.framework.bos.config;

import com.baidubce.services.bos.BosClient;
import com.deepway.adc.data.management.framework.storage.config.ObjectStorageProperties;
import com.deepway.adc.data.management.util.BosObjectStorageUtil;
import com.deepway.adc.data.management.util.BosUtil;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.util.StringUtils;

/**
 * 百度 BOS 客户端配置。
 * 复用 {@link BosUtil} 持有的单例，保证全应用只有一个 BOS 连接池；
 * 连接参数统一取自 adc.object-storage.clients.bos。
 */
@Configuration
public class BosClientConfig {

    @Bean
    public BosClient bosClient(BosUtil bosUtil, ObjectStorageProperties objectStorageProperties) {
        ObjectStorageProperties.ClientConfig config = objectStorageProperties.getClients() == null
                ? null : objectStorageProperties.getClients().get(BosObjectStorageUtil.SCHEME);
        if (config == null || !StringUtils.hasText(config.getEndpoint())) {
            return null;
        }
        return bosUtil.getClient();
    }

}
