package com.deepway.adc.data.management.enums.dataset;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 版本副本状态枚举（严格两态；「同步中」是任务状态，不进副本枚举）
 */
@Getter
@AllArgsConstructor
public enum DatasetVersionReplicaStatusEnum {

    NOT_AVAILABLE("NOT_AVAILABLE", "未就绪"),
    AVAILABLE("AVAILABLE", "可用");

    private final String status;

    private final String desc;
}
