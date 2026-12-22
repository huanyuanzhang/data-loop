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

@Schema(description = "管理后台 - Trigger 事件分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class TriggerEventPageReqVO extends PageParam {

    @Schema(description = "事件 ID")
    private String eventId;

    @Schema(description = "车辆 ID，多个以逗号分隔")
    private List<String> vehicleIds = new ArrayList<>();

    @Schema(description = "车型")
    private String vehicleType;

    @Schema(description = "软件版本，模糊匹配所有模块，如 3.0.4")
    private String softwareVersion;

    @Schema(description = "Trigger ID，多个以逗号分隔")
    private List<String> triggerIds = new ArrayList<>();

    @Schema(description = "Trigger 名称，多个以逗号分隔")
    private List<String> triggerNames = new ArrayList<>();

    @Schema(description = "事件状态")
    private List<String> eventStatus = new ArrayList<>();

    @Schema(description = "创建时间起始")
    @DateTimeFormat(pattern = FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND)
    private LocalDateTime createTimeStart;

    @Schema(description = "创建时间结束")
    @DateTimeFormat(pattern = FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND)
    private LocalDateTime createTimeEnd;

    public void setEventId(String eventId) {
        this.eventId = emptyToNull(eventId);
    }

    public void setVehicleIds(String vehicleIds) {
        this.vehicleIds = splitToList(vehicleIds);
    }

    public void setVehicleIds(List<String> vehicleIds) {
        this.vehicleIds = trimList(vehicleIds);
    }

    public void setVehicleType(String vehicleType) {
        this.vehicleType = emptyToNull(vehicleType);
    }

    public void setSoftwareVersion(String softwareVersion) {
        this.softwareVersion = emptyToNull(softwareVersion);
    }

    public void setTriggerIds(String triggerIds) {
        this.triggerIds = splitToList(triggerIds);
    }

    public void setTriggerIds(List<String> triggerIds) {
        this.triggerIds = trimList(triggerIds);
    }

    public void setTriggerNames(String triggerNames) {
        this.triggerNames = splitToList(triggerNames);
    }

    public void setTriggerNames(List<String> triggerNames) {
        this.triggerNames = trimList(triggerNames);
    }

    public void setEventStatus(String eventStatus) {
        this.eventStatus = splitToList(eventStatus);
    }

    public void setEventStatus(List<String> eventStatus) {
        this.eventStatus = trimList(eventStatus);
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
            return new ArrayList<>();
        }
        List<String> result = values.stream()
                .filter(StringUtils::hasText)
                .map(String::trim)
                .toList();
        return new ArrayList<>(result);
    }

}
