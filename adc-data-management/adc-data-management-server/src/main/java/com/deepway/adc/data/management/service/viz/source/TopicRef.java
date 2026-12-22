package com.deepway.adc.data.management.service.viz.source;

/**
 * 批量 topic 帧引用（topicPath + frameId 两段）
 *
 * <p>用于批量读取 topic 的接口（POST /clips/topic-frames），
 * 与 {@link MemberRef} 的 tar + frame 语义对应，但指向 parquet 行而非 TAR 成员。
 */
public record TopicRef(String topicPath, String frameId) {
}