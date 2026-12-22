package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.Map;

@Schema(description = "管理后台 - 数据集版本 clip 条目精简信息 RespVO")
@Data
public class DatasetItemSimpleRespVO {

    @Schema(description = "条目 ID", requiredMode = Schema.RequiredMode.REQUIRED, example = "1024")
    private Long itemId;

    @Schema(description = "clip ID（dm_clip.id，即条目关联的 clip 主键）", example = "32558")
    private Long clipId;

    @Schema(description = "条目编号", requiredMode = Schema.RequiredMode.REQUIRED, example = "CLIP_E2521_20260901")
    private String itemNo;

    @Schema(description = "clip 路径（BOS 地址）", example = "bos:/adc-data-process-prod/clips/l4/20260714/E2521_1042/clip_xxx/")
    private String bosUrl;

    @Schema(description = "PingCode 工作项编号（sourceType=PINGCODE 时取 source_ref_id，其余来源为空）", example = "L4-19106")
    private String pingCode;

    @Schema(description = "PingCode 工作项 ID（用于拼接跳转链接，未冗余时为空）", example = "10086")
    private String pingCodeId;

    @Schema(description = "标注任务类型 -> GT 路径（取自 GT 产物，仅返回 gtPath，无 GT 时为空对象）", example = "{\"GT\": \"bos:/adc-data-process-prod/gt/xxx/gt.json\"}")
    private Map<String, String> labelStatus;

}
