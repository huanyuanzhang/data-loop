package com.deepway.adc.data.management.service.pipeline.datasetsync;

import cn.hutool.core.util.StrUtil;
import com.deepway.adc.data.management.service.pipeline.BasePipelineRequest;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 数据集跨云同步流水线请求（入参契约见 docs/dataset-cross-cloud-sync-pipeline-contract.md §1）
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class DatasetSyncPipelineRequest extends BasePipelineRequest {

    private String pipelineId;

    /**
     * 租户ID（判定接口从 body 取、MQ 消息原样回传）
     */
    private Long tenantId;

    /**
     * 平台同步任务主键（十进制字符串，MQ 上报按它关联）
     */
    private String taskId;

    /**
     * 第几次尝试（同任务重试 attempt+1）；提交幂等 + MQ 迟到消息拦截
     */
    private Integer attempt;

    /**
     * 目标区域：ALIYUN_OSS / CHANGXING_SEAWEEDFS
     */
    private String targetRegion;

    /**
     * 数据集编码
     */
    private String datasetNo;

    /**
     * 版本编号（v1/v2…）
     */
    private String versionNo;

    /**
     * items.parquet 所在的版本目录地址（传到上一级，不带文件名）
     */
    private String datasetUri;

    /**
     * 目标桶（由源资产桶经目标区域 bucketMapping 映射得到，节点二直接写入该桶）
     */
    private String targetBucket;

    @Override
    public String getPipelineId() {
        return pipelineId;
    }

    @Override
    protected void validate() {
        if (tenantId == null) {
            throw new IllegalArgumentException("tenantId不能为空");
        }
        if (StrUtil.isBlank(taskId)) {
            throw new IllegalArgumentException("taskId不能为空");
        }
        if (attempt == null) {
            throw new IllegalArgumentException("attempt不能为空");
        }
        if (StrUtil.isBlank(targetRegion)) {
            throw new IllegalArgumentException("targetRegion不能为空");
        }
        if (StrUtil.isBlank(datasetNo)) {
            throw new IllegalArgumentException("datasetNo不能为空");
        }
        if (StrUtil.isBlank(versionNo)) {
            throw new IllegalArgumentException("versionNo不能为空");
        }
        if (StrUtil.isBlank(datasetUri)) {
            throw new IllegalArgumentException("datasetUri不能为空");
        }
        if (StrUtil.isBlank(targetBucket)) {
            throw new IllegalArgumentException("targetBucket不能为空");
        }
    }
}
