package com.deepway.adc.datamini.enums;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 挖掘任务触发类型（随 MQ 消息与日志透传，不落库）。
 */
@Getter
@AllArgsConstructor
public enum MiningTaskTriggerTypeEnum {

    /** 首次创建触发。 */
    CREATE("CREATE", "创建触发"),

    /** 手动重跑或每日自动续跑触发。 */
    RERUN("RERUN", "重跑触发");

    private final String value;
    private final String description;

    /**
     * 按轮次号判定触发类型：首跑轮次恒为 1，轮次号大于 1 即为重跑。
     *
     * @param totalRounds 任务当前轮次号
     * @return 对应的触发类型
     */
    public static MiningTaskTriggerTypeEnum ofRound(int totalRounds) {
        return totalRounds > 1 ? RERUN : CREATE;
    }
}
