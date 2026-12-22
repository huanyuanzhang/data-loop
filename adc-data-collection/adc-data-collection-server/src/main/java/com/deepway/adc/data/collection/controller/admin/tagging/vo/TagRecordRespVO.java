package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;

/**
 * 打标记录 Response VO。
 */
@Schema(description = "管理后台 - 打标记录 Response VO")
@Data
public class TagRecordRespVO {

    @Schema(description = "记录ID")
    private Long id;

    @Schema(description = "所属作业ID")
    private Long taskId;

    @Schema(description = "所属计划ID")
    private Long planId;

    @Schema(description = "来源计划明细按钮ID")
    private Long planItemId;

    @Schema(description = "标签定义编码")
    private String tagCode;

    @Schema(description = "标签定义名称快照")
    private String tagName;

    @Schema(description = "标签值")
    private String tagValue;

    @Schema(description = "标签值类型：ENUM / BOOL")
    private String valueType;

    @Schema(description = "车编号")
    private String vehicleNo;

    @Schema(description = "开始业务日期")
    private LocalDate bizDate;

    @Schema(description = "结束业务日期")
    private LocalDate endBizDate;

    @Schema(description = "生效开始时间，绝对毫秒")
    private Long startTime;

    @Schema(description = "生效结束时间，绝对毫秒，左闭右开")
    private Long endTime;

    @Schema(description = "时长毫秒数")
    private Long durationMs;

    @Schema(description = "记录状态：1待筛选，2已筛选，3已作废")
    private Integer recordStatus;

    @Schema(description = "录入方式：1实时打点，2手工补录")
    private Integer inputMode;

    @Schema(description = "打标人员")
    private String tagger;

    @Schema(description = "创建时间")
    private LocalDateTime createTime;
}
