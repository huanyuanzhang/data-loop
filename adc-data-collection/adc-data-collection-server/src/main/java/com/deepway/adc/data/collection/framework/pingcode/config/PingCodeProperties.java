package com.deepway.adc.data.collection.framework.pingcode.config;

import lombok.Data;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.cloud.context.config.annotation.RefreshScope;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * PingCode 相关配置。
 */
@Component
@RefreshScope
@ConfigurationProperties(prefix = "adc.pingcode")
@Data
@Slf4j
public class PingCodeProperties {

    /**
     * PingCode API 基地址。
     */
    private String baseUrl = "https://pingcode.deepway.com/open";

    /**
     * OAuth2 授权类型。
     */
    private String grantType = "client_credentials";

    /**
     * OAuth2 Client ID。
     */
    private String clientId;

    /**
     * OAuth2 Client Secret。
     */
    private String clientSecret;

    /**
     * 缺陷链接模板，用 {id} 和 {identifier} 占位。
     */
    private String urlPattern = "https://pingcode.deepway.com/pjm/items/{id}?#{identifier}";

    /**
     * PingCode 项目 ID。
     */
    private String projectId;

    /**
     * PingCode 数据地址属性 key。
     */
    private String dataAddressPropertyKey;

    /**
     * PingCode 工作项类型 ID，用于查询属性定义。
     */
    private String workItemTypeId = "bug";

    /**
     * 数据同步开关。
     */
    private boolean syncEnabled = true;

    /**
     * 创建工单时是否分配责任人，默认开启，支持 Nacos 动态关闭。
     */
    private boolean assigneeEnabled = true;

    /**
     * 创建来源属性值，对应 PingCode 自定义属性 chuangjianlaiyuan。
     * 未配置时不写入该属性。
     */
    private String sourcePropertyValue;

    /**
     * 责任人（display_name）-> 逗号分隔 trigger id 列表。
     * 配置示例：adc.pingcode.owner-triggers.张三=trigger_a,trigger_b
     */
    private Map<String, String> ownerTriggers = new LinkedHashMap<>();

    /**
     * 将 ownerTriggers 反转为 trigger id -> 责任人 映射。
     * 同一 trigger 配置给多人时，按配置顺序第一个生效，重复配置输出 warn 日志。
     */
    public Map<String, String> getTriggerOwnerMapping() {
        Map<String, String> mapping = new LinkedHashMap<>();
        ownerTriggers.forEach((owner, triggers) -> {
            if (!StringUtils.hasText(triggers)) {
                return;
            }
            for (String triggerId : triggers.split(",")) {
                String trimmed = triggerId.trim();
                if (!StringUtils.hasText(trimmed)) {
                    continue;
                }
                String existing = mapping.putIfAbsent(trimmed, owner);
                if (existing != null && !existing.equals(owner)) {
                    log.warn("getTriggerOwnerMapping,trigger 重复配置责任人,triggerId={},keep={},ignore={}", trimmed, existing, owner);
                }
            }
        });
        return mapping;
    }
}
