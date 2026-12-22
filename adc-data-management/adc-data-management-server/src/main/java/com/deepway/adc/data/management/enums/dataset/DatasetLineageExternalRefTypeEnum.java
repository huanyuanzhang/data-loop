package com.deepway.adc.data.management.enums.dataset;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 数据集血缘外部引用类型枚举
 */
@Getter
@AllArgsConstructor
public enum DatasetLineageExternalRefTypeEnum {

    ANNOTATION_TASK("ANNOTATION_TASK", "标注任务"),
    TRAINING_JOB("TRAINING_JOB", "训练作业"),
    EVAL_JOB("EVAL_JOB", "评测作业"),
    SIM_JOB("SIM_JOB", "仿真作业"),
    MINING_JOB("MINING_JOB", "挖掘作业");

    private final String type;

    private final String desc;

}
