package com.deepway.adc.data.management.framework.rpc.simulation;

import lombok.Data;

/**
 * 仿真平台预热接口触发请求
 */
@Data
public class SimPreheatTriggerReq {

    private String datasetNo;

    private String versionNo;

}
