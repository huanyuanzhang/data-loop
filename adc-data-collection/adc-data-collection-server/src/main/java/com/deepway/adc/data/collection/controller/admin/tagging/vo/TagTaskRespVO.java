package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;

/**
 * 打标作业 Response VO。
 */
@Schema(description = "管理后台 - 打标作业 Response VO")
@Data
public class TagTaskRespVO {

    @Schema(description = "作业ID")
    private Long id;

    @Schema(description = "所属计划ID")
    private Long planId;

    @Schema(description = "作业名称")
    private String taskName;

    @Schema(description = "车编号")
    private String vehicleNo;

    @Schema(description = "业务日期")
    private LocalDate bizDate;

    @Schema(description = "打标人员")
    private String tagger;

    @Schema(description = "建作业使用的访问码ID")
    private Long accessCodeId;

    @Schema(description = "作业状态：1进行中，2已提交，3已作废")
    private Integer taskStatus;

    @Schema(description = "未作废打标记录数")
    private Integer recordCount;

    @Schema(description = "首条记录开始时间")
    private Long firstRecordTime;

    @Schema(description = "末条记录结束时间")
    private Long lastRecordTime;

    @Schema(description = "提交时间")
    private LocalDateTime submitTime;

    @Schema(description = "备注")
    private String remark;

    @Schema(description = "创建时间")
    private LocalDateTime createTime;
}
