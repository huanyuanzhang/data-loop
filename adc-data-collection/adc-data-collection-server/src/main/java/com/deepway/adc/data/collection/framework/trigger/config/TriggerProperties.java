package com.deepway.adc.data.collection.framework.trigger.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.cloud.context.config.annotation.RefreshScope;
import org.springframework.stereotype.Component;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Trigger 业务配置。
 */
@Component
@RefreshScope
@ConfigurationProperties(prefix = "adc.trigger")
@Data
public class TriggerProperties {

    /**
     * 配置下发 ACK 超时阈值，秒。
     */
    private long configDeliveryAckTimeoutSeconds = 30L;

    /**
     * 车辆心跳在离线 SLS 查询配置。
     */
    private VehicleHeartbeatSls vehicleHeartbeatSls = new VehicleHeartbeatSls();

    /**
     * 磁盘使用率告警配置。
     */
    private DiskAlert diskAlert = new DiskAlert();


    @Data
    public static class VehicleHeartbeatSls {

        /**
         * 是否启用车辆心跳 SLS 查询。
         */
        private boolean enabled;

        /**
         * SLS endpoint，例如 cn-hangzhou.log.aliyuncs.com。
         */
        private String endpoint;

        private String accessKeyId;

        private String accessKeySecret;

        private String project;

        private String logstore;

        /**
         * 默认查询最近多少小时的在离线切换。
         */
        private int defaultQueryHours = 24 * 7;

        /**
         * 单次最多返回多少条切换记录。
         */
        private int defaultLine = 100;

        /**
         * 是否倒序查询。
         */
        private boolean reverse = true;

    }

    @Data
    public static class DiskAlert {

        /**
         * 是否启用磁盘告警，默认关闭，Nacos 开启后生效。
         */
        private boolean enabled = false;

        /**
         * 磁盘使用率阈值百分比，超过此值的车辆触发告警。
         */
        private double thresholdPercent;

        /**
         * 钉钉群机器人 Webhook URL。
         */
        private String webhookUrl;

        /**
         * 需要监控的 VIN -> 钉钉 @ 手机号映射，多个手机号用英文逗号分隔。
         * 配置示例：adc.trigger.disk-alert.vehicle-owners."VIN001"=17682445864
         */
        private Map<String, String> vehicleOwners = new LinkedHashMap<>();

        /**
         * 同一辆车告警冷却时间（秒），默认 3600（1 小时）。
         */
        private long cooldownSeconds = 3600;

    }
}
