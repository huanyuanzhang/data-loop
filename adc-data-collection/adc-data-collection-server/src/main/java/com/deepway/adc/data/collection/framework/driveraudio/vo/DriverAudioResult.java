package com.deepway.adc.data.collection.framework.driveraudio.vo;

import lombok.Data;

/**
 * 语音平台通用响应包装。
 */
@Data
public class DriverAudioResult<T> {

    private String status;
    private String code;
    private String message;
    private T data;

}
