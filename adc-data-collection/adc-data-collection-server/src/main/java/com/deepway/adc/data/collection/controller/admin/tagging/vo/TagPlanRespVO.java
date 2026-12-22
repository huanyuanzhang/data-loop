package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/**
 * 打标计划 Response VO（列表行）。
 */
@Schema(description = "管理后台 - 打标计划 Response VO")
@Data
public class TagPlanRespVO {

    @Schema(description = "计划ID")
    private Long id;

    @Schema(description = "计划号，共享链接令牌")
    private String planNo;

    @Schema(description = "计划名称")
    private String planName;

    @Schema(description = "标签树版本编码")
    private String tagTreeVersion;

    @Schema(description = "车辆白名单")
    private List<String> vehicleScope;

    @Schema(description = "可打标日期范围起")
    private LocalDate dateFrom;

    @Schema(description = "可打标日期范围止")
    private LocalDate dateTo;

    @Schema(description = "计划状态：2进行中，5已关闭")
    private Integer planStatus;

    @Schema(description = "计划关闭提醒时间")
    private LocalDateTime expireTime;

    @Schema(description = "标签明细项数量")
    private Integer itemCount;

    @Schema(description = "备注")
    private String remark;

    @Schema(description = "创建时间")
    private LocalDateTime createTime;
}
