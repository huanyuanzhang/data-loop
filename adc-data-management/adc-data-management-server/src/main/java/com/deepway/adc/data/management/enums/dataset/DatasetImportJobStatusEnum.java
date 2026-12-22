package com.deepway.adc.data.management.enums.dataset;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 数据集导入任务状态枚举
 */
@Getter
@AllArgsConstructor
public enum DatasetImportJobStatusEnum {

    PENDING("PENDING", "待执行"),
    QUEUED("QUEUED", "排队中（等待前序轮次导入完成）"),
    RUNNING("RUNNING", "执行中"),
    SUCCESS("SUCCESS", "成功"),
    FAILED("FAILED", "失败");

    private final String status;

    private final String desc;

}
