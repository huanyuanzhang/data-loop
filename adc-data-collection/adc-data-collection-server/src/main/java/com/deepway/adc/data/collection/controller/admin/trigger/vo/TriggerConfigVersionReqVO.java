package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import jakarta.validation.constraints.NotEmpty;
import lombok.Data;

import java.util.List;
import java.util.Map;

@Data
public class TriggerConfigVersionReqVO {

    @NotEmpty
    private String configId;

    /**
     * 引用的规则版本列表，后端按 trigger_def_version 快照组装 config_json.triggers
     */
    @NotEmpty
    private List<TriggerDefRef> triggerRefs;

    /**
     * 全局配置，下发时填充 global_settings 字段
     */
    private Map<String, Object> globalSetting;

    /**
     * 信号源配置，下发时填充 signal_sources 字段
     */
    private Map<String, Object> signalSources;

    /**
     * 灰度发布规则，下发时填充 gray_release_rules 字段
     */
    private Map<String, Object> grayReleaseRules;

    private String comment;

}
