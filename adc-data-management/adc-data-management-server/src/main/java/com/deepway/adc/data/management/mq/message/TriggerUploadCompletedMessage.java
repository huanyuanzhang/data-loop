package com.deepway.adc.data.management.mq.message;

import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 触发数据上传完成 MQ 消息
 */
@Data
public class TriggerUploadCompletedMessage {

    /**
     * 任务ID
     */
    private String taskId;

    /**
     * 事件ID
     */
    private String eventId;

    /**
     * 触发器ID
     */
    private String triggerId;

    /**
     * 触发器名称
     */
    private String triggerName;

    /**
     * 车辆ID
     */
    private String vehicleId;

    /**
     * 车架号
     */
    private String vin;

    /**
     * 触发时间
     */
    private LocalDateTime triggerTime;

    /**
     * 优先级：high/medium/low
     */
    private String priority;

    /**
     * pingCodeId
     */
    private String pingCodeId;

    /**
     * pingCode编码
     */
    private String pingCodeNo;

    /**
     * 文件列表
     */
    private List<FileItem> files;

    @Data
    public static class FileItem {

        /**
         * 文件路径
         */
        private String filePath;

        /**
         * 文件名称
         */
        private String fileName;

        /**
         * 文件类型
         */
        private String fileType;

        /**
         * 数据类型
         */
        private String dataType;

        /**
         * 文件大小，单位字节
         */
        private Long fileSize;

        /**
         * OSS路径
         */
        private String ossPath;

        /**
         * ETag
         */
        private String etag;

        /**
         * 校验和
         */
        private String checksum;

    }

}
