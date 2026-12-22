package com.deepway.adc.data.management.controller.admin.pingcode.vo;

import jakarta.validation.constraints.NotBlank;
import lombok.Data;

import java.io.Serializable;

/**
 * 自动切片 - 更新或创建 PingCode 工作项请求体
 */
@Data
public class AutoSlicePingCodeReqVO implements Serializable {

    private static final long serialVersionUID = 1L;

    /**
     * PingCode 编号（如 BUG-123），必填
     */
    @NotBlank(message = "PingCode 编号不能为空")
    private String identifier;

    /**
     * 问题发生时间，秒级时间戳（非必填）
     */
    private Long issueTime;

    /**
     * 问题发生时间偏差秒数，正值表示加、负值表示减（非必填）
     */
    private Integer timeDeviationSeconds;

    /**
     * 是否创建新的 PingCode 工作项（非必填，默认 false）
     * <p>
     * true: 复制源工作项属性（不含数据地址），更新问题发生时间，创建新工作项
     * false: 仅更新源工作项的问题发生时间
     */
    private Boolean createNew;
}
