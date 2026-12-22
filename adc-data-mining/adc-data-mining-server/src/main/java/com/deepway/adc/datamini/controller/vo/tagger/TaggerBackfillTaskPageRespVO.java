package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * 补扫作业分页列表响应（total + rows；行结构与作业详情一致但不带分段明细）。
 */
@Data
@Schema(description = "补扫作业分页列表响应")
public class TaggerBackfillTaskPageRespVO {

    @Schema(description = "符合条件的总记录数")
    private long total;

    @Schema(description = "当前页作业行列表（按创建时间倒序；分段明细走详情接口）")
    private List<TaggerBackfillTaskRespVO> rows;
}
