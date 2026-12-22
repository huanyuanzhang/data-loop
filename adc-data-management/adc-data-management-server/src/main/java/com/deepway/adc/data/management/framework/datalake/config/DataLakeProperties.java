package com.deepway.adc.data.management.framework.datalake.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 数据入湖配置
 */
@Component
@ConfigurationProperties(prefix = "adc.data-lake")
@Data
public class DataLakeProperties {

    /**
     * RocketMQ Topic
     */
    private String mqTopic = "adc_dm_data_lake_event_test";

    /**
     * 消费者分组
     */
    private String mqConsumerGroup = "CID-ADC-DM-GROUP";

    /**
     * 切片数据创建 Tag
     */
    private String mqTagSliceDataCreate = "slice-data-create";

    /**
     * 切片数据已创建 Tag
     */
    private String mqTagSliceDataCreated = "slice-data-created";

    /**
     * 原始数据创建 Tag
     */
    private String mqTagRawDataCreate = "raw-data-create";

    /**
     * 原始数据已创建 Tag
     */
    private String mqTagRawDataCreated = "raw-data-created";

    /**
     * 切片数据解压完成 Tag
     */
    private String mqTagSliceDataUnzip = "slice-data-unzip";

    /**
     * MCAP转换流水线创建 Tag
     */
    private String mqTagMcapConvertPipelineCreate = "mcap-convert-pipeline-create";

    /**
     * 可视化数据已创建 Tag
     */
    private String mqTagVizDataCreated = "viz-data-created";

    /**
     * 场景默认租户编号
     */
    private Long defaultTenantId = 1L;

    /**
     * L2 数据租户编号（入湖路径包含 l2 时使用）
     */
    private Long l2TenantId = 2L;

    /**
     * L4 数据租户编号（入湖路径包含 l4 时使用）
     */
    private Long l4TenantId = 1L;

    /**
     * 切Clip流水线回调Tag
     */
    private String mqTagClipSegmentCallBack = "clip-segment-callback";

    /**
     * Clip标准化流水线回调Tag
     */
    private String mqTagClipStandardizeCallBack = "clip-standardize-callback";

    /**
     * Clip 产物注册Tag（仅登记流水线产物，不改 Clip 状态）
     */
    private String mqTagClipArtifactRegister = "clip-artifact-register";
    /**
     * ebag合包流水线回调tag
     */
    public String mqTagEbagMergePipelineCallBack = "trigger_ebag_merge";
    /**
     * trigger事件文件全部上传完成通知tag
     */
    public String mqTagTriggerUploadCompleted = "trigger-upload-completed";

    /**
     * Clip 标注验收 GT 拷贝（异步任务）tag
     */
    private String mqTagClipGtCopy = "clip-gt-artifact";

    /**
     * 数据集跨云同步 Clip 终态上报 tag
     */
    private String mqTagDatasetSyncProgress = "dataset-sync";
}
