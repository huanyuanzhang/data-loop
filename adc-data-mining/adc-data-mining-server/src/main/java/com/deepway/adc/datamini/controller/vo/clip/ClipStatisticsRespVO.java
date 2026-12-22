package com.deepway.adc.datamini.controller.vo.clip;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * 统计响应
 */
@Schema(description = "Clip 统计响应")
@Data
@NoArgsConstructor
@AllArgsConstructor
public class ClipStatisticsRespVO {

    @Schema(description = "Clip 总数")
    private long clipCount;

    @Schema(description = "数据源执行明细")
    private List<SourceExecutionDetailRespVO> sourceExecutions;

}
