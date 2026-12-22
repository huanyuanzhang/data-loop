package com.deepway.adc.data.collection.mq.message;

import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/**
 * Trigger 上传完成 MQ 消息。
 * 上传任务全部完成后发送，携带任务信息、事件 ID 及上传文件详情列表。
 */
@Data
@Builder
public class TriggerUploadCompletedMessage {

    /**
     * 上传任务 ID
     */
    private String taskId;

    /**
     * 事件 ID
     */
    private String eventId;

    /**
     * 触发器 ID
     */
    private String triggerId;

    /**
     * 触发器名称
     */
    private String triggerName;

    /**
     * 车辆 ID (VIN)
     */
    private String vehicleId;
    /**
     * 车辆 VIN
     */
    private String vin;

    /**
     * 触发时间
     */
    private LocalDateTime triggerTime;

    /**
     * 事件优先级
     */
    private String priority;

    /**
     * PingCode 工单 ID
     */
    private String pingcodeId;

    /**
     * PingCode 工单编号
     */
    private String pingcodeNo;
    /**
     * 上传文件列表（仅包含上传成功的文件）
     */
    private List<FileInfo> files;

    /**
     * 上传文件信息
     */
    @Data
    @Builder
    public static class FileInfo {

        /**
         * 文件路径（车端原始路径）
         */
        private String filePath;

        /**
         * 文件名
         */
        private String fileName;

        /**
         * 文件类型
         */
        private String fileType;

        /**
         * 文件大小（字节）
         */
        private Long fileSize;

        /**
         * BOS 存储路径（bos://bucket/key）
         */
        private String ossPath;

        /**
         * ETag
         */
        private String etag;
    }

}
