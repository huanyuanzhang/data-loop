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

@Schema(description = "管理后台 - Trigger 配置分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class TriggerConfigPageReqVO extends PageParam {

    @Schema(description = "配置 ID")
    private String configId;

    @Schema(description = "配置名称")
    private String configName;

    @Schema(description = "状态")
    private List<String> status = new ArrayList<>();

    @Schema(description = "创建人")
    private String creator;

    @Schema(description = "创建时间起始")
    @DateTimeFormat(pattern = FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND)
    private LocalDateTime createTimeStart;

    @Schema(description = "创建时间结束")
    @DateTimeFormat(pattern = FORMAT_YEAR_MONTH_DAY_HOUR_MINUTE_SECOND)
    private LocalDateTime createTimeEnd;

    public void setConfigId(String configId) {
        this.configId = emptyToNull(configId);
    }

    public void setConfigName(String configName) {
        this.configName = emptyToNull(configName);
    }

    public void setStatus(String status) {
        this.status = splitToList(status);
    }

    public void setStatus(List<String> status) {
        this.status = trimList(status);
    }

    public void setCreator(String creator) {
        this.creator = emptyToNull(creator);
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
