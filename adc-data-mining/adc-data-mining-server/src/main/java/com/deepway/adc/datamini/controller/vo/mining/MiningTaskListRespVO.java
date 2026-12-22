package com.deepway.adc.datamini.controller.vo.mining;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * 挖掘任务分页列表响应（6.5）
 */
@Data
@Schema(description = "挖掘任务分页列表响应")
public class MiningTaskListRespVO {

    @Schema(description = "任务列表")
    private List<MiningTaskRespVO> list;

    @Schema(description = "当前页码", example = "1")
    private Integer pageNum;

    @Schema(description = "每页条数", example = "20")
    private Integer pageSize;

    @Schema(description = "总记录数")
    private Long total;

    @Schema(description = "总页数")
    private Long totalPages;
}
