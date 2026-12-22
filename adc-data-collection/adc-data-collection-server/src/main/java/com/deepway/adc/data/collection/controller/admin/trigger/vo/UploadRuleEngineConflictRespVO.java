package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * 上传规则引擎冲突检测结果：两个引擎的适用车型、规则同时重叠且软件版本范围无法区分时，车端匹配不唯一。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "管理后台 - 上传规则引擎冲突 Response VO")
public class UploadRuleEngineConflictRespVO {

    @Schema(description = "冲突双方引擎 ID")
    private List<Long> engineIds;

    @Schema(description = "冲突双方引擎名称")
    private List<String> names;

    @Schema(description = "重叠的车型")
    private List<String> vehicleTypeOverlap;

    @Schema(description = "重叠的规则 ID（trigger_def.trigger_id）")
    private List<String> ruleOverlap;

    @Schema(description = "软件版本范围是否重叠：重叠则匹配不确定，不重叠则可区分")
    private Boolean softwareVersionOverlap;
}