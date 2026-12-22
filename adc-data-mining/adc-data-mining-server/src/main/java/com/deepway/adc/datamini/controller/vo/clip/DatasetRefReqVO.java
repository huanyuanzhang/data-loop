package com.deepway.adc.datamini.controller.vo.clip;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.AssertTrue;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * 数据集引用（datasetId 与 versionId 必须同时传入）
 */
@Schema(description = "数据集引用")
@Data
@NoArgsConstructor
@AllArgsConstructor
public class DatasetRefReqVO {

    @Schema(description = "数据集ID")
    private Long datasetId;

    @Schema(description = "数据集版本ID")
    private Long versionId;

    @Schema(description = "仅版本增量（查当前版本比上一个版本新增的数据）")
    private Boolean onlyVersionIncrement;

    @Schema(description = "版本发布时间")
    private String versionReleaseTime;

    @Schema(description = "clip 预热状态多选（NONE/PENDING/RUNNING/READY/FAILED，来自 ads_dm_dataset_item.preheat_status）")
    private List<String> clipPreheatStatusList;

    @Schema(description = "GT 预热状态条件列表（项间 OR，来自 ads_dm_dataset_item.gt_preheat_status）")
    private List<GtPreheatStatusConditionReqVO> gtPreheatStatusList;

    /**
     * 仅版本增量查询必须携带版本发布时间：缺失时无法限定 create_time 窗口，
     * 静默跳过会把增量查询放宽为整版本数据
     */
    @AssertTrue(message = "仅版本增量查询时 versionReleaseTime 不能为空")
    private boolean isVersionReleaseTimeRequiredWhenIncrementOnly() {
        return !Boolean.TRUE.equals(onlyVersionIncrement)
                || (versionReleaseTime != null && !versionReleaseTime.isBlank());
    }
}
