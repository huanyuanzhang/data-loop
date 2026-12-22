package com.deepway.adc.data.collection.api.tagging.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDate;
import java.util.List;

/**
 * 打标台登录 Response DTO。登录成功即签发 stationToken，后续所有操作凭 token 认会话。
 */
@Schema(description = "打标台 - 登录 Response DTO")
@Data
public class TagStationLoginRespDTO {

    @Schema(description = "会话令牌，后续请求都要带上")
    private String stationToken;

    @Schema(description = "计划ID")
    private Long planId;

    @Schema(description = "计划号")
    private String planNo;

    @Schema(description = "计划名称")
    private String planName;

    @Schema(description = "打标人员姓名")
    private String tagger;

    @Schema(description = "可选车辆白名单")
    private List<String> vehicleScope;

    @Schema(description = "可打标日期范围起")
    private LocalDate dateFrom;

    @Schema(description = "可打标日期范围止")
    private LocalDate dateTo;
}
