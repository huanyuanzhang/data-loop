package com.deepway.adc.data.collection.api.tagging.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/**
 * 打标台打开作业 Response DTO。返回作业上下文与仍在进行中的打点，支持断线重连续打。
 */
@Schema(description = "打标台 - 打开作业 Response DTO")
@Data
public class TagStationOpenTaskRespDTO {

    @Schema(description = "作业ID")
    private Long taskId;

    @Schema(description = "作业名称")
    private String taskName;

    @Schema(description = "车编号")
    private String vehicleNo;

    @Schema(description = "业务日期")
    private LocalDate bizDate;

    @Schema(description = "打标人员")
    private String tagger;

    @Schema(description = "未作废记录数")
    private Integer recordCount;

    @Schema(description = "链接有效期至，取自计划有效期，打标台侧栏展示")
    private LocalDateTime expireTime;

    @Schema(description = "仍在进行中的打点，断线重连时用于恢复按钮状态")
    private List<RunningItem> runningItems;

    /**
     * 进行中打点项。
     */
    @Schema(description = "打标台 - 进行中打点项")
    @Data
    public static class RunningItem {

        @Schema(description = "计划明细按钮ID")
        private Long planItemId;

        @Schema(description = "服务端盖章的开始毫秒")
        private Long startMillis;
    }
}
