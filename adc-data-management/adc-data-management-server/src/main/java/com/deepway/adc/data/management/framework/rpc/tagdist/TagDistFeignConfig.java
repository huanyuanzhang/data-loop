package com.deepway.adc.data.management.framework.rpc.tagdist;

import cn.hutool.extra.spring.SpringUtil;
import com.deepway.adc.data.management.framework.biz.config.DataBizProperties;
import feign.Client;
import feign.RequestInterceptor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.annotation.Bean;

/**
 * 数据集标签分布接口 Feign 配置：阿里云 API 网关 AppCode 鉴权
 */
@Slf4j
public class TagDistFeignConfig {

    @Bean
    public RequestInterceptor tagDistAuthInterceptor() {
        return template -> {
            DataBizProperties properties = SpringUtil.getBean(DataBizProperties.class);
            String appCode = properties.getDatasetTagDistAppCode();
            if (appCode != null && !appCode.isEmpty()) {
                template.header("Authorization", "APPCODE " + appCode);
            } else {
                log.warn("[tagDistAuthInterceptor][数据集标签分布 AppCode 未配置]");
            }
        };
    }

    /**
     * 路径后缀（如 /prod）：追加到每个接口路径末尾区分网关环境（/dataset/tag/keys/prod），
     * 未配置时保持原路径。path() 不含 query，重设 uri 不影响已填充的 query 参数
     */
    @Bean
    public RequestInterceptor tagDistPathSuffixInterceptor() {
        return template -> {
            DataBizProperties properties = SpringUtil.getBean(DataBizProperties.class);
            String suffix = properties.getDatasetTagDistPathSuffix();
            if (suffix != null && !suffix.isEmpty()) {
                String pathSuffix = suffix.startsWith("/") ? suffix : "/" + suffix;
                template.uri(template.path() + pathSuffix, false);
            }
        };
    }

    @Bean
    public Client tagDistFeignHttpClient() {
        return new feign.okhttp.OkHttpClient();
    }

}
