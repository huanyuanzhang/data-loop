package com.deepway.adc.data.management.service.viz;

import java.util.Map;

/**
 * 传感器命名注册表（共享模块）
 *
 * <p>集中维护传感器中文名映射、名称归一化、分组推断逻辑，
 * 供 BOS（标准化 clip）与 label（raw 数据）两种数据源共用。</p>
 */
public final class SensorRegistry {

    /** 相机中文名映射（id → 中文名） */
    public static final Map<String, String> CAMERA_NAME_MAP = Map.ofEntries(
            Map.entry("front_long", "前长焦"),
            Map.entry("front_short", "前短焦"),
            Map.entry("front_wide", "前广角"),
            Map.entry("left_short", "左短焦"),
            Map.entry("leftfront_wide", "左前广角"),
            Map.entry("leftrear_wide", "左后广角"),
            Map.entry("right_short", "右短焦"),
            Map.entry("rightfront_wide", "右前广角"),
            Map.entry("rightrear_wide", "右后广角"));

    /** Lidar 中文名映射（id → 中文名） */
    public static final Map<String, String> LIDAR_NAME_MAP = Map.of(
            "front_long", "前长距激光雷达",
            "left", "左侧激光雷达",
            "right", "右侧激光雷达");

    private SensorRegistry() {
    }

    /**
     * 传感器名 → cloud_viewer id
     *
     * <p>兼容两种命名：新结构 front_wide_camera → front_wide、front_long_lidar → front_long；
     * 旧结构 camera_front_long → front_long（含 h265/h264 压缩后缀）。</p>
     */
    public static String sensorNameToId(String name) {
        return name
                .replaceAll("^camera_", "")
                .replaceAll("_lidar$", "")
                .replaceAll("_camera$", "")
                .replaceAll("_h265compressed$", "")
                .replaceAll("_h264compressed$", "");
    }

    /** 从传感器名推断分组（front/left/right） */
    public static String inferGroup(String sensorName) {
        String id = sensorNameToId(sensorName);
        if (id.startsWith("left")) {
            return "left";
        }
        if (id.startsWith("right")) {
            return "right";
        }
        return "front";
    }
}
