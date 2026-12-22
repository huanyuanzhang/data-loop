package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;

/**
 * CLIP 台账 Response VO。
 */
@Schema(description = "管理后台 - CLIP 台账 Response VO")
@Data
public class TagClipRespVO {

    @Schema(description = "台账ID")
    private Long id;

    @Schema(description = "CLIP 唯一标识")
    private String clipId;

    @Schema(description = "车编号")
    private String vehicleNo;

    @Schema(description = "业务日期")
    private LocalDate bizDate;

    @Schema(description = "CLIP 开始时间，绝对毫秒")
    private Long startTime;

    @Schema(description = "CLIP 结束时间，绝对毫秒")
    private Long endTime;

    @Schema(description = "CLIP 时长毫秒数")
    private Long durationMs;

    @Schema(description = "CLIP 来源标识")
    private String clipSource;

    @Schema(description = "消息业务ID")
    private String msgId;

    @Schema(description = "平台接收时刻，绝对毫秒")
    private Long receiveTime;

    @Schema(description = "匹配状态：1待匹配，2有结果，3无命中，4失败")
    private Integer matchStatus;

    @Schema(description = "最近一次匹配完成时刻，绝对毫秒")
    private Long matchTime;

    @Schema(description = "最近一次匹配命中的标签结果行数")
    private Integer matchTagCount;

    @Schema(description = "最近一次匹配失败原因")
    private String matchError;

    @Schema(description = "创建时间")
    private LocalDateTime createTime;
}
