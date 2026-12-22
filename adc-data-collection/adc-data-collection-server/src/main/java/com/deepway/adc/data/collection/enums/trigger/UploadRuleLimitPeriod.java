package com.deepway.adc.data.collection.enums.trigger;

import com.baomidou.mybatisplus.annotation.EnumValue;
import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.WeekFields;
import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 上传规则引擎的上传限制统计周期，同时提供自然周期划分的计算能力。
 */
@Getter
@AllArgsConstructor
@Schema(description = "上传限制统计周期")
public enum UploadRuleLimitPeriod {

    DAY("day", "天"),
    WEEK("week", "周"),
    MONTH("month", "月");

    @EnumValue
    @JsonValue
    private final String code;

    private final String desc;

    @JsonCreator
    public static UploadRuleLimitPeriod fromCode(String value) {
        for (UploadRuleLimitPeriod period : values()) {
            if (period.code.equals(value) || period.name().equals(value)) {
                return period;
            }
        }
        throw new IllegalArgumentException("unsupported upload rule limit period: " + value);
    }

    /**
     * 该时刻所属的自然周期标识，作为配额用量行的主键组成：day=2026-09-15、week=2026-W37、month=2026-09。
     * <p>
     * 按自然周期而非逐日逐周滑动的窗口统计，否则车端与云端对「一天」的边界会有不同理解；
     * 周取 ISO 周（周一起算），跨年那一周用 weekBasedYear 避免同周两行。
     */
    public String periodKeyOf(LocalDateTime time) {
        LocalDate date = time.toLocalDate();
        return switch (this) {
            case DAY -> date.format(DateTimeFormatter.ISO_LOCAL_DATE);
            case WEEK -> "%04d-W%02d".formatted(date.get(WeekFields.ISO.weekBasedYear()), date.get(WeekFields.ISO.weekOfWeekBasedYear()));
            case MONTH -> date.format(DateTimeFormatter.ofPattern("yyyy-MM"));
        };
    }

    /**
     * 所属自然周期的起始时刻（含）。
     */
    public LocalDateTime periodBeginOf(LocalDateTime time) {
        LocalDate date = time.toLocalDate();
        return switch (this) {
            case DAY -> date.atStartOfDay();
            // 周一起算：减去本周已过天数（ISO 中周一=1）
            case WEEK -> date.minusDays(date.getDayOfWeek().getValue() - 1L).atStartOfDay();
            case MONTH -> date.withDayOfMonth(1).atStartOfDay();
        };
    }

    /**
     * 所属自然周期的结束时刻（不含），与 {@link #periodBeginOf} 配对构成左闭右开区间。
     */
    public LocalDateTime periodEndOf(LocalDateTime time) {
        LocalDateTime begin = periodBeginOf(time);
        return switch (this) {
            case DAY -> begin.plusDays(1);
            case WEEK -> begin.plusWeeks(1);
            case MONTH -> begin.plusMonths(1);
        };
    }
}
