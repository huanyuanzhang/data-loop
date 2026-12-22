package com.deepway.adc.data.management.mq.message;

import lombok.Data;

/**
 * Clip 标注验收 GT 拷贝 MQ 消息：异步登记 gt 产物（GT 未放置时先拷贝到 clip 目录）
 */
@Data
public class ClipGtCopyMessage {

    /**
     * Clip 业务编号
     */
    private String clipNo;

    /**
     * 任务类型，如 3d_fusion、lane_bev
     */
    private String taskType;

    /**
     * GT 版本（如 V1），拷贝目录统一转为小写
     */
    private String gtVersion;

    /**
     * GT 数据源路径，支持目录或单个 .json 文件
     */
    private String gtPath;

    /**
     * 跳过拷贝：GT 已按 clip_path/gt/{taskType}/{gtVersion}/ 规则放置时置 true，仅列举登记产物；
     * 为空或 false 时执行拷贝+登记（标注回调链路默认走拷贝）
     */
    private Boolean skipCopy;

    /**
     * 租户编号（回传时按 clipNo 解析得到）
     */
    private Long tenantId;

}
