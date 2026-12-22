package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;
import org.springframework.format.annotation.DateTimeFormat;

import java.time.LocalDate;

/**
 * 打标作业分页 Request VO（管理端 P2）。
 */
@Schema(description = "管理后台 - 打标作业分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
public class TagTaskPageReqVO extends PageParam {

    @Schema(description = "所属计划ID")
    private Long planId;

    @Schema(description = "车编号，精确")
    private String vehicleNo;

    @Schema(description = "打标人员，模糊")
    private String tagger;

    @Schema(description = "作业状态：1进行中，2已提交，3已作废")
    private Integer taskStatus;

    @Schema(description = "业务日期起")
    @DateTimeFormat(pattern = "yyyy-MM-dd")
    private LocalDate bizDateFrom;

    @Schema(description = "业务日期止")
    @DateTimeFormat(pattern = "yyyy-MM-dd")
    private LocalDate bizDateTo;
}
