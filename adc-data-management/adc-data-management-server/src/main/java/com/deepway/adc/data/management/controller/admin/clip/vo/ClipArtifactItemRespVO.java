package com.deepway.adc.data.management.controller.admin.clip.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

@Schema(description = "管理后台 - Clip 产物项 Response VO")
@Data
public class ClipArtifactItemRespVO {

    @Schema(description = "产物 ID")
    private Long id;

    @Schema(description = "产物类型，如 parsed.camera")
    private String type;

    @Schema(description = "产物名称")
    private String name;

    @Schema(description = "存储格式：db3/ebag/mcap/json/...")
    private String format;

    @Schema(description = "存储路径")
    private String storageUri;

    @Schema(description = "文件大小（字节）")
    private Long size;

    @Schema(description = "状态：AVAILABLE/EXPIRED/CORRUPTED/DEPRECATED")
    private String status;

    @Schema(description = "帧数（产物 metadata.frame_count）", example = "451")
    private Long frameCount;

    @Schema(description = "帧率 Hz（产物 metadata.frequency_hz，四舍五入取整）", example = "15")
    private String frequencyHz;

    @Schema(description = "topic 名称（产物 metadata.topic）", example = "/data_interface/sensor/rightrear_wide_camera/image_h265compressed")
    private String topic;

}
