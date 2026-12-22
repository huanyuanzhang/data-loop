package com.deepway.adc.datamini.controller.vo.clip;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.io.Serializable;

/**
 * 排序请求
 */
@Data
@Schema(description = "排序请求")
public class SortReqVO implements Serializable {

    @Schema(description = "排序字段名", example = "startTime")
    private String field;

    @Schema(description = "排序方向（ASC / DESC）", example = "DESC")
    private String direction;
}
