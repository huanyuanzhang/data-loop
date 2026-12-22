package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

@Schema(description = "管理后台 - Trigger 车辆心跳分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class TriggerVehicleHeartbeatPageReqVO extends PageParam {

    @Schema(description = "VIN")
    private String vin;

    @Schema(description = "车辆ID（车端上报的业务车号）")
    private String vehicleId;

    @Schema(description = "车型")
    private String vehicleType;

    @Schema(description = "在线状态：online/offline")
    private List<String> onlineStatus = new ArrayList<>();

    @Schema(description = "Trigger 配置 id")
    private String activeConfigId;

    @Schema(description = "当前发布批次")
    private String lastReleaseBatch;

    @Schema(description = "最近一次下发状态，取值同下发状态枚举：gray_pending/gray_running/gray_success/gray_failed/gray_paused/gray_timeout/formal_pending/formal_running/formal_success/formal_failed/formal_paused/formal_timeout/retry_pending/retrying")
    private List<String> lastDeliveryStatus = new ArrayList<>();

    @Schema(description = "下发结果：success（全部成功，deliveryFailedCount=0）/failed（存在失败，deliveryFailedCount>0）")
    private String lastDeliveryResult;

    public void setVin(String vin) {
        this.vin = emptyToNull(vin);
    }

    public void setVehicleId(String vehicleId) {
        this.vehicleId = emptyToNull(vehicleId);
    }

    public void setVehicleType(String vehicleType) {
        this.vehicleType = emptyToNull(vehicleType);
    }

    public void setOnlineStatus(String onlineStatus) {
        this.onlineStatus = splitToList(onlineStatus);
    }

    public void setOnlineStatus(List<String> onlineStatus) {
        this.onlineStatus = trimList(onlineStatus);
    }

    public void setActiveConfigId(String activeConfigId) {
        this.activeConfigId = emptyToNull(activeConfigId);
    }

    public void setLastReleaseBatch(String lastReleaseBatch) {
        this.lastReleaseBatch = emptyToNull(lastReleaseBatch);
    }

    public void setLastDeliveryStatus(String lastDeliveryStatus) {
        this.lastDeliveryStatus = splitToList(lastDeliveryStatus);
    }

    public void setLastDeliveryStatus(List<String> lastDeliveryStatus) {
        this.lastDeliveryStatus = trimList(lastDeliveryStatus);
    }

    public void setLastDeliveryResult(String lastDeliveryResult) {
        this.lastDeliveryResult = emptyToNull(lastDeliveryResult);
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
