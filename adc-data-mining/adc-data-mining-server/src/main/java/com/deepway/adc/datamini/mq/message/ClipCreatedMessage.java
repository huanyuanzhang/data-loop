package com.deepway.adc.datamini.mq.message;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

import java.util.Map;

/**
 * ClipCreated 事件消息体（流水线平台 pipeline_item_finished 报文，判定所需属性由服务回查 dm_clip）
 */
@Data
public class ClipCreatedMessage {

    /** 事件类型（pipeline_item_finished） */
    @JsonProperty("event_type")
    private String eventType;

    /** 流水线名称（如 clip_standardize） */
    @JsonProperty("pipeline_name")
    private String pipelineName;

    /** 任务项执行状态（如 SUCCEEDED） */
    private String status;

    /**
     * 任务项输入（值结构随上游流水线自由演化，如 alignment_profiles 可为数组，故用 Object 承载）
     */
    private Map<String, Object> inputs;

    /** 任务项输出（clip 产出结果，值结构同 inputs 不限定为字符串） */
    private Map<String, Object> outputs;

    /** 上游业务编号（dm_clip.clip_no），取自 outputs.clip_no */
    public String getClipNo() {
        if (outputs == null) {
            return null;
        }
        Object clipNo = outputs.get("clip_no");
        return clipNo == null ? null : String.valueOf(clipNo);
    }
}
