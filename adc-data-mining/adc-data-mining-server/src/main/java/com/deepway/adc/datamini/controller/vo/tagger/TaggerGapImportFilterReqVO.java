package com.deepway.adc.datamini.controller.vo.tagger;

import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.List;

/**
 * Tagger 缺口条件导入筛选条件：按 dm_clip 条件批量圈选 clip 后导入缺口。
 * <p>
 * 状态服务端固定 STANDARDIZED（标准化完成），不接受前端传值；至少填写一个筛选条件，
 * 防止误触发全量扫描（dm_clip 数百万级，条件导入同步执行带 clip 数上限）。
 */
@Data
@Schema(description = "Tagger 缺口条件导入筛选条件")
public class TaggerGapImportFilterReqVO {

    @Schema(description = "clip 创建时间范围（入库时间 create_time，支持 'yyyy-MM-dd HH:mm:ss' 与 ISO 8601，不支持相对时间 days）")
    @Valid
    private TimeRangeReqVO createTime;

    @Schema(description = "clip 采集时间范围（clip start_time，支持 'yyyy-MM-dd HH:mm:ss' 与 ISO 8601，不支持相对时间 days）")
    @Valid
    private TimeRangeReqVO collectTime;

    @Schema(description = "clip 编码批量过滤（精确 IN，服务端 trim/去空/去重）")
    @Size(max = 10000, message = "clipNos 批量上限 10000")
    private List<String> clipNos;

    @Schema(description = "车辆编码批量过滤（精确 IN，服务端 trim/去空/去重）")
    @Size(max = 1000, message = "vehicleIds 批量上限 1000")
    private List<String> vehicleIds;

    @AssertTrue(message = "至少填写一个筛选条件（创建时间 / 采集时间 / clip 编码 / 车辆编码）")
    public boolean isFilterPresent() {
        return hasText(rangeStart(createTime)) || hasText(rangeEnd(createTime))
                || hasText(rangeStart(collectTime)) || hasText(rangeEnd(collectTime))
                || hasItems(clipNos) || hasItems(vehicleIds);
    }

    @AssertTrue(message = "时间范围非法：start/end 须成对、可解析（yyyy-MM-dd HH:mm:ss 或 ISO 8601）且 start <= end，不支持相对时间 days")
    public boolean isTimeRangeValid() {
        return rangeValid(createTime) && rangeValid(collectTime);
    }

    /**
     * 解析时间串，非法返回 null。容忍三种前端形态：
     * <ol>
     *   <li>带偏移量 ISO 8601：{@code 2026-08-01T00:00:00+08:00}；</li>
     *   <li>纯 Instant：{@code 2026-08-01T00:00:00Z}；</li>
     *   <li>无时区本地日期时间：{@code 2026-08-01 00:00:00}、{@code 2026-08-01T00:00:00}、
     *       {@code 2026-08-01 00:00}（秒可省略），按系统时区（Asia/Shanghai，与 DB 会话时区一致）解释。</li>
     * </ol>
     * 不支持纯日期 {@code yyyy-MM-dd}：end 传日期当天零点会静默排除当日数据，语义含糊，由前端传完整时间。
     */
    public static Instant parseTime(String raw) {
        if (!hasText(raw)) {
            return null;
        }
        String value = raw.trim();
        try {
            return OffsetDateTime.parse(value).toInstant();
        } catch (DateTimeParseException e) {
            // 无偏移量形态，继续尝试纯 Instant
        }
        try {
            return Instant.parse(value);
        } catch (DateTimeParseException e) {
            // 无 Z 形态，继续尝试本地日期时间
        }
        try {
            return LocalDateTime.parse(value.replace(' ', 'T'))
                    .atZone(ZoneId.systemDefault()).toInstant();
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    private static boolean rangeValid(TimeRangeReqVO range) {
        if (range == null) {
            return true;
        }
        if (range.getDays() != null) {
            return false;
        }
        boolean hasStart = hasText(range.getStart());
        boolean hasEnd = hasText(range.getEnd());
        if (!hasStart && !hasEnd) {
            return true;
        }
        if (hasStart != hasEnd) {
            return false;
        }
        Instant start = parseTime(range.getStart());
        Instant end = parseTime(range.getEnd());
        if (start == null || end == null) {
            return false;
        }
        return !start.isAfter(end);
    }

    private static String rangeStart(TimeRangeReqVO range) {
        return range == null ? null : range.getStart();
    }

    private static String rangeEnd(TimeRangeReqVO range) {
        return range == null ? null : range.getEnd();
    }

    private static boolean hasText(String raw) {
        return raw != null && !raw.isBlank();
    }

    private static boolean hasItems(List<String> items) {
        return items != null && items.stream().anyMatch(c -> c != null && !c.isBlank());
    }
}
