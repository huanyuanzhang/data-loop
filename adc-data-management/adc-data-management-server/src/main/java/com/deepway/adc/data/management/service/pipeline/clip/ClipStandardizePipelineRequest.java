package com.deepway.adc.data.management.service.pipeline.clip;

import cn.hutool.core.util.StrUtil;
import com.deepway.adc.data.management.service.pipeline.BasePipelineRequest;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * Clip标准化流水线请求
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class ClipStandardizePipelineRequest extends BasePipelineRequest {

    private String pipelineId;

    /**
     * Clip业务编号
     */
    private String clipNo;

    /**
     * Clip原始片段路径
     */
    private String clipPath;

    /**
     * 租户ID（透传到流水线input，回调消费时用于区分租户）
     */
    private Long tenantId;

//    /**
//     * Clip开始时间戳（纳秒精度）
//     */
//    private Long startTimeNs;
//
//    /**
//     * Clip结束时间戳（纳秒精度）
//     */
//    private Long endTimeNs;

    @Override
    public String getPipelineId() {
        return pipelineId;
    }

    @Override
    protected void validate() {
        if (StrUtil.isBlank(clipNo)) {
            throw new IllegalArgumentException("clipNo不能为空");
        }
        if (StrUtil.isBlank(clipPath)) {
            throw new IllegalArgumentException("clipPath不能为空");
        }
    }
}
