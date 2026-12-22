package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/**
 * 标签修改确认失败明细 VO（批量确认逐条独立事务的失败项）。
 */
@Schema(description = "管理后台 - 标签修改确认失败明细 VO")
@Data
public class TagModifyConfirmFailureVO {

    @Schema(description = "记录ID", example = "1024")
    private Long id;

    @Schema(description = "标签编码（记录不存在时为 null）", example = "road_type")
    private String tagCode;

    @Schema(description = "标签新值（DELETE 或记录不存在时为 null）", example = "highway")
    private String tagValue;

    @Schema(description = "失败原因", example = "该记录已处理（非待确认状态），请勿重复操作")
    private String reason;
}
