package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import com.deepway.adc.data.collection.enums.trigger.UploadRuleLimitAction;
import com.deepway.adc.data.collection.enums.trigger.UploadRuleLimitConditionType;
import com.deepway.adc.data.collection.enums.trigger.UploadRuleLimitLogic;
import com.deepway.adc.data.collection.enums.trigger.UploadRuleLimitPeriod;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * 上传规则引擎的一条上传限制：统计周期内次数/大小上限及超限处理。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "管理后台 - 上传规则引擎上传限制")
public class UploadRuleLimitVO {

    @Schema(description = "限制项标识，前端渲染用，后端原样保存")
    private String id;

    @NotNull
    @Schema(description = "多条件组合逻辑：and/or")
    private UploadRuleLimitLogic logic;

    @Valid
    @NotEmpty
    @Schema(description = "限制条件列表，至少包含次数或大小其一")
    private List<Condition> conditions;

    @NotNull
    @Schema(description = "统计周期：day/week/month")
    private UploadRuleLimitPeriod period;

    @NotNull
    @Schema(description = "超限处理：reject 跳过回传 / degrade 降级为必要文件")
    private UploadRuleLimitAction onExceed;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @Schema(description = "管理后台 - 上传限制条件")
    public static class Condition {

        @NotNull
        @Schema(description = "条件类型：count 次数 / size 大小")
        private UploadRuleLimitConditionType type;

        @NotNull
        @Min(1)
        @Schema(description = "上限值，最小 1")
        private Integer value;

        @Schema(description = "单位：count 为「次」，size 为「GB」")
        private String unit;
    }
}
