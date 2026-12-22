package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import lombok.Data;

import java.util.List;

/**
 * 车端主动获取待上传文件列表请求（trigger.upload.files）。
 * <p>
 * 上传模块重启、进程异常恢复或本地任务缓存失效时，车端发起该请求拉取仍需上传的任务与文件。
 */
@Data
public class TriggerUploadFilesReqVO {

    /**
     * 车辆底盘号，取 Kafka 消息外层 vin，与 trigger_upload_task.vehicle_id 对应。
     */
    private String vehicleId;

    /**
     * 指定任务；为空表示拉取该车全部未完成任务。
     */
    private List<String> taskIds;

    /**
     * 本次最多返回任务数，避免一次响应过大。
     */
    private Integer maxTasks;

    /**
     * 请求原因，如 upload_agent_restart、cache_lost、manual_retry。
     */
    private String reason;

    /**
     * 上行消息 message_id（来自 header.message_id），下行时通过信封 tid 回传供车端关联请求。
     * 非 API 字段，仅 Kafka 消费链路内部填充。
     */
    private String upstreamMessageId;

}
