package com.deepway.adc.data.management.controller.admin.viz.vo;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;
import java.util.Map;

/**
 * cloud_viewer 前端数据集索引（与 Node 版 DatasetIndex 结构逐字段对齐，勿改名；
 * frames[].topics 为 topics 入参驱动的扩展字段，null 时省略序列化）
 */
public record DatasetIndexVO(
        String dataset,
        long frameCount,
        List<CameraInfoVO> cameras,
        List<LidarInfoVO> lidars,
        List<FrameVO> frames,
        /**
         * label 数据的 clip 根路径（bos:/...，取自 clip_addr），供前端文件树直连列举/预览；
         * clip 链路为 null（序列化省略，不影响 Node 契约）
         */
        @JsonInclude(JsonInclude.Include.NON_NULL) String clipRoot,
        /**
         * 自定义标定反馈：首条固定为加载成功提示，其后为通道缺失 / 关键字段不全告警；
         * 仅 /index 传 calibOverride 时填充，未传为 null（序列化省略，不影响 Node 契约）
         */
        @JsonInclude(JsonInclude.Include.NON_NULL) List<String> calibWarnings) {

    /** 相机信息（标定内外参） */
    public record CameraInfoVO(
            String id,
            String name,
            String dir,
            String sensorKey,
            String group,
            long imageWidth,
            long imageHeight,
            double fx,
            double fy,
            double cx,
            double cy,
            String cameraModel,
            List<Double> distortion,
            RotationVO rotation,
            TranslationVO translation) {
    }

    /** Lidar 信息（标定外参） */
    public record LidarInfoVO(
            String id,
            String name,
            String dir,
            String sensorKey,
            RotationVO rotation,
            TranslationVO translation) {
    }

    /**
     * 一帧的可视化句柄：images/pointClouds 的值为 `payload.tar#frameId` 或 bos:/ 路径；
     * topics 为 topic 通道句柄（`data.parquet#frameId`，如快速标注场景的 perception/em/*），
     * 仅 /index 传 topics 入参时填充，其余链路为 null（序列化省略，不影响 Node 契约）
     */
    public record FrameVO(
            int index,
            String timestamp,
            Map<String, String> images,
            Map<String, String> pointClouds,
            boolean complete,
            @JsonInclude(JsonInclude.Include.NON_NULL) Map<String, String> topics) {
    }

    /** 旋转（欧拉角） */
    public record RotationVO(double yaw, double pitch, double roll) {
    }

    /** 平移 */
    public record TranslationVO(double x, double y, double z) {
    }
}
