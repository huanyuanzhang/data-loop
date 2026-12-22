package com.deepway.adc.data.management.controller.admin.clip.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * 数据挖掘页面查询条件导出 Clip 清单 Response VO
 */
@Schema(description = "数据挖掘页面查询条件导出 Clip 清单 Response VO")
@Data
public class ClipSearchExportRespVO {

    @Schema(description = "Clip 编号", example = "clip_E2520_0038")
    private String clipNo;

    @Schema(description = "PingCode 编号（sourceType 为 PINGCODE 时输出，其余来源为空字符串）", example = "L4-1334")
    private String pingcode;

    @Schema(description = "PingCode 跳转链接（按平台 url-pattern 拼接；pingCodeId 缺失时为空字符串）",
            example = "https://pingcode.deepway.com/pjm/items/6a32137fb537d42e22ce8ca0?#L4-1334")
    private String pingcodeUrl;

    @Schema(description = "ebag BOS 路径（ebag 形态 raw_segment 产物路径拼接 clip_no.ebag；"
            + "无 ebag 形态产物的 Clip 整行剔除，不会出现在结果中）",
            example = "bos://bucket/clip/clip_E2520_0038.ebag")
    private String ebagBosPath;

    @Schema(description = "GT BOS 路径（clip_path 拼接 /gt；无 GT 产物时为空）", example = "bos://bucket/clip/xxx/gt")
    private String gtBosPath;

    @Schema(description = "GT 产物名称列表（即标注任务类型，无 GT 产物时为空数组）", example = "[\"3d_fusion\"]")
    private List<String> gtTaskType;
}
