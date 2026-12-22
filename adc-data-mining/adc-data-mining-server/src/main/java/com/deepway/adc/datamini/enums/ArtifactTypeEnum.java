package com.deepway.adc.datamini.enums;

import java.util.Arrays;
import java.util.List;
import java.util.Objects;
import java.util.stream.Collectors;

/**
 * 产物类型枚举（可扩展）
 */
public enum ArtifactTypeEnum {

    // 原始 rosbag 包
    RAW_BAG("raw.bag"),
    // clip 原始片段
    CLIP_RAW_SEGMENT("clip.raw_segment"),
    // clip MCAP 数据
    CLIP_MCAP("clip.mcap"),
    // clip 标定数据
    CLIP_CALIB("clip.calib"),
    // 解析后的相机数据
    PARSED_CAMERA("parsed.camera"),
    // 解析后的激光雷达数据
    PARSED_LIDAR("parsed.lidar"),
    // 解析后的 topic 数据
    PARSED_TOPIC("parsed.topic"),
    // 多传感器时间对齐索引
    ALIGNED_INDEX("aligned.index"),
    // 质量报告
    QUALITY_REPORT("quality.report"),
    // 打标器输出
    TAGGER_OUTPUT("tagger.output"),
    // 真值 3D 框
    GT_3D_BOX("gt.3d_box"),
    // 真值 2D 框
    GT_2D_BOX("gt.2d_box"),
    // 真值语义分割
    GT_SEMANTIC_SEG("gt.semantic_seg"),
    // 真值车道线
    GT_LANE_LINE("gt.lane_line"),
    // 导出标注包
    EXPORT_ANNOTATION_PACKAGE("export.annotation_package"),
    // 导出训练清单
    EXPORT_TRAINING_MANIFEST("export.training_manifest"),
    // 导出仿真包
    EXPORT_SIMULATION_PACKAGE("export.simulation_package");

    /** 数据库 artifact.artifact_type 列存储值 */
    private final String code;

    ArtifactTypeEnum(String code) {
        this.code = code;
    }

    public String getCode() {
        return code;
    }

    /**
     * 按存储值解析枚举，未匹配返回 null
     */
    public static ArtifactTypeEnum fromCode(String code) {
        if (code == null) {
            return null;
        }
        return Arrays.stream(values())
                .filter(t -> t.code.equals(code))
                .findFirst()
                .orElse(null);
    }

    /**
     * 批量按存储值解析枚举，未匹配的 code 会被忽略
     */
    public static List<ArtifactTypeEnum> fromCodes(List<String> codeList) {
        if (codeList == null || codeList.isEmpty()) {
            return List.of();
        }
        return codeList.stream()
                .map(ArtifactTypeEnum::fromCode)
                .filter(Objects::nonNull)
                .collect(Collectors.toList());
    }
}
