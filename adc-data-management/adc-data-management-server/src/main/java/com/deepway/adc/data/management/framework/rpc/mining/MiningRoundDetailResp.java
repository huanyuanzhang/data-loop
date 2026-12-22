package com.deepway.adc.data.management.framework.rpc.mining;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 挖掘服务 - 挖掘任务最新轮次详情
 */
@Data
public class MiningRoundDetailResp {

    /**
     * 轮次号（版本号），从 1 开始递增
     */
    private Integer roundNo;

    /**
     * 本轮状态：RUNNING / SUCCESS / FAILED
     */
    private String status;

    /**
     * 本轮查询命中总数（含与历史重复的 clip）
     */
    private Integer hitCount;

    /**
     * 本轮新增数（去重后新写入的 clip 数）
     */
    private Integer incrementCount;

    /**
     * 本轮已处理的查询页数
     */
    private Integer pageCount;

    /**
     * 本轮开始执行时间
     */
    private LocalDateTime startTime;

    /**
     * 本轮结束时间；运行中为 null
     */
    private LocalDateTime endTime;

    /**
     * 失败原因；成功/运行中为 null
     */
    private String errorMsg;

}
