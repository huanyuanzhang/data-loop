package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import com.deepway.adc.data.collection.enums.trigger.UploadRuleOverrideMode;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * 上传规则引擎内选择的一条规则，通过 triggerId 关联 trigger_def 规则定义（名称等展示信息从规则定义查）；
 * 默认继承引擎全局配置，可按 section 单独覆盖。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "管理后台 - 上传规则引擎规则实例")
public class UploadRuleItemVO {

    @NotBlank
    @Schema(description = "关联的规则 ID，取值 trigger_def.trigger_id")
    private String triggerId;

    @Valid
    @Schema(description = "对全局默认配置的覆盖配置，各 section 独立选择跟随全局或自定义")
    private Override ovr;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @Schema(description = "管理后台 - 规则覆盖配置")
    public static class Override {

        @Valid
        @Schema(description = "传感器/数据源覆盖")
        private SensorOverride sen;

        @Valid
        @Schema(description = "上传限制覆盖")
        private LimitOverride lim;

        @Valid
        @Schema(description = "生效周期覆盖")
        private ScheduleOverride sch;

        @Valid
        @Schema(description = "其他配置覆盖（topic 黑名单与三个开关）")
        private ExtOverride ext;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @Schema(description = "管理后台 - 传感器/数据源覆盖")
    public static class SensorOverride {

        @NotNull
        @Schema(description = "覆盖模式：global 跟随全局 / custom 自定义")
        private UploadRuleOverrideMode mode;

        @Schema(description = "自定义时的数据源 key 列表，mode=custom 时必填")
        private List<String> sensors;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @Schema(description = "管理后台 - 上传限制覆盖")
    public static class LimitOverride {

        @NotNull
        @Schema(description = "覆盖模式：global 跟随全局 / custom 自定义")
        private UploadRuleOverrideMode mode;

        @Valid
        @Schema(description = "自定义时的上传限制列表，mode=custom 时生效")
        private List<UploadRuleLimitVO> limits;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @Schema(description = "管理后台 - 生效周期覆盖")
    public static class ScheduleOverride {

        @NotNull
        @Schema(description = "覆盖模式：global 跟随全局 / custom 自定义")
        private UploadRuleOverrideMode mode;

        @Valid
        @Schema(description = "自定义时的生效周期，mode=custom 时生效")
        private UploadRuleScheduleVO schedule;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @Schema(description = "管理后台 - 其他配置覆盖")
    public static class ExtOverride {

        @NotNull
        @Schema(description = "覆盖模式：global 跟随全局 / custom 自定义")
        private UploadRuleOverrideMode mode;

        @Schema(description = "Topic 组禁止上传列表，多个 topic 用逗号分隔")
        private String topicBlacklist;

        @Schema(description = "是否上传文件")
        private Boolean uploadFile;

        @Schema(description = "是否记录事件")
        private Boolean recordEvent;

        @Schema(description = "是否创建 PingCode 工单")
        private Boolean createPingcode;
    }
}
