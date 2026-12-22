package com.deepway.adc.datamini.mq.message;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;

/**
 * 平台打标结果回调消息体（§8.2；MQ 消费者解析后传入入账服务）
 * <p>
 * 对齐流水线平台 pipeline_item_finished 实际报文：每条消息 = 一次 run 中一个任务项
 * （一个 clip）的打标结果，{@code outputs.results} 为该 clip 逐 tagger 的结果明细。
 * 入账取值字段：instance_code（run ID）、outputs.clip_no、outputs.results
 * （逐 tagger 明细含 tagger_version 实际运行版本，§6 防线②核对依据）；
 * 任务项级失败（status=FAILED，outputs 为空无 results）时 clip_no 回退取 inputs.clip_no、
 * 逐 tagger 结论按 inputs.taggers 兜底入账；error_message 为平台运行时堆栈，暂不使用；
 * 报文其余字段（item_key / component_* 等）由 Jackson 忽略。
 * <p>
 * 幂等键 = (pipelineRunId, clipNo, taggerId)。
 */
@Data
public class PipelineCallbackMessage {

    /** 事件类型（pipeline_item_finished） */
    @JsonProperty("event_type")
    private String eventType;

    /** 流水线 ID */
    @JsonProperty("pipeline_id")
    private String pipelineId;

    /** 流水线名称 */
    @JsonProperty("pipeline_name")
    private String pipelineName;

    /** run 实例编码（发起回执 data.instanceCode，本系统登记为 pipeline_run_id） */
    @JsonProperty("instance_code")
    private String instanceCode;

    /** 任务项执行状态（item 级，如 SUCCEEDED；逐 tagger 结论以 results[].status 为准） */
    private String status;

    /** 任务项开始毫秒时间戳（平台侧） */
    @JsonProperty("started_at_ms")
    private Long startedAtMs;

    /** 任务项结束毫秒时间戳（平台侧） */
    @JsonProperty("finished_at_ms")
    private Long finishedAtMs;

    /** 任务项输出（clip_no + 逐 tagger 结果明细） */
    private Outputs outputs;

    /** 任务项输入（发起报文回带：vin/clip_no/taggers；item 失败 outputs 为空时的取值来源） */
    private Inputs inputs;

    /** 任务项级失败详情（逐 tagger 失败详情以 results[].error 为准；运行时堆栈暂不使用） */
    @JsonProperty("error_message")
    private String errorMessage;

    /** 平台 run 实例 ID（= instance_code） */
    public String getPipelineRunId() {
        return instanceCode;
    }

    /** 上游业务编号（dm_clip.clip_no）：outputs.clip_no 优先，item 失败（outputs 为空）回退 inputs.clip_no */
    public String getClipNo() {
        if (outputs != null && outputs.getClipNo() != null) {
            return outputs.getClipNo();
        }
        return inputs == null ? null : inputs.getClipNo();
    }

    /** 逐 tagger 结果明细（每条 = 一个 tagger 对该 clip 的运行结果） */
    public List<TaggerResult> getResults() {
        return outputs == null ? null : outputs.getResults();
    }

    /** 开始执行时间（平台侧毫秒时间戳转本地时间） */
    public LocalDateTime getStartedAt() {
        return toLocalDateTime(startedAtMs);
    }

    /** 结束执行时间（平台侧毫秒时间戳转本地时间） */
    public LocalDateTime getFinishedAt() {
        return toLocalDateTime(finishedAtMs);
    }

    private static LocalDateTime toLocalDateTime(Long epochMs) {
        return epochMs == null ? null
                : LocalDateTime.ofInstant(Instant.ofEpochMilli(epochMs), ZoneId.systemDefault());
    }

    /** 任务项输入（pipeline_item_finished.inputs，发起报文回带） */
    @Data
    public static class Inputs {

        /** 上游业务编号（dm_clip.clip_no） */
        @JsonProperty("clip_no")
        private String clipNo;

        /** 本次任务项声明的 taggers（发起报文 taggers[]，item 失败无 results 时的入账兜底依据） */
        private List<TaggerInput> taggers;
    }

    /** 任务项输入 tagger 声明（inputs.taggers[]） */
    @Data
    public static class TaggerInput {

        /** tagger 业务唯一码（发起报文 taggers[].taggerKey，即 tagger.tagger_code） */
        private String taggerKey;

        /** 声明版本 */
        private String version;
    }

    /** 任务项输出（pipeline_item_finished.outputs） */
    @Data
    public static class Outputs {

        /** 上游业务编号（dm_clip.clip_no） */
        @JsonProperty("clip_no")
        private String clipNo;

        /** 逐 tagger 打标结果明细 */
        private List<TaggerResult> results;
    }

    /** 单个 tagger 对该 clip 的运行结果（outputs.results[]） */
    @Data
    public static class TaggerResult {

        /** tagger 业务唯一码（发起报文 taggers[].taggerKey，即 tagger.tagger_code） */
        private String tagger;

        /** 单 tagger 执行状态（如 succeeded / failed） */
        private String status;

        /** 失败详情（成功时为 null；空 Session 等视同成功的失败，原文留证入 history.error_message） */
        private String error;

        /** 上游业务编号（平台冗余回带，与 outputs.clip_no 一致） */
        @JsonProperty("clip_no")
        private String clipNo;

        /** 任务实际运行的代码版本（§6 防线②：成功时与发起声明版本核对，一致才入账 SUCCESS） */
        @JsonProperty("tagger_version")
        private String taggerVersion;
    }
}
