package com.deepway.adc.data.management.controller.admin.viz.vo;

/**
 * Topic 列表项（快速标注画布渲染用）
 *
 * <p>对应 clip 目录下 parsed/topics/{分类}/{topic}/data.parquet 的元数据。
 * channel 为相对 topics 目录的路径（如 perception/em/obstacles），
 * messageType 为 parquet 第一行的 message_type 字段（ROS 消息类型）。
 */
public record TopicInfoVO(
        /** topic 通道名，如 perception/em/obstacles */
        String channel,
        /** ROS 消息类型，如 perception_em_msgs.msg.EmObstacles */
        String messageType,
        /** 数据帧数（parquet 总行数） */
        long rows) {
}
