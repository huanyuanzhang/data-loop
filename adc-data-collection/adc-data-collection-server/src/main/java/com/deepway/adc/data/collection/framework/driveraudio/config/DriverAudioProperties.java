package com.deepway.adc.data.collection.framework.driveraudio.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.cloud.context.config.annotation.RefreshScope;
import org.springframework.stereotype.Component;

/**
 * 驾驶员语音平台配置。
 * <p>
 * 用于调用 autodrive-data-platform 的驾驶员录音查询接口，
 * 根据事件的车辆与触发时间匹配对应的语音文件。
 */
@Component
@ConfigurationProperties(prefix = "adc.driver-audio")
@RefreshScope
@Data
public class DriverAudioProperties {

    /**
     * 语音平台 API 网关域名，如 https://iov-admin-gw-test02.api.deepway.com。
     */
    private String baseUrl;

    /**
     * 匹配时间窗口（秒）：以事件 triggerTime 为中心，前后各扩展该秒数查询语音记录。
     */
    private int matchWindowSeconds = 30;

    /**
     * 匹配保留天数：仅对该天数内创建的事件执行语音匹配，避免处理过旧数据。
     */
    private int matchRetentionDays = 1;

    /**
     * 单次定时任务匹配的最大事件数（取最近 N 条未匹配事件）。
     */
    private int matchBatchSize = 100;

    /**
     * 语音文件存储的 BOS 桶名，用于生成预签名下载地址。
     */
    private String destBucket;

}