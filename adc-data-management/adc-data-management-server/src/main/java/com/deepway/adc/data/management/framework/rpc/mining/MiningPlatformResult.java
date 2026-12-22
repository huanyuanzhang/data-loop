package com.deepway.adc.data.management.framework.rpc.mining;

import lombok.Data;

/**
 * 挖掘服务通用响应包装（占位）
 */
@Data
public class MiningPlatformResult<T> {

    /**
     * 业务状态码：0 表示成功
     */
    private Integer code;

    private String message;

    private T data;

    public boolean isSuccess() {
        return code != null && code == 0;
    }

}
