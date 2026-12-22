package com.deepway.adc.data.management.util;

public class TimeUtils {

    private TimeUtils() {
    }

    /**
     * 将时间戳转为纳秒，自动判断是秒级还是毫秒级（秒级时间戳小于 10^11）
     */
    public static Long toNanos(Long timestamp) {
        if (timestamp == null) {
            return null;
        }
        if (timestamp < 1_000_000_0000L) {
            return timestamp * 1_000_000_000L;
        }
        return timestamp * 1_000_000L;
    }
}
