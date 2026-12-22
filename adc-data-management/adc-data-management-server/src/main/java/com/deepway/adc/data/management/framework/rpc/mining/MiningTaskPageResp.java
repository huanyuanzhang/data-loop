package com.deepway.adc.data.management.framework.rpc.mining;

import lombok.Data;

import java.util.List;

/**
 * 挖掘服务 - 挖掘任务分页响应
 */
@Data
public class MiningTaskPageResp {

    /**
     * 当前页任务列表
     */
    private List<MiningTaskResp> list;

    /**
     * 总数
     */
    private Long total;

}
