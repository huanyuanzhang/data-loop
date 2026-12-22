package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 上传规则引擎 Response VO，列表与详情共用。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "管理后台 - 上传规则引擎 Response VO")
public class UploadRuleEngineRespVO {

    @Schema(description = "引擎主键 ID")
    private Long id;

    @Schema(description = "引擎名称")
    private String name;

    @Schema(description = "是否启用")
    private Boolean enabled;

    @Schema(description = "适用车型列表")
    private List<String> vehicleTypes;

    @Schema(description = "适用软件版本范围")
    private UploadRuleSoftwareVersionVO softwareVersion;

    @Schema(description = "全局默认配置")
    private UploadRuleDefaultsVO defaults;

    @Schema(description = "选择的规则列表")
    private List<UploadRuleItemVO> rules;

    @Schema(description = "规则条数")
    private Integer ruleCount;

    @Schema(description = "创建人")
    private String creator;

    @Schema(description = "更新人")
    private String updater;

    @Schema(description = "创建时间")
    private LocalDateTime createTime;

    @Schema(description = "更新时间")
    private LocalDateTime updateTime;
}
