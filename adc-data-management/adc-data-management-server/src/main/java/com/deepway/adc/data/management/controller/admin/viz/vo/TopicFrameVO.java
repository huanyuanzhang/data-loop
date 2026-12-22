package com.deepway.adc.data.management.controller.admin.viz.vo;

import com.fasterxml.jackson.databind.JsonNode;

/**
 * Topic 单帧数据（快速标注画布渲染用）
 *
 * <p>从 parsed/topics/{topic}/data.parquet 按帧读取的 payload_json 反序列化结果。
 * 若查询的 frameId 在 parquet 中无精确匹配，返回最近邻帧（matchedFrameId 为实际命中行）。
 */
public record TopicFrameVO(
        /** 查询的 frameId（来自 datasetIndex.frames[i].frameId） */
        String frameId,
        /** 实际命中的 frameId（最近邻匹配时可能与 frameId 不同） */
        String matchedFrameId,
        /** ROS 消息类型 */
        String messageType,
        /** payload_json 反序列化后的 JSON 对象（前端可直接消费） */
        JsonNode payload) {
}
