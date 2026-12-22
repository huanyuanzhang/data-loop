package com.deepway.adc.data.management.framework.rpc.mining;

import lombok.Data;

/**
 * 挖掘服务 - 挖掘任务最新轮次响应
 */
@Data
public class MiningLatestRoundResp {

    /**
     * 任务编号（业务唯一标识）
     */
    private String taskNo;

    /**
     * 任务名称
     */
    private String taskName;

    /**
     * 任务运行状态：PENDING / RUNNING / SUCCESS / FAILED
     */
    private String status;

    /**
     * 历史累计命中总数（所有轮次去重后的 clip 总量）
     */
    private Integer totalHitCount;

    /**
     * 当前总轮次号（每重跑 +1）
     */
    private Integer totalRounds;

    /**
     * 最新一轮详情；null 表示任务从未派发（PENDING 且轮次行未创建）
     */
    private MiningRoundDetailResp latestRound;

}
