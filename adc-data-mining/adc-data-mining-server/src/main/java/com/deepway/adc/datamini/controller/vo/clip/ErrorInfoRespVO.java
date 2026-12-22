package com.deepway.adc.datamini.controller.vo.clip;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;

/**
 * 错误信息（双码结构：数字错误码 + 业务错误码）
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "错误信息")
public class ErrorInfoRespVO implements Serializable {

    @Schema(description = "数字错误码", example = "10003")
    private String errorCode;

    @Schema(description = "业务错误码", example = "source_timeout:metadata")
    private String businessCode;

    @Schema(description = "错误描述", example = "数据源 metadata 查询超时")
    private String message;

}
