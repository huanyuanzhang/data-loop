package com.deepway.adc.data.management.service.pipeline.clip;

import cn.hutool.core.util.StrUtil;
import com.deepway.adc.data.management.service.pipeline.BasePipelineRequest;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.util.List;

/**
 * 切Clip流水线请求
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class ClipPipelineRequest extends BasePipelineRequest {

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
     * 业务来源类型：PINGCODE
     */
    private String sourceType;

    /**
     * 业务来源ID（如PingCode编号 L4-1334）
     */
    private String sourceRefId;

    /**
     * 数据来源类型：RAW_DATA / SLICE_DATA
     */
    private String cutSourceType;

    /**
     * 数据来源ID（切片编号或原始数据编号，多个逗号分隔）
     */
    private String cutSourceId;

    /**
     * 锚点时间（13位毫秒时间戳，PingCode问题发生时间）
     */
    private Long anchorTimeNs;

    /**
     * clip存放的前缀路径 bos:/adc-data-process-prod/clips/{l2|l4}/采集日期/车辆id/
     */
    private String clipPrefixPath;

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
        if (StrUtil.isBlank(sourceType)) {
            throw new IllegalArgumentException("sourceType不能为空");
        }
        if (StrUtil.isBlank(cutSourceType)) {
            throw new IllegalArgumentException("cutSourceType不能为空");
        }
        if (StrUtil.isBlank(cutSourceId)) {
            throw new IllegalArgumentException("cutSourceId不能为空");
        }
    }
}
