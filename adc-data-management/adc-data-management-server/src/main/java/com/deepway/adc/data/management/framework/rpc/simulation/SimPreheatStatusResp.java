package com.deepway.adc.data.management.framework.rpc.simulation;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.Data;

/**
 * 仿真平台预热任务状态响应数据（触发预热与查询预热状态返回同一任务对象）
 */
@Data
@JsonIgnoreProperties(ignoreUnknown = true)
public class SimPreheatStatusResp {

    private Long jobId;

    private String trigger;

    private String scopeType;

    private String scopeRef;

    /**
     * 预热状态：PENDING | RUNNING | SUCCEEDED | PARTIAL | FAILED | CANCELLED
     */
    private String status;

    private Integer total;

    private Integer done;

    private Integer failed;

    private Integer skipped;

    private Long bytesCopied;

    private Integer percent;

    private String error;

}
