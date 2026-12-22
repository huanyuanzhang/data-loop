package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import com.deepway.adc.data.collection.enums.trigger.TriggerDefVersionStatus;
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

@Schema(description = "管理后台 - Trigger 规则版本分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class TriggerDefVersionPageReqVO extends PageParam {

    @Schema(description = "规则 ID")
    private String triggerId;

    @Schema(description = "版本号")
    private Integer version;

    @Schema(description = "状态")
    private List<TriggerDefVersionStatus> status = new ArrayList<>();

    @Schema(description = "创建人")
    private String creator;

    @Schema(description = "创建时间起始")
    @DateTimeFormat(pattern = FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND)
    private LocalDateTime createTimeStart;

    @Schema(description = "创建时间结束")
    @DateTimeFormat(pattern = FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND)
    private LocalDateTime createTimeEnd;

    public void setTriggerId(String triggerId) {
        this.triggerId = emptyToNull(triggerId);
    }

    public void setStatus(String status) {
        this.status = splitToList(status);
    }

    public void setStatus(List<TriggerDefVersionStatus> status) {
        this.status = status;
    }

    public void setCreator(String creator) {
        this.creator = emptyToNull(creator);
    }

    private String emptyToNull(String value) {
        return StringUtils.hasText(value) ? value.trim() : null;
    }

    private List<TriggerDefVersionStatus> splitToList(String value) {
        if (!StringUtils.hasText(value)) {
            return null;
        }
        return Arrays.stream(value.split(","))
                .filter(StringUtils::hasText)
                .map(String::trim)
                .map(TriggerDefVersionStatus::valueOf)
                .toList();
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
