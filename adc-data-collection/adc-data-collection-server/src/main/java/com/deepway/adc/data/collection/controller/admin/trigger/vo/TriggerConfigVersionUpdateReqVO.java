package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import com.deepway.adc.data.collection.enums.trigger.TriggerConfigVersionStatus;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;
import java.util.Map;

@Data
@Schema(description = "管理后台 - Trigger 配置版本更新 Request VO")
public class TriggerConfigVersionUpdateReqVO {

    @Schema(description = "版本状态：draft/active/released/rolling_back/archived，不传表示不修改", example = "draft")
    private TriggerConfigVersionStatus status;

    @Schema(description = "备注，不传表示不修改")
    private String comment;

    @Schema(description = "全局配置，不传表示不修改，修改后会同步到 config_json.global_settings 并重算 checksum")
    private Map<String, Object> globalSetting;

    @Schema(description = "信号源配置，不传表示不修改，修改后会同步到 config_json.signal_sources 并重算 checksum")
    private Map<String, Object> signalSources;

    @Schema(description = "灰度发布规则，不传表示不修改，修改后会同步到 config_json.gray_release_rules 并重算 checksum")
    private Map<String, Object> grayReleaseRules;

    @Schema(description = "引用的规则版本列表，不传表示不修改，修改后按规则版本快照重建 config_json.triggers 并重算 checksum")
    private List<TriggerDefRef> triggerRefs;

    @Schema(description = "完整 configJson，不传表示不修改。传入后整体替换，并同步 global_settings/signal_sources/gray_release_rules 三段配置列，重算 checksum")
    private Map<String, Object> configJson;

}
