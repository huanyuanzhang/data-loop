package com.deepway.adc.data.management.controller.admin.trigger.vo;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;
import org.springframework.util.StringUtils;

/**
 * 管理后台 - 触发数据分页 Request VO
 */
@Schema(description = "管理后台 - 触发数据分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class TriggerDataPageReqVO extends PageParam {

    @Schema(description = "触发数据编号", example = "TR-E2520_0038-BAG-20260429104545592-001")
    private String triggerDataNo;

    @Schema(description = "事件ID", example = "event_123456")
    private String eventId;

    @Schema(description = "触发器ID", example = "trig_001")
    private String triggerId;

    @Schema(description = "触发器名称", example = "急刹车触发")
    private String triggerName;

    @Schema(description = "任务ID", example = "task_7890")
    private String taskId;

    @Schema(description = "车辆ID", example = "E2520_0038")
    private String vehicleId;

    @Schema(description = "车架号", example = "LJ1ABC123DEF456789")
    private String vin;

    @Schema(description = "文件名", example = "trigger_E2520_0038_20260429.bag")
    private String fileName;

    @Schema(description = "文件类型", example = "zip")
    private String fileType;

    @Schema(description = "数据类型（bag, ebag, log, can）", example = "bag")
    private String dataType;

    @Schema(description = "PingCode编号", example = "DEBUGBUG-L4-DEV-354")
    private String pingCodeId;

    @Schema(description = "PingCode编码（模糊匹配）", example = "DEBUGBUG")
    private String pingCodeNo;

    @Schema(description = "触发时间起始", example = "2026-04-29 00:00:00")
    private String triggerTimeStart;

    @Schema(description = "触发时间结束", example = "2026-04-30 23:59:59")
    private String triggerTimeEnd;

    @Schema(description = "排序字段", example = "createTime")
    private String sortField;

    @Schema(description = "排序方向（asc/desc）", example = "desc")
    private String sortOrder;

    // ---- 空字符串转 null，避免前端传空串导致 IfPresent 条件误命中 ----

    public void setTriggerDataNo(String triggerDataNo) {
        this.triggerDataNo = emptyToNull(triggerDataNo);
    }

    public void setEventId(String eventId) {
        this.eventId = emptyToNull(eventId);
    }

    public void setTriggerId(String triggerId) {
        this.triggerId = emptyToNull(triggerId);
    }

    public void setTriggerName(String triggerName) {
        this.triggerName = emptyToNull(triggerName);
    }

    public void setTaskId(String taskId) {
        this.taskId = emptyToNull(taskId);
    }

    public void setVehicleId(String vehicleId) {
        this.vehicleId = emptyToNull(vehicleId);
    }

    public void setVin(String vin) {
        this.vin = emptyToNull(vin);
    }

    public void setFileName(String fileName) {
        this.fileName = emptyToNull(fileName);
    }

    public void setFileType(String fileType) {
        this.fileType = emptyToNull(fileType);
    }

    public void setDataType(String dataType) {
        this.dataType = emptyToNull(dataType);
    }

    public void setPingCodeId(String pingCodeId) {
        this.pingCodeId = emptyToNull(pingCodeId);
    }

    public void setPingCodeNo(String pingCodeNo) {
        this.pingCodeNo = emptyToNull(pingCodeNo);
    }

    public void setTriggerTimeStart(String triggerTimeStart) {
        this.triggerTimeStart = emptyToNull(triggerTimeStart);
    }

    public void setTriggerTimeEnd(String triggerTimeEnd) {
        this.triggerTimeEnd = emptyToNull(triggerTimeEnd);
    }

    public void setSortField(String sortField) {
        this.sortField = emptyToNull(sortField);
    }

    public void setSortOrder(String sortOrder) {
        this.sortOrder = emptyToNull(sortOrder);
    }

    private static String emptyToNull(String value) {
        if (value == null) {
            return null;
        }
        value = value.trim();
        return StringUtils.hasText(value) ? value : null;
    }
}
