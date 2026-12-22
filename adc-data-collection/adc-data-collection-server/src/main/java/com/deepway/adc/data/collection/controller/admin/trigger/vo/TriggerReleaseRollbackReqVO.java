package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

@Data
@Schema(description = "管理后台 - Trigger 配置发布批次回滚 Request VO")
public class TriggerReleaseRollbackReqVO {

    @Schema(description = "回滚车辆列表，不传时取回滚前阶段的全部车辆；单车回滚目标取该车下发记录发布时快照的回滚配置")
    private List<String> vehicleIds;
}
