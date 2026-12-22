package com.deepway.adc.datamini.service.support;

/**
 * Tagger 版本号比较（收敛规则 §3.3 / 防线②判定的基础工具，纯函数便于单测）
 * <p>
 * 支持形如 "v1.4"、"1.10.2" 的数字段版本号：去除 v/V 前缀后按 "." 分段逐段数值比较，
 * 段数不足视为 0（1.4 == 1.4.0）；null 视为最小。
 */
public final class TaggerVersionCompare {

    private TaggerVersionCompare() {
    }

    /**
     * @return 负数表示 v1 &lt; v2；0 相等；正数表示 v1 &gt; v2
     */
    public static int compare(String v1, String v2) {
        if (v1 == null && v2 == null) {
            return 0;
        }
        if (v1 == null) {
            return -1;
        }
        if (v2 == null) {
            return 1;
        }
        String[] seg1 = normalize(v1);
        String[] seg2 = normalize(v2);
        int len = Math.max(seg1.length, seg2.length);
        for (int i = 0; i < len; i++) {
            int s1 = segment(seg1, i);
            int s2 = segment(seg2, i);
            if (s1 != s2) {
                return Integer.compare(s1, s2);
            }
        }
        return 0;
    }

    private static String[] normalize(String version) {
        String v = version.trim();
        if (v.length() > 0 && (v.charAt(0) == 'v' || v.charAt(0) == 'V')) {
            v = v.substring(1);
        }
        return v.split("\\.");
    }

    private static int segment(String[] segments, int index) {
        if (index >= segments.length) {
            return 0;
        }
        try {
            return Integer.parseInt(segments[index].trim());
        } catch (NumberFormatException e) {
            // 非数字段（如 rc1）不参与数值比较，视为 0；账本仍照实记录原始字符串
            return 0;
        }
    }
}
