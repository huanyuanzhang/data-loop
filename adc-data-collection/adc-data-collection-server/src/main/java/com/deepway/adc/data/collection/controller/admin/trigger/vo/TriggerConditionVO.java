package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * Trigger 触发条件
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TriggerConditionVO {

    private String logic;

    private List<TriggerConditionRule> rules;

    /**
     * 单条触发规则
     */
    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class TriggerConditionRule {

        private String signal;

        private String operator;

        private Object value;

        @JsonProperty("duration_ms")
        private Integer durationMs;
    }
}
