package com.deepway.adc.data.management.util;

import org.apache.commons.lang3.StringUtils;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 车号格式工具类
 */
public class VehicleNoUtils {

    private static final Pattern VEHICLE_NO_PATTERN = Pattern.compile("^(.{5})\\((\\d{4})\\)$");

    /**
     * 车号格式归一化：仅对 "前5位+括号内4位数字" 格式转换，如 E2521(2221) → E2521_2221
     * 其他格式（如 单车、E1801-2(长兴编队-接待/测试)）原样返回
     */
    public static String normalize(String vehicleNo) {
        if (StringUtils.isBlank(vehicleNo)) {
            return vehicleNo;
        }
        Matcher matcher = VEHICLE_NO_PATTERN.matcher(vehicleNo);
        if (matcher.matches()) {
            return matcher.group(1) + "_" + matcher.group(2);
        }
        return vehicleNo;
    }

    private VehicleNoUtils() {
    }
}
