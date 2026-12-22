package com.deepway.adc.data.management.enums.viz;

import com.deepway.adc.data.management.enums.pipeline.PipelineInstanceStatusEnum;
import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 可视化数据转换状态枚举
 */
@Getter
@AllArgsConstructor
public enum VizConvertStatusEnum {

    PENDING("pending", "待处理"),
    PROCESSING("processing", "处理中"),
    COMPLETED("completed", "已完成"),
    UNKNOW("unknow", "未知"),
    FAILED("failed", "失败");

    /**
     * 状态值
     */
    private final String status;

    /**
     * 状态描述
     */
    private final String desc;

    /**
     * 根据流水线实例状态转换为可视化转换状态
     * @param pipelineStatus 流水线实例状态
     * @return 可视化转换状态
     */
    public static VizConvertStatusEnum fromPipelineStatus(PipelineInstanceStatusEnum pipelineStatus) {
        if (pipelineStatus == null) {
            return UNKNOW;
        }
        return switch (pipelineStatus) {
            case PENDING -> PENDING;
            case RUNNING -> PROCESSING;
            case SUCCEEDED -> COMPLETED;
            case FAILED, CANCELED -> FAILED;
            default -> UNKNOW;
        };
    }

}
