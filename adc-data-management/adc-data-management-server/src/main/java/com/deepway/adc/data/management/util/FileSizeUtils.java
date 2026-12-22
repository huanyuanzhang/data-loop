package com.deepway.adc.data.management.util;

import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * 文件大小工具类：按 1024 进制自适应单位显示
 */
public class FileSizeUtils {

    public static final long BYTES_PER_KB = 1024L;
    public static final long BYTES_PER_MB = 1024L * 1024;
    public static final long BYTES_PER_GB = 1024L * 1024 * 1024;

    private FileSizeUtils() {
    }

    /**
     * 大小自适应显示：>=1GB 显示 GB，>=1MB 显示 MB，否则显示 KB
     */
    public static String formatSize(long bytes) {
        if (bytes >= BYTES_PER_GB) {
            return BigDecimal.valueOf(bytes).divide(BigDecimal.valueOf(BYTES_PER_GB), 2, RoundingMode.HALF_UP) + "GB";
        }
        if (bytes >= BYTES_PER_MB) {
            return BigDecimal.valueOf(bytes).divide(BigDecimal.valueOf(BYTES_PER_MB), 2, RoundingMode.HALF_UP) + "MB";
        }
        return BigDecimal.valueOf(bytes).divide(BigDecimal.valueOf(BYTES_PER_KB), 2, RoundingMode.HALF_UP) + "KB";
    }
}
