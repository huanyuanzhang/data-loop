package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

@Schema(description = "管理后台 - 数据集版本 clip 条目游标分页 RespVO")
@Data
public class DatasetItemClipCursorRespVO {

    @Schema(description = "当前页 clip 条目列表", requiredMode = Schema.RequiredMode.REQUIRED)
    private List<DatasetItemSimpleRespVO> list;

    @Schema(description = "下一页游标（上一批最后一条的 itemId），null 表示已取完全部数据", requiredMode = Schema.RequiredMode.REQUIRED, example = "2048")
    private Long nextCursor;

    @Schema(description = "新增基线版本号：addedOnly=true 时返回用于比对的上一版本号，无上一版本时为 null", example = "v2")
    private String baselineVersionNo;

    @Schema(description = "新增基线版本 ID：addedOnly=true 时返回用于比对的上一版本 ID，无上一版本时为 null", example = "1023")
    private Long baselineVersionId;

    @Schema(description = "新增基线版本发布时间：addedOnly=true 时返回用于比对的上一版本发布时间，无上一版本时为 null", example = "2026-09-11T10:00:00")
    private LocalDateTime baselineReleaseTime;

}
