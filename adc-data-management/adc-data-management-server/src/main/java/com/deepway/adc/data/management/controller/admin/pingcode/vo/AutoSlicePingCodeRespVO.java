package com.deepway.adc.data.management.controller.admin.pingcode.vo;

import lombok.Data;

import java.io.Serializable;

/**
 * 自动切片 - 更新或创建 PingCode 工作项响应体
 */
@Data
public class AutoSlicePingCodeRespVO implements Serializable {

    private static final long serialVersionUID = 1L;

    /**
     * 操作结果描述
     */
    private String message;

    /**
     * 源 PingCode 编号
     */
    private String sourceIdentifier;

    /**
     * 新创建的 PingCode 编号（仅 createNew=true 时有值）
     */
    private String newIdentifier;
}
