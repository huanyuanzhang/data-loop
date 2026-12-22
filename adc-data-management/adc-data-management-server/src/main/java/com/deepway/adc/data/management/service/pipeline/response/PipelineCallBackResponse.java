package com.deepway.adc.data.management.service.pipeline.response;

import com.alibaba.fastjson.JSONObject;
import lombok.Data;

/**
 * 流水线回调 MQ 消息
 */
@Data
public class PipelineCallBackResponse {

    /**
     * 节点执行状态
     */
    private String status;

    /**
     * 节点ID
     */
    private String nodeId;

    /**
     * 节点输入参数
     */
    private JSONObject inputs;

    /**
     * 节点输出结果
     */
    private JSONObject outputs;

    /**
     * 节点名称
     */
    private String nodeName;

    /**
     * 流水线ID
     */
    private String pipelineId;

    /**
     * 错误信息
     */
    private String errorMessage;

    /**
     * 流水线实例编码
     */
    private String instanceCode;

    /**
     * 流水线任务ID
     */
    private Long pipelineTaskId;

    /**
     * 流水线实例ID
     */
    private Long pipelineInstanceId;

    /**
     * 流水线任务ID
     */
    private Long startedAtMs;

    /**
     * 流水线实例ID
     */
    private Long finishedAtMs;

}
