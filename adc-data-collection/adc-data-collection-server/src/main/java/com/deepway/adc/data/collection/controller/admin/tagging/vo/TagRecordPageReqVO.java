package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;
import org.springframework.format.annotation.DateTimeFormat;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/**
 * 打标记录分页 Request VO（管理端 P4 富筛选）。
 *
 * <p>业务日期仅供管理筛选，与 CLIP 匹配无关。categoryCode 传入时由 Service 解析成
 * 目录含子级的 tagCodeList 再下推；tagCode 与 categoryCode 二选一。</p>
 */
@Schema(description = "管理后台 - 打标记录分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
public class TagRecordPageReqVO extends PageParam {

    @Schema(description = "记录ID，精确")
    private Long id;

    @Schema(description = "所属计划ID")
    private Long planId;

    @Schema(description = "所属作业ID")
    private Long taskId;

    @Schema(description = "车编号，精确")
    private String vehicleNo;

    @Schema(description = "单个标签编码，精确")
    private String tagCode;

    @Schema(description = "标签目录编码，含子级；由 Service 解析成 tagCodeList")
    private String categoryCode;

    @Schema(description = "标签值，精确")
    private String tagValue;

    @Schema(description = "记录状态多选：1待筛选，2已筛选，3已作废")
    private List<Integer> recordStatusList;

    @Schema(description = "录入方式：1实时打点，2手工补录")
    private Integer inputMode;

    @Schema(description = "打标人员，模糊")
    private String tagger;

    @Schema(description = "业务日期起")
    @DateTimeFormat(pattern = "yyyy-MM-dd")
    private LocalDate bizDateFrom;

    @Schema(description = "业务日期止")
    @DateTimeFormat(pattern = "yyyy-MM-dd")
    private LocalDate bizDateTo;

    @Schema(description = "创建时间起")
    @DateTimeFormat(pattern = "yyyy-MM-dd HH:mm:ss")
    private LocalDateTime createTimeStart;

    @Schema(description = "创建时间止")
    @DateTimeFormat(pattern = "yyyy-MM-dd HH:mm:ss")
    private LocalDateTime createTimeEnd;

    @Schema(description = "排序：startTimeAsc / startTimeDesc / createTimeAsc，默认按 id 倒序")
    private String orderBy;
}
