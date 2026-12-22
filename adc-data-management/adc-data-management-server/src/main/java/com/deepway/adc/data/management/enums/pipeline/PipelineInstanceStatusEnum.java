package com.deepway.adc.data.management.enums.pipeline;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 流水线实例状态枚举
 */
@Getter
@AllArgsConstructor
public enum PipelineInstanceStatusEnum {

    PENDING("pending", "待处理"),
    RUNNING("running", "运行中"),
    SUCCEEDED("succeeded", "成功"),
    FAILED("failed", "失败"),
    CANCELED("canceled", "已取消");

    /**
     * 状态值
     */
    private final String status;

    /**
     * 状态描述
     */
    private final String desc;

}
