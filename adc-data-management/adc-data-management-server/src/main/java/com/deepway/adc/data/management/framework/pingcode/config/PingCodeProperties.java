package com.deepway.adc.data.management.framework.pingcode.config;

import com.deepway.adc.data.management.job.params.ComTimeParam;
import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.cloud.context.config.annotation.RefreshScope;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;
import java.util.stream.Collectors;
/**
 * PingCode 相关配置
 */
@Component
@RefreshScope
@ConfigurationProperties(prefix = "adc.pingcode")
@Data
public class PingCodeProperties {

    /**
     * PingCode API 基地址（私有部署）
     */
    private String baseUrl = "https://pingcode.deepway.com/open";

    /**
     * OAuth2 授权类型，固定 client_credentials
     */
    private String grantType = "client_credentials";

    /**
     * OAuth2 Client ID
     */
    private String clientId;

    /**
     * OAuth2 Client Secret
     */
    private String clientSecret;

    /**
     * 缺陷链接模板，用 {id} 和 {identifier} 占位
     */
    private String urlPattern = "https://pingcode.deepway.com/pjm/items/{id}?#{identifier}";

    /**
     * PingCode 项目 ID，用于非自动切片任务的存量业务。
     */
    private String projectId;

    /**
     * 自动切片任务同步的 PingCode 项目配置列表，每个项目为独立整体。
     */
    private List<ProjectConfig> projects = new ArrayList<>();

    /**
     * PingCode 数据地址属性 key。
     */
    private String dataAddressPropertyKey;

    /**
     * 数据同步定时任务开关，默认开启，Nacos 可热更新关闭
     */
    private boolean syncEnabled = true;

    /**
     * trigger 来源工作项同步开关，控制是否拉取 chuangjianlaiyuan 为 trigger 的工作项。
     * 默认开启，Nacos 可热更新关闭。
     */
    private boolean triggerSyncEnabled = true;

    /**
     * 定时同步 tui 工作项的默认时间范围参数。
     */
    private ComTimeParam tuiWorkItemsTimeParam = new ComTimeParam(6, 0, 0);

    /**
     * 根据 projectId 查找项目配置，未找到返回 null
     */
    public ProjectConfig findProject(String projectId) {
        if (projectId == null) return null;
        return projects.stream()
                .filter(p -> projectId.equals(p.getId()))
                .findFirst()
                .orElse(null);
    }

    /**
     * 获取所有项目 ID 列表
     */
    public List<String> getProjectIds() {
        return projects.stream().map(ProjectConfig::getId).collect(Collectors.toList());
    }

    /**
     * 判断指定项目是否开启异常标签
     */
    public boolean isExceptionLabelEnabled(String projectId) {
        ProjectConfig config = findProject(projectId);
        return config != null && config.isExceptionLabelEnabled();
    }

    /**
     * 获取指定项目的数据地址属性 key，未找到项目配置返回 null
     */
    public String getDataAddressPropertyKey(String projectId) {
        ProjectConfig config = findProject(projectId);
        return config != null ? config.getDataAddressPropertyKey() : null;
    }

    /**
     * 获取指定项目的异常标签属性 key，未找到项目配置返回 null
     */
    public String getExceptionLabelPropertyKey(String projectId) {
        ProjectConfig config = findProject(projectId);
        return config != null ? config.getExceptionLabelPropertyKey() : null;
    }

    /**
     * 单个 PingCode 项目配置
     */
    @Data
    public static class ProjectConfig {
        /**
         * 项目 ID
         */
        private String id;

        /**
         * 车辆属性字段名（如 ceshicheliangL4biandui）
         */
        private String vehiclePropertyKey;

        /**
         * 数据地址属性 key
         */
        private String dataAddressPropertyKey;

        /**
         * 切片异常标签属性 key
         */
        private String exceptionLabelPropertyKey;

        /**
         * bug级别属性 key（如 bugjibie）
         */
        private String bugLevelPropertyKey;

        /**
         * 是否开启切片异常标签自动匹配
         */
        private boolean exceptionLabelEnabled;
    }
}
