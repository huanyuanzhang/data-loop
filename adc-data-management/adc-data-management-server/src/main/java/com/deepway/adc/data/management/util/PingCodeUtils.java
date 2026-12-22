package com.deepway.adc.data.management.util;

import cn.hutool.core.date.DateUtil;
import org.springframework.util.CollectionUtils;
import org.springframework.util.StringUtils;

import java.util.Collection;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.stream.Collectors;

/**
 * PingCode 属性解析工具。
 */
public final class PingCodeUtils {

    public static final String SOURCE_PROPERTY_KEY = "chuangjianlaiyuan";
    public static final String SOURCE_TUI_OPTION_TEXT = "tui";
    public static final String SOURCE_TRIGGER_OPTION_TEXT = "trigger";
    public static final String SOURCE_MPCI_OPTION_TEXT = "mpci";
    public static final String ISSUE_TIME_PROPERTY_KEY = "wentifashengshijian";

    private PingCodeUtils() {
    }

    public static String propertyAsString(Map<String, Object> properties, String key) {
        if (!StringUtils.hasText(key) || CollectionUtils.isEmpty(properties)) {
            return null;
        }
        Object value = properties.get(key);
        if (value == null) {
            return null;
        }
        if (value instanceof Collection) {
            return ((Collection<?>) value).stream()
                    .filter(Objects::nonNull)
                    .map(String::valueOf)
                    .filter(StringUtils::hasText)
                    .collect(Collectors.joining(","));
        }
        return String.valueOf(value);
    }

    public static boolean hasVehicleProperty(Map<String, Object> properties, String vehiclePropertyKey) {
        return extractVehicleOptionIds(properties, vehiclePropertyKey).stream().anyMatch(StringUtils::hasText);
    }

    public static List<String> extractVehicleOptionIds(Map<String, Object> properties, String vehiclePropertyKey) {
        if (CollectionUtils.isEmpty(properties)) {
            return Collections.emptyList();
        }
        if (!StringUtils.hasText(vehiclePropertyKey)) {
            return Collections.emptyList();
        }
        Object vehicleObj = properties.get(vehiclePropertyKey);
        if (vehicleObj == null) {
            return Collections.emptyList();
        }
        if (vehicleObj instanceof Collection) {
            return ((Collection<?>) vehicleObj).stream()
                    .filter(Objects::nonNull)
                    .map(String::valueOf)
                    .filter(StringUtils::hasText)
                    .collect(Collectors.toList());
        }
        String singleId = String.valueOf(vehicleObj);
        return StringUtils.hasText(singleId) ? Collections.singletonList(singleId) : Collections.emptyList();
    }

    public static Date resolveWebhookTime(Long timestamp, String fallback) {
        if (StringUtils.hasText(fallback)) {
            try {
                if (fallback.chars().allMatch(Character::isDigit)) {
                    long value = Long.parseLong(fallback);
                    return new Date(value < 1000000000000L ? value * 1000 : value);
                }
                return DateUtil.parse(fallback);
            } catch (Exception ignored) {
                // Fall back to PingCode timestamp/current time.
            }
        }
        long safeTimestamp = Optional.ofNullable(timestamp).orElse(System.currentTimeMillis() / 1000);
        return new Date(safeTimestamp < 1000000000000L ? safeTimestamp * 1000 : safeTimestamp);
    }
}
