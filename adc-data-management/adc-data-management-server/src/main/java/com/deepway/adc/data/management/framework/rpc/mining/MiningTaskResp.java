package com.deepway.adc.data.management.framework.rpc.mining;

import lombok.Data;

/**
 * 挖掘服务 - 挖掘任务（分页列表项）
 */
@Data
public class MiningTaskResp {

    /**
     * 任务 ID
     */
    private Long id;

    /**
     * 任务编号
     */
    private String taskNo;

    /**
     * 任务名称
     */
    private String taskName;

    /**
     * 是否每日重跑
     */
    private Boolean dailyRerun;

    /**
     * 任务运行状态：PENDING / RUNNING / SUCCESS / FAILED
     */
    private String status;

    /**
     * 创建人
     */
    private String creator;

    /**
     * 历史累计命中总数（所有轮次去重）
     */
    private Integer totalHitCount;

    /**
     * 总轮次号
     */
    private Integer totalRounds;

    /**
     * 最新一轮新增数
     */
    private Integer latestIncrementCount;

    /**
     * 创建时间（毫秒时间戳）
     */
    private Long createTime;

    /**
     * 更新时间（毫秒时间戳）
     */
    private Long updateTime;

}
