package com.deepway.adc.data.management.service.datajob.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.cloud.context.config.annotation.RefreshScope;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * 数据作业配置属性
 */
@Data
@Component
@RefreshScope
@ConfigurationProperties(prefix = "adc.datajob")
public class DataJobProperties {

    private String ossBucketPrefix = "http://autodrive-data-loop-online01.bj.bcebos.com/";

    private Long reqJobLeastWaitDuration = 60 * 5L;

    /**
     * reqJob 分发兜底恢复阈值（秒）：状态为 WAIT 且 updateTime 超过该阈值，
     * 定时任务会补发 watch_dispatch MQ 消息。默认 600 秒。
     */
    private Long reqJobRecoveryStuckSeconds = 2* 600L;

    /**
     * job 下发重试阈值（秒）：状态为 WAIT 且 createTime 超过该阈值，
     * 定时任务会在本节点尝试通过 WS 重新下发。默认 30 秒。
     */
    private Long jobDeliveryRetryStuckSeconds = 30L;

    /**
     * job 下发超时天数：超过该天数仍处于 WAIT 状态的 job 将被标记为 FAIL，
     * 防止 Agent 永久离线导致无限重试。默认 5 天。
     */
    private Long jobDeliveryTimeoutDays = 5L;

    /**
     * FAIL reqJob 即时重试窗口天数：triggerDispatchByOnlineRawData 仅查询最近 N 天内
     * 创建的 FAIL reqJob 进行重试，防止历史失败任务堆积导致查询变慢。默认 7 天。
     */
    private Long failReqJobRetryDays = 7L;

    private Map<String, RetryDelayMqMessageConfig> jobStatusFollowConfigMap;

    private List<String> wsAuthTokens = new ArrayList<>();

    @Data
    public static class RetryDelayMqMessageConfig {
        boolean close;
        Long maxCount;
        Long maxDuration;
        Integer delaySec;
    }

    public RetryDelayMqMessageConfig getRetryDelayMqMessageConfig(String key) {
        return Optional.ofNullable(this.getJobStatusFollowConfigMap())
                .map(map -> map.get(key))
                .orElse(null);
    }
}
