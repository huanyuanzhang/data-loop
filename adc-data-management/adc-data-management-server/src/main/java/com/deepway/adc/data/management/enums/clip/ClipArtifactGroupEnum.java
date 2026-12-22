package com.deepway.adc.data.management.enums.clip;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.Arrays;
import java.util.List;

/**
 * Clip 产物分组枚举（仅用于前端展示归类）
 * todo 后续放入字典表中分组
 */
@Getter
@AllArgsConstructor
public enum ClipArtifactGroupEnum {

    RAW("raw", "原始切片", Arrays.asList("clip.raw_segment")),
    CALIB("calib", "标定文件", Arrays.asList("clip.calib")),
    CAMERA("camera", "相机解析", Arrays.asList("parsed.camera")),
    LIDAR("lidar", "点云解析", Arrays.asList("parsed.lidar", "parsed.lidar_zstd")),
    TOPIC("topic", "结构化信号", Arrays.asList("parsed.topic")),
    ALIGNED("aligned", "对齐索引", Arrays.asList("aligned.index")),
    QUALITY("quality", "质检报告", Arrays.asList("quality.report")),
    GT("gt", "标注真值", Arrays.asList("gt", "gt.3d_box", "gt.2d_box", "gt.semantic_seg", "gt.lane_line")),
    VIZ("viz", "可视化回放", Arrays.asList("clip.mcap"));

    private final String key;

    private final String name;

    private final List<String> artifactTypes;

    /**
     * 根据产物类型字符串查找所属分组（gt / gt.* 类型统一归入 GT 分组）
     */
    public static ClipArtifactGroupEnum ofType(String artifactType) {
        if (artifactType == null) {
            return null;
        }
        for (ClipArtifactGroupEnum group : values()) {
            if (group.artifactTypes.contains(artifactType)) {
                return group;
            }
            if (group == GT && ("gt".equals(artifactType) || artifactType.startsWith("gt."))) {
                return group;
            }
        }
        return null;
    }

    /**
     * 是否点云/相机解析产物（标准化版本变更判定范围：任一产物出现新版本即触发质检）
     */
    public static boolean isPointCloudOrCamera(String artifactType) {
        return CAMERA.artifactTypes.contains(artifactType) || LIDAR.artifactTypes.contains(artifactType);
    }

}
