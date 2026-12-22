package com.deepway.adc.data.collection.service.tagging.support;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;

/**
 * clip_no 解析器（技术方案 3.1）。
 *
 * <p>CLIP 名本身编码了车编号与起止时刻，样例：
 * {@code clip_E2521_1454_20260805_20260805161554978_20260805161624978}
 * = clip_车编号_日期_起始时刻_结束时刻。车编号自带下划线（E2521_1454），
 * 故从尾部按固定段位反推：末段=结束(17位)、次末=起始(17位)、第三末=日期(8位)，
 * 其间到首段 clip 之前的全部 token 用下划线拼回车编号。</p>
 *
 * <p>只有名字、缺结构化字段时靠本解析兜底；解析不出抛 {@link ClipNoParseException}，
 * 由消费者决定重试或记匹配失败，不静默猜测。</p>
 */
public final class ClipNoParser {

    /** 业务时刻统一按 Asia/Shanghai 解释，与作业 biz_date、跨零点匹配口径一致。 */
    private static final ZoneId ZONE_SHANGHAI = ZoneId.of("Asia/Shanghai");
    private static final String CLIP_PREFIX = "clip";
    /** 日期段 yyyyMMdd，8 位。 */
    private static final DateTimeFormatter DATE_FORMATTER = DateTimeFormatter.ofPattern("yyyyMMdd");
    /** 时刻段 yyyyMMddHHmmssSSS，17 位（毫秒）。 */
    private static final DateTimeFormatter TIME_FORMATTER = DateTimeFormatter.ofPattern("yyyyMMddHHmmssSSS");
    private static final int DATE_LENGTH = 8;
    private static final int TIME_LENGTH = 17;
    /** clip + 车编号至少 1 段 + 日期 + 起始 + 结束 = 至少 5 段。 */
    private static final int MIN_PART_COUNT = 5;

    private ClipNoParser() {
    }

    /**
     * 解析 clip_no。
     *
     * @param clipNo CLIP 全名
     * @return 解析出的车编号、业务日期、起止毫秒时间戳
     * @throws ClipNoParseException 格式非法或段位缺失
     */
    public static ClipNoMeta parse(String clipNo) {
        if (clipNo == null || clipNo.isBlank()) {
            throw new ClipNoParseException("clip_no 为空");
        }
        String[] parts = clipNo.split("_");
        if (parts.length < MIN_PART_COUNT || !CLIP_PREFIX.equals(parts[0])) {
            throw new ClipNoParseException("clip_no 段位不足或前缀非 clip：" + clipNo);
        }
        // 从尾部按固定段位取结束、起始、日期，其余（首段 clip 之后到日期之前）拼回车编号。
        String endText = parts[parts.length - 1];
        String startText = parts[parts.length - 2];
        String dateText = parts[parts.length - 3];
        int vehicleEndIndexExclusive = parts.length - 3;
        StringBuilder vehicleNoBuilder = new StringBuilder();
        for (int i = 1; i < vehicleEndIndexExclusive; i++) {
            if (i > 1) {
                vehicleNoBuilder.append('_');
            }
            vehicleNoBuilder.append(parts[i]);
        }
        String vehicleNo = vehicleNoBuilder.toString();
        if (vehicleNo.isBlank()) {
            throw new ClipNoParseException("clip_no 车编号为空：" + clipNo);
        }
        if (dateText.length() != DATE_LENGTH) {
            throw new ClipNoParseException("clip_no 日期段非 8 位：" + dateText);
        }
        if (startText.length() != TIME_LENGTH || endText.length() != TIME_LENGTH) {
            throw new ClipNoParseException("clip_no 起止时刻段非 17 位：" + startText + "/" + endText);
        }
        try {
            LocalDate bizDate = LocalDate.parse(dateText, DATE_FORMATTER);
            long startTime = toEpochMilli(startText);
            long endTime = toEpochMilli(endText);
            if (endTime <= startTime) {
                throw new ClipNoParseException("clip_no 结束不晚于开始：" + clipNo);
            }
            return new ClipNoMeta(vehicleNo, bizDate, startTime, endTime);
        } catch (ClipNoParseException e) {
            throw e;
        } catch (RuntimeException e) {
            throw new ClipNoParseException("clip_no 时间解析失败：" + clipNo, e);
        }
    }

    private static long toEpochMilli(String timeText) {
        LocalDateTime dateTime = LocalDateTime.parse(timeText, TIME_FORMATTER);
        return dateTime.atZone(ZONE_SHANGHAI).toInstant().toEpochMilli();
    }

    /** clip_no 解析结果。 */
    public record ClipNoMeta(String vehicleNo, LocalDate bizDate, long startTime, long endTime) {
    }

    /** clip_no 解析异常，携带可读原因供台账 match_error 落库。 */
    public static class ClipNoParseException extends RuntimeException {
        public ClipNoParseException(String message) {
            super(message);
        }

        public ClipNoParseException(String message, Throwable cause) {
            super(message, cause);
        }
    }
}
