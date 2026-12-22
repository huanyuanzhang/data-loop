package com.deepway.adc.data.collection.mq.message.tagging;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

import java.io.Serializable;

/**
 * CLIP 标准化回调消息（topic=adc_dm_data_lake_event_prod，tag=clip-standardize-callback）。
 *
 * <p>字段严格对齐 clip_standardize 流水线 {@code pipeline_item_finished} 事件的真实报文，只建模本链路用得到的部分，
 * 其余（artifacts 89 项、alignment_profiles、missing_topics 等大块）用 {@code @JsonIgnoreProperties(ignoreUnknown=true)} 忽略。
 * CLIP 全名同时出现在 item_key、inputs.clip_no、outputs.clip_no 三处，正常应完全一致；
 * 消费侧以 item_key 为准并与另两处交叉校验，不一致判永久性失败，绝不静默取其一，避免用错名字打错标。</p>
 */
@Data
@JsonIgnoreProperties(ignoreUnknown = true)
public class ClipStandardizeCallbackMessage implements Serializable {

    /** 流水线条目成功的 status 值，仅此值触发匹配；其余（FAILED 等）跳过。 */
    public static final String STATUS_SUCCEEDED = "SUCCEEDED";

    /** 事件类型，本链路只处理 pipeline_item_finished。 */
    @JsonProperty("event_type")
    private String eventType;

    /** 流水线名，如 clip_standardize，落台账 clip_source。 */
    @JsonProperty("pipeline_name")
    private String pipelineName;

    /** 流水线实例ID，链路追踪用。 */
    @JsonProperty("pipeline_instance_id")
    private Long pipelineInstanceId;

    /** 流水线运行编码，如 pipe_run_20260917151952978 */
    @JsonProperty("instance_code")
    private String instanceCode;

    /** 任务实例ID，链路追踪用。 */
    @JsonProperty("task_instance_id")
    private Long taskInstanceId;

    /** CLIP 全名（顶层权威标识），本链路匹配的主键来源。 */
    @JsonProperty("item_key")
    private String itemKey;

    /** 消息业务键，全局唯一，精简消息体里留痕用于回溯。 */
    @JsonProperty("message_key")
    private String messageKey;

    /** 流水线条目状态，仅 SUCCEEDED 才触发匹配。 */
    private String status;

    /** 条目开始时刻，毫秒时间戳。 */
    @JsonProperty("started_at_ms")
    private Long startedAtMs;

    /** 条目完成时刻，毫秒时间戳。 */
    @JsonProperty("finished_at_ms")
    private Long finishedAtMs;

    /** 失败原因，status 非 SUCCEEDED 时可能有值。 */
    @JsonProperty("error_message")
    private String errorMessage;

    /** 输入节点，本链路取其中的 clip_no / clip_path。 */
    private Inputs inputs;

    /** 输出节点，本链路取其中的 clip_no 与标准化产物定位信息。 */
    private Outputs outputs;

    /**
     * inputs 节点。
     */
    @Data
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class Inputs implements Serializable {

        /** CLIP 全名，与 item_key 交叉校验。 */
        @JsonProperty("clip_no")
        private String clipNo;

        /** CLIP 原始路径（bos://...）。 */
        @JsonProperty("clip_path")
        private String clipPath;
    }

    /**
     * outputs 节点。
     */
    @Data
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class Outputs implements Serializable {

        /** CLIP 全名，与 item_key 交叉校验。 */
        @JsonProperty("clip_no")
        private String clipNo;

        /** 标准化产物根路径（bos://...）。 */
        @JsonProperty("standardization_path")
        private String standardizationPath;

        /** 标准化状态，如 created。 */
        @JsonProperty("standardization_status")
        private String standardizationStatus;

        /** 标准化版本号，如 20260917152549143。 */
        @JsonProperty("standardization_version")
        private String standardizationVersion;

        /** 帧数。 */
        @JsonProperty("frame_count")
        private Integer frameCount;
    }
}
