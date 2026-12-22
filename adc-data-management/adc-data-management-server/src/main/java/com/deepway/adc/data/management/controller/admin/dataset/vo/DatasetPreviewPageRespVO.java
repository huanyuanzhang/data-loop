package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

@Schema(description = "管理后台 - 新建数据集前预览分页 Response VO")
@Data
public class DatasetPreviewPageRespVO {

    @Schema(description = "来源类型：MINING | MANUAL", example = "MINING")
    private String sourceType;

    @Schema(description = "总数（用于分页器；MINING 为挖掘任务最新轮命中总数，MANUAL 为传入 clipNo 数）", example = "5000")
    private Long total;

    @Schema(description = "当前页码", example = "1")
    private Integer pageNo;

    @Schema(description = "每页条数", example = "50")
    private Integer pageSize;

    @Schema(description = "当前页 clip 列表（仅校验当前页）")
    private List<DatasetPreviewClipVO> clips;

}
