package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * 上传规则引擎的全局默认配置，引擎内各规则默认继承，可单条覆盖。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "管理后台 - 上传规则引擎全局默认配置")
public class UploadRuleDefaultsVO {

    @NotEmpty
    @Schema(description = "默认数据源/传感器 key 列表，如 vehicle_body、front_camera、lidar")
    private List<String> sensors;

    @Valid
    @Schema(description = "默认上传限制列表，空表示无限制按默认策略回传")
    private List<UploadRuleLimitVO> limits;

    @Valid
    @Schema(description = "默认生效周期，起止留空表示长期生效")
    private UploadRuleScheduleVO schedule;

    @Schema(description = "Topic 组禁止上传列表，多个 topic 用逗号分隔")
    private String topicBlacklist;

    @NotNull
    @Schema(description = "是否上传文件")
    private Boolean uploadFile;

    @NotNull
    @Schema(description = "是否记录事件")
    private Boolean recordEvent;

    @NotNull
    @Schema(description = "是否创建 PingCode 工单")
    private Boolean createPingcode;
}
