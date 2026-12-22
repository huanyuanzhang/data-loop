package com.deepway.adc.data.collection.framework.driveraudio.vo;

import lombok.Data;

/**
 * 语音平台录音记录项。
 */
@Data
public class DriverAudioRecordVO {

    private String vin;
    private String startTime;
    private String endTime;
    private Integer triggerType;
    private Integer platoonState;
    private Integer vehicleRole;
    private String durationDisplay;
    private String fileSizeDisplay;
    /**
     * 录音文件名
     */
    private String fileName;
    /**
     * 目标 BOS 对象 Key（转存成功后有值）
     */
    private String destObjectKey;

    /**
     * BOS 预签名下载地址
     */
    private String downloadUrl;

}
