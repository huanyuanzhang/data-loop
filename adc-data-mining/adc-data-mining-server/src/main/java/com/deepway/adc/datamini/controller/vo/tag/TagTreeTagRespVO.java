package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 标签树快照中的标签定义 VO。
 */
@Schema(description = "管理后台 - 标签树标签 Response VO")
@Data
public class TagTreeTagRespVO {

    @Schema(description = "标签编码。")
    private String tagCode;

    @Schema(description = "标签名称。")
    private String tagName;

    @Schema(description = "标签直接所属的目录编码。")
    private String categoryCode;

    @Schema(description = "由目录编码和标签编码组成的完整路径。")
    private String tagPath;

    @Schema(description = "标签值类型。")
    private String valueType;

    @Schema(description = "结构化标签值配置，枚举类型为名称字符串数组。")
    private Object valueConfig;

    @Schema(description = "标签值单位。")
    private String valueUnit;

    @Schema(description = "标签用途说明。")
    private String description;

    @Schema(description = "标签启用状态。")
    private Integer status;

    @Schema(description = "标签创建人名称。")
    private String creator;

    @Schema(description = "标签创建时间。")
    private LocalDateTime createTime;

    @Schema(description = "标签最后更新人名称。")
    private String updater;

    @Schema(description = "标签最后更新时间。")
    private LocalDateTime updateTime;

    @Schema(description = "各标签值的打标进度明细；非 ENUM/BOOL 标签使用“无固定值”。")
    private List<TagTreeTagValueProgressRespVO> valueProgress;
}
