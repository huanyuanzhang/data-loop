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

@Schema(description = "管理后台 - Trigger 定义分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class TriggerDefPageReqVO extends PageParam {

    @Schema(description = "Trigger ID")
    private String triggerId;

    @Schema(description = "Trigger 名称")
    private String name;

    @Schema(description = "Trigger 类型")
    private String triggerType;

    @Schema(description = "优先级")
    private String priority;

    @Schema(description = "是否启用")
    private Boolean enabled;

    @Schema(description = "创建时间起始")
    @DateTimeFormat(pattern = FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND)
    private LocalDateTime createTimeStart;

    @Schema(description = "创建时间结束")
    @DateTimeFormat(pattern = FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND)
    private LocalDateTime createTimeEnd;

    public void setTriggerId(String triggerId) {
        this.triggerId = emptyToNull(triggerId);
    }

    public void setName(String name) {
        this.name = emptyToNull(name);
    }

    public void setTriggerType(String triggerType) {
        this.triggerType = emptyToNull(triggerType);
    }

    public void setPriority(String priority) {
        this.priority = emptyToNull(priority);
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
