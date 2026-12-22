package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import static com.deepway.adc.framework.common.util.date.DateUtils.FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND;

@Schema(description = "管理后台 - Trigger 上传任务分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class TriggerUploadTaskPageReqVO extends PageParam {

    @Schema(description = "任务 ID")
    private String taskId;

    @Schema(description = "事件 ID")
    private String eventId;

    @Schema(description = "车辆 ID")
    private String vehicleId;

    @Schema(description = "项目级别，例如 L4")
    private String projectLevel;

    @Schema(description = "任务状态")
    private List<String> taskStatus = new ArrayList<>();

    @Schema(description = "创建时间起始")
    @DateTimeFormat(pattern = FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND)
    private LocalDateTime createTimeStart;

    @Schema(description = "创建时间结束")
    @DateTimeFormat(pattern = FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND)
    private LocalDateTime createTimeEnd;

    public void setTaskId(String taskId) {
        this.taskId = emptyToNull(taskId);
    }

    public void setEventId(String eventId) {
        this.eventId = emptyToNull(eventId);
    }

    public void setVehicleId(String vehicleId) {
        this.vehicleId = emptyToNull(vehicleId);
    }

    public void setProjectLevel(String projectLevel) {
        this.projectLevel = emptyToNull(projectLevel);
    }

    public void setTaskStatus(String taskStatus) {
        this.taskStatus = splitToList(taskStatus);
    }

    public void setTaskStatus(List<String> taskStatus) {
        this.taskStatus = trimList(taskStatus);
    }

    private String emptyToNull(String value) {
        return StringUtils.hasText(value) ? value.trim() : null;
    }

    private List<String> splitToList(String value) {
        if (!StringUtils.hasText(value)) {
            return null;
        }
        return trimList(Arrays.asList(value.split(",")));
    }

    private List<String> trimList(List<String> values) {
        if (values == null) {
            return null;
        }
        List<String> result = values.stream()
                .filter(StringUtils::hasText)
                .map(String::trim)
                .toList();
        return result.isEmpty() ? null : result;
    }

}
