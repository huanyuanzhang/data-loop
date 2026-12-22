package com.deepway.adc.data.management.framework.rpc.simulation;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.Data;

/**
 * 仿真平台接口统一响应包装：
 * {"success":true,"code":"SUCCESS","message":"OK","data":{...},"timestamp":...,"requestId":...}
 */
@Data
@JsonIgnoreProperties(ignoreUnknown = true)
public class SimPreheatResult<T> {

    private Boolean success;

    /**
     * 业务码：SUCCESS 表示成功
     */
    private String code;

    private String message;

    private T data;

    public boolean isOk() {
        return Boolean.TRUE.equals(success) || "SUCCESS".equalsIgnoreCase(code);
    }

}
