package com.deepway.adc.data.management.mq.message;

import lombok.Data;

import java.util.List;

/**
 * 切片数据解压完成消息
 */
@Data
public class SliceDataUnzipMessage {

    private String eventType;

    private String bucket;

    private String sliceInfoPath;

    private List<UnzipFileInfo> files;

    private String status;

    private Long timestamp;

    private String errorCode;

    private String errorMessage;

    @Data
    public static class UnzipFileInfo {
        private String sourceZip;
        private String targetDir;
        private String status;
        private Long fileSize;
    }
}
