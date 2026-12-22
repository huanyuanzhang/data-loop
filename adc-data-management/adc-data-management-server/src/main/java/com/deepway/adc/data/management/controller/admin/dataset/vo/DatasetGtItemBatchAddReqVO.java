package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import lombok.Data;

import java.util.List;

@Schema(description = "管理后台 - GT 数据集按任务类型批量添加条目 Request VO")
@Data
public class DatasetGtItemBatchAddReqVO {

    @Schema(description = "任务类型（GT 数据集按 taskType 全局唯一，不存在时自动创建）", requiredMode = Schema.RequiredMode.REQUIRED, example = "traffic_light")
    @NotBlank(message = "任务类型不能为空")
    private String taskType;

    @Schema(description = "数据集编码（可选；传入时直接写入该数据集，跳过按 taskType 查找/自动创建）", example = "DS-CLIP-GT-traffic_light-20260909120000")
    private String datasetNo;

    @Schema(description = "条目列表", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotEmpty(message = "条目列表不能为空")
    @Valid
    private List<GtItem> items;

    @Schema(description = "管理后台 - GT 数据集条目 VO")
    @Data
    public static class GtItem {

        @Schema(description = "Clip 编号", requiredMode = Schema.RequiredMode.REQUIRED, example = "clip_001")
        @NotBlank(message = "clipNo 不能为空")
        private String clipNo;

        @Schema(description = "GT 导出产物地址（写入条目 storage_uri；可为空：产物未导出时先登记，后续带路径的调用会回填版本内空路径条目）", example = "bos://bucket/gt/traffic_light/clip_001")
        private String exportPath;

        @Schema(description = "交付日期（写入条目 payload.delivery_date；版本内已存在的同 clip 条目同步更新）", example = "2026-09-16")
        private String deliveryDate;

        @Schema(description = "GT 用途（随 gtPath 合并写入 clip.label_status 的 {taskType}.gtUsage；gtPath 为空时不写入）", example = "训练")
        private String gtUsage;
    }
}
