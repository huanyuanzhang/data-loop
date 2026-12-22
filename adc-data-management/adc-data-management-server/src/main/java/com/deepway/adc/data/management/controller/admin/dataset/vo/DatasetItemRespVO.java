package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

@Schema(description = "管理后台 - 数据集条目 Response VO")
@Data
public class DatasetItemRespVO {

    @Schema(description = "主键", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    private Long id;

    @Schema(description = "数据集 ID")
    private Long datasetId;

    @Schema(description = "版本 ID")
    private Long versionId;

    @Schema(description = "条目类型：CLIP | SLICE_DATA")
    private String itemType;

    @Schema(description = "条目引用 ID")
    private Long itemRefId;

    @Schema(description = "条目编号")
    private String itemNo;

    @Schema(description = "状态：AVAILABLE | EXPIRED")
    private String status;

    @Schema(description = "条目校验和")
    private String itemChecksum;

    @Schema(description = "负载数据（JSONB）")
    private String payload;

    @Schema(description = "存储 URI")
    private String storageUri;

    @Schema(description = "发布日期（版本发布日期，yyyyMMdd；未发布/新复制为空）", example = "20260911")
    private String pt;

    @Schema(description = "clip 预热状态（仿真平台）：NONE | PENDING | RUNNING | READY | FAILED，未预热为空")
    private String preheatStatus;

    @Schema(description = "GT 预热状态（JSONB）：key=labelType(task_type)，value={\"status\":\"READY\",\"error\":null}")
    private String gtPreheatStatus;

    @Schema(description = "创建人（登录用户 ID；机器调用为空）", example = "1024")
    private String creator;

    @Schema(description = "创建人名称", example = "张三")
    private String creatorName;

    @Schema(description = "创建时间")
    private LocalDateTime createTime;
}
