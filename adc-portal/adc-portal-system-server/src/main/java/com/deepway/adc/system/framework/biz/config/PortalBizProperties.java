package com.deepway.adc.system.framework.biz.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.cloud.context.config.annotation.RefreshScope;
import org.springframework.context.annotation.Configuration;

import java.util.List;
import java.util.Map;

/**
 * 社交登录业务配置
 *
 * @author adc-portal
 */
@Data
@Configuration
@RefreshScope
@ConfigurationProperties(prefix = "adc.portal.biz")
public class PortalBizProperties {

    /**
     * IDaaS 用户中心自动注册用户的默认角色ID列表
     */
    private List<Long> idaasDefaultRoleIds;

    /**
     * 租户id对应的默认角色id
     */
    private Map<Long, List<Long>> tenantRoleIdsMap;;

}
