package com.deepway.adc.datamini.controller.vo.clip;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;

/**
 * 源执行详情
 */
@Schema(description = "数据源执行明细")
@Data
@NoArgsConstructor
@AllArgsConstructor
public class SourceExecutionDetailRespVO implements Serializable {

    @Schema(description = "数据源名称", example = "metadata")
    private String sourceName;

    @Schema(description = "命中条数")
    private long hitCount;

    @Schema(description = "耗时（毫秒）")
    private long costMs;

    /** 布尔字段不带 is 前缀（规范 §10 / P3C）；Lombok 仍生成 isTimeout()，JSON 属性名前后都是 timeout，只有键序从末尾回到声明位 */
    @Schema(description = "是否超时")
    private boolean timeout;

    @Schema(description = "错误信息（正常时为 null）")
    private String errorMsg;

}
