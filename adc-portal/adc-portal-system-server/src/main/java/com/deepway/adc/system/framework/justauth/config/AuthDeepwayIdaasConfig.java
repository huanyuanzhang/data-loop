package com.deepway.adc.system.framework.justauth.config;

import lombok.Data;
import me.zhyd.oauth.config.AuthConfig;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Configuration;

@Data
@Configuration
@ConfigurationProperties(prefix = "justauth.type.idaas")
public class AuthDeepwayIdaasConfig extends AuthConfig{
    // 新增登录地址 给一个开发环境的默认值
    private String loginBaseUrl = "https://ihome-dev01.deepway-inc.com/open/login";

}