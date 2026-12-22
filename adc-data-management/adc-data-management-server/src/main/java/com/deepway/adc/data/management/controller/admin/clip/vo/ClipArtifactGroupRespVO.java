package com.deepway.adc.data.management.controller.admin.clip.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

@Schema(description = "管理后台 - Clip 产物分组 Response VO")
@Data
public class ClipArtifactGroupRespVO {

    @Schema(description = "分组 key：raw/calib/camera/lidar/topic/aligned/quality/gt/viz")
    private String groupKey;

    @Schema(description = "分组名称")
    private String groupName;

    @Schema(description = "该分组下的产物列表")
    private List<ClipArtifactItemRespVO> items;

}
