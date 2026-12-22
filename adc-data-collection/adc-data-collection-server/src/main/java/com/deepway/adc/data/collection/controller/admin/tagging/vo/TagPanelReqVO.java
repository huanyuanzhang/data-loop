package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import com.fasterxml.jackson.annotation.JsonFormat;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.Data;
import org.springframework.format.annotation.DateTimeFormat;

import java.time.LocalDate;

/**
 * 管理后台 - 打标面板 Request VO。
 */
@Schema(description = "管理后台 - 打标面板 Request VO")
@Data
public class TagPanelReqVO {

    @Schema(description = "车辆编号", requiredMode = Schema.RequiredMode.REQUIRED, example = "京A12345")
    @NotBlank
    private String vehicleNo;

    @Schema(description = "业务日期，格式 yyyyMMdd", requiredMode = Schema.RequiredMode.REQUIRED, example = "20261106")
    @NotNull
    @JsonFormat(pattern = "yyyyMMdd", timezone = "Asia/Shanghai")
    @DateTimeFormat(pattern = "yyyyMMdd")
    private LocalDate bizDate;
}
