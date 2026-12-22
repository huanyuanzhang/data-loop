package com.deepway.adc.data.management.enums.dataset;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 数据集版本使用类型枚举（版本发布时指定，仿真类型触发预热）
 */
@Getter
@AllArgsConstructor
public enum DatasetVersionUseTypeEnum {

    SIMULATION("SIMULATION", "仿真"),

    REPLAY("REPLAY", "回灌");

    private final String type;

    private final String desc;

    /**
     * 按类型匹配（忽略大小写），未匹配返回 null
     */
    public static DatasetVersionUseTypeEnum valueOfUseType(String useType) {
        for (DatasetVersionUseTypeEnum e : values()) {
            if (e.type.equalsIgnoreCase(useType)) {
                return e;
            }
        }
        return null;
    }

}
