package com.deepway.adc.data.management.service.pipeline.clip;

import cn.hutool.core.util.StrUtil;
import com.deepway.adc.data.management.service.pipeline.BasePipelineRequest;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.util.List;

/**
 * 原始数据（bag/ebag）触发切 Clip 流水线请求
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class RawDataClipPipelineRequest extends BasePipelineRequest {

    private String pipelineId;

    /**
     * 车辆ID
     */
    private String vehicleId;

    /**
     * 采集日期YYYYMMDD
     */
    private String collectDate;

    /**
     * 输入路径列表
     */
    private List<String> inputPathList;

    /**
     * 业务来源类型：COLLECTION
     */
    private String sourceType;

    /**
     * 业务来源ID（如PingCode编号 L4-1334）
     */
    private String sourceRefId;

    /**
     * 数据来源类型：RAW_DATA
     */
    private String cutSourceType;

    /**
     * 数据来源ID（原始数据编号）
     */
    private String cutSourceId;

    /**
     * clip存放的前缀路径 bos:/adc-data-process-prod/clips/{l2|l4}/采集日期/车辆id/
     */
    private String clipPrefixPath;

    /**
     * 最小clip时长阈值（秒）
     */
    private Integer minTailDurationSec;

    /**
     * 数据类型：bag / ebag
     */
    private String dataType;

    /**
     * 租户ID（透传到流水线input，回调消费时用于区分租户）
     */
    private Long tenantId;

    @Override
    public String getPipelineId() {
        return pipelineId;
    }

    @Override
    protected void validate() {
        if (StrUtil.isBlank(vehicleId)) {
            throw new IllegalArgumentException("vehicleId不能为空");
        }
        if (StrUtil.isBlank(collectDate)) {
            throw new IllegalArgumentException("collectDate不能为空");
        }
        if (inputPathList == null || inputPathList.isEmpty()) {
            throw new IllegalArgumentException("inputPathList不能为空");
        }
        if (StrUtil.isBlank(dataType)) {
            throw new IllegalArgumentException("dataType不能为空");
        }
    }
}
