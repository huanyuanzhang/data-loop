package com.deepway.adc.data.management.controller.admin.trigger.vo;

import com.deepway.adc.data.management.controller.admin.viz.vo.VizDataRespVO;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 管理后台 - 触发数据 Response VO
 */
@Schema(description = "管理后台 - 触发数据 Response VO")
@Data
public class TriggerDataRespVO {

    @Schema(description = "主键", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    private Long id;

    @Schema(description = "触发数据编号", requiredMode = Schema.RequiredMode.REQUIRED, example = "TRIG-E2520_0038-BAG-20260429104545592-001")
    private String triggerDataNo;

    @Schema(description = "事件ID", example = "event_123456")
    private String eventId;

    @Schema(description = "触发器ID", example = "trig_001")
    private String triggerId;

    @Schema(description = "触发器名称", example = "急刹车触发")
    private String triggerName;

    @Schema(description = "任务ID", example = "task_7890")
    private String taskId;

    @Schema(description = "车辆ID", requiredMode = Schema.RequiredMode.REQUIRED, example = "E2520_0038")
    private String vehicleId;

    @Schema(description = "车架号", example = "LJ1ABC123DEF456789")
    private String vin;

    @Schema(description = "车端原始文件路径", example = "/data/trigger/file.bag")
    private String filePath;

    @Schema(description = "文件名", requiredMode = Schema.RequiredMode.REQUIRED, example = "trigger_E2520_0038_20260429.bag")
    private String fileName;

    @Schema(description = "文件类型", example = "zip")
    private String fileType;

    @Schema(description = "数据类型（bag, ebag, log, can）", requiredMode = Schema.RequiredMode.REQUIRED, example = "bag")
    private String dataType;

    @Schema(description = "OSS存储路径", example = "bos:/adc-data-trigger/trigger/file.bag")
    private String ossPath;

    @Schema(description = "文件大小（字节）", example = "104857600")
    private Long fileSize;

    @Schema(description = "触发时间", requiredMode = Schema.RequiredMode.REQUIRED)
    private LocalDateTime triggerTime;

    @Schema(description = "PingCode ID", example = "6a1d224a83e3f82000f4aa05")
    private String pingCodeId;

    @Schema(description = "PingCode编号", example = "DEBUGBUG-L4-DEV-354")
    private String pingCodeNo;

    @Schema(description = "PingCode 缺陷链接", example = "https://pingcode.deepway.com/pjm/items/6a32137fb537d42e22ce8ca0?#L4-19162")
    private String pingCodeUrl;

    @Schema(description = "创建时间", requiredMode = Schema.RequiredMode.REQUIRED)
    private LocalDateTime createTime;

    @Schema(description = "BOS 文件下载地址列表", example = "[\"https://bj.bcebos.com/adc-data-trigger/trigger/file.bag\"]")
    private List<String> downloadUrlList;

    @Schema(description = "可视化数据列表")
    private List<VizDataRespVO> vizDataList;

}
