package com.deepway.adc.data.management.controller.admin.viz.vo;

import java.util.List;

/**
 * 批量 topic 帧结果（POST /clips/topic-frames 返回）
 *
 * <p>一次请求返回 N 帧 × M 路 topic 的数组，每项附带 topicPath 以便前端区分
 * 某帧数据属于哪一路 topic。与单条 {@link TopicFrameVO} 的差异仅在于携带有 topicPath。
 */
public record TopicFramesVO(
        /** 每个请求引用的结果项，与请求 refs 同序；未命中的 topic 其 frame 为 null */
        List<TopicFrameItemVO> frames) {

    /** 带 topicPath 的单个 topic 帧结果 */
    public record TopicFrameItemVO(
            /** topic 通道路径，如 perception/em/obstacles */
            String topicPath,
            /** 该路 topic 该帧的 payload 数据；topic 不存在或 parquet 为空时为 null */
            TopicFrameVO frame) {
    }
}