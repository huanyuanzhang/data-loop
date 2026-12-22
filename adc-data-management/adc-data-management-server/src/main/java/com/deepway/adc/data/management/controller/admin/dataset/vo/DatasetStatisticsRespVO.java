package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.Map;

@Schema(description = "管理后台 - 数据集列表统计 Response VO")
@Data
public class DatasetStatisticsRespVO {

    @Schema(description = "数据集总数")
    private Long totalCount;

    @Schema(description = "按状态分组的数据集数量，key=状态（ACTIVE/LOCKED/ARCHIVED…），value=数量")
    private Map<String, Long> statusCountMap;

    @Schema(description = "已发布（RELEASED）版本数")
    private Long releasedVersionCount;

    @Schema(description = "GT 数据集累计 Clip 数")
    private Long gtClipCount;

    @Schema(description = "GT 数据集涉及的标注项目数")
    private Integer gtProjectCount;
}
