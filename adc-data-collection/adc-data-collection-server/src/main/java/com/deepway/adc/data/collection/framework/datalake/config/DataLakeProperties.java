package com.deepway.adc.data.collection.framework.datalake.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 数据入湖配置。
 */
@Component
@ConfigurationProperties(prefix = "adc.data-lake")
@Data
public class DataLakeProperties {

    /**
     * RocketMQ Topic。
     */
    private String mqTopic = "adc_dm_data_lake_event_test";

    /**
     * 消费者分组。
     */
    private String mqConsumerGroup = "CID-ADC-DC-GROUP-TEST";

    /**
     * 切片数据创建 Tag。
     */
    private String mqTagSliceDataCreate = "slice-data-create";

    /**
     * 切片数据已创建 Tag。
     */
    private String mqTagSliceDataCreated = "slice-data-created";

    /**
     * 原始数据创建 Tag。
     */
    private String mqTagRawDataCreate = "raw-data-create";

    /**
     * 原始数据已创建 Tag。
     */
    private String mqTagRawDataCreated = "raw-data-created";

    /**
     * Trigger 上传完成 Tag。
     */
    private String mqTagTriggerUploadCompleted = "trigger-upload-completed";

    /**
     * CLIP 标准化回调消费者是否启用。关掉可在本地/排障时不拉取消息。
     */
    private boolean mqClipTagEnabled = true;

    /**
     * CLIP 标准化回调瞬时错误最大重投次数，超过后置 FAILED 停止重投，避免坏消息无限循环。
     */
    private int mqClipTagMaxRetry = 16;

    /**
     * 场景默认租户编号。
     */
    private Long defaultTenantId = 1L;

}
