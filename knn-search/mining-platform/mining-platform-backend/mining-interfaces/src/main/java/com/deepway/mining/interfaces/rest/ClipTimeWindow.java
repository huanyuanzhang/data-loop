package com.deepway.mining.interfaces.rest;

import com.deepway.mining.domain.MiningDomain.DomainException;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;

/**
 * 片段起始时间窗归一化：把调用方传来的 ISO 时间串转成 SelectDB datetime 可直接比较的字面量。
 */
final class ClipTimeWindow {
    private static final DateTimeFormatter SQL_TS = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss.SSS");

    private ClipTimeWindow() {}

    /**
     * 闭区间窗口：纯日期按整日展开（下界 00:00:00.000、上界 23:59:59.999），
     * 起止倒置时先对调原始入参再展开，避免对调后丢掉「覆盖整日」语义。
     */
    static String[] window(String rawStart, String rawEnd) {
        LocalDateTime cmpStart = parse(rawStart, LocalTime.MIN);
        LocalDateTime cmpEnd = parse(rawEnd, LocalTime.MIN);
        boolean inverted = cmpStart != null && cmpEnd != null && cmpStart.isAfter(cmpEnd);
        String start = inverted ? rawEnd : rawStart;
        String end = inverted ? rawStart : rawEnd;
        return new String[]{
                render(parse(start, LocalTime.MIN)),
                render(parse(end, LocalTime.MAX))
        };
    }

    static String normalizeLower(String raw) {
        return render(parse(raw, LocalTime.MIN));
    }

    static String normalizeUpper(String raw) {
        return render(parse(raw, LocalTime.MAX));
    }

    /**
     * 东八区日历日口径：只截取字符串里的日期/时间字面量，Z 与 +08:00 之类的偏移一律不做换算，
     * 与数据挖掘后端 DtRangeResolver（取 ISO 串日期部分）保持一致。
     */
    private static LocalDateTime parse(String raw, LocalTime bareDateDefault) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String v = raw.trim();
        int tz = tzStart(v);
        if (tz > 0) {
            v = v.substring(0, tz);
        }
        v = v.replace('T', ' ').trim();
        try {
            if (v.length() <= 10) {
                return LocalDate.parse(v, DateTimeFormatter.ISO_LOCAL_DATE).atTime(bareDateDefault);
            }
            return LocalDateTime.parse(v.replace(' ', 'T'), DateTimeFormatter.ISO_LOCAL_DATE_TIME);
        } catch (Exception ex) {
            throw new DomainException("INVALID_ARGUMENT",
                    "时间格式需为 ISO 日期或日期时间（如 2026-08-08 或 2026-08-08T12:19:03.967），收到：" + raw);
        }
    }

    private static int tzStart(String v) {
        // 前 10 位是日期部分，之后的 Z / +hh:mm / -hh:mm 属于偏移标记
        for (int i = Math.min(10, v.length()); i < v.length(); i++) {
            char c = v.charAt(i);
            if (c == 'Z' || c == 'z' || c == '+') {
                return i;
            }
            if (c == '-' && i > 10) {
                return i;
            }
        }
        return -1;
    }

    private static String render(LocalDateTime ts) {
        return ts == null ? null : ts.format(SQL_TS);
    }
}
