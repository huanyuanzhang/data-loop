package com.deepway.adc.data.collection.service.trigger;

import com.deepway.adc.data.collection.enums.trigger.TriggerConstants;
import com.deepway.adc.data.collection.enums.trigger.TriggerSoftwareVersion;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RLock;
import org.springframework.util.StringUtils;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * Trigger 模块公共工具：时间/字符串/JSON 取值转换与分布式锁基础操作。
 * <p>
 * 全部为无状态静态方法，供拆分后的各领域 Service 共用，建议以静态导入方式使用：
 * {@code import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.*;}
 */
@Slf4j
public final class TriggerCommonUtils {

    public static final ObjectMapper OBJECT_MAPPER = new ObjectMapper()
            .registerModule(new JavaTimeModule())
            .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS)
            .configure(SerializationFeature.ORDER_MAP_ENTRIES_BY_KEYS, true);

    private TriggerCommonUtils() {
    }

    public static LocalDateTime now() {
        return LocalDateTime.now();
    }

    public static LocalDateTime toLocalDateTime(Long epochMillis) {
        return epochMillis == null ? null : LocalDateTime.ofInstant(Instant.ofEpochMilli(epochMillis), ZoneId.systemDefault());
    }

    public static LocalDateTime parseTime(Long epochMillis, String... dateTimes) {
        if (epochMillis != null) {
            return toLocalDateTime(epochMillis);
        }
        for (String dateTime : dateTimes) {
            if (!StringUtils.hasText(dateTime)) {
                continue;
            }
            try {
                return LocalDateTime.parse(dateTime, DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss"));
            } catch (Exception ignored) {
                try {
                    return LocalDateTime.parse(dateTime);
                } catch (Exception ignoredAgain) {
                    log.debug("parseTime,忽略无法解析的时间,value={}", dateTime);
                }
            }
        }
        return now();
    }

    public static long toEpochSecond(LocalDateTime time) {
        return time.atZone(ZoneId.systemDefault()).toEpochSecond();
    }

    public static Long toEpochMilli(LocalDateTime time) {
        return time == null ? null : time.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
    }

    public static String defaultString(String value, String defaultValue) {
        return StringUtils.hasText(value) ? value : defaultValue;
    }

    /**
     * 去除 VIN 首尾空白，空白串归一为 null。
     */
    public static String normalizeVin(String vin) {
        return StringUtils.hasText(vin) ? vin.trim() : null;
    }

    /**
     * VIN 合法性校验：非空且长度为标准 17 位，与配置下发链路的过滤规则保持一致。
     */
    public static boolean isValidVin(String vin) {
        String normalized = normalizeVin(vin);
        return normalized != null && normalized.length() == TriggerConstants.VIN_STANDARD_LENGTH;
    }

    public static String fileName(String filePath) {
        int index = filePath.lastIndexOf('/');
        return index >= 0 ? filePath.substring(index + 1) : filePath;
    }

    /**
     * 去掉 .zstd/.zst 压缩后缀后取文件数据类型（扩展名，统一小写）；
     * 文件名无法推断（无扩展名、隐藏文件、纯压缩后缀）时返回 null。
     */
    public static String dataType(String filePath) {
        if (!StringUtils.hasText(filePath)) {
            return null;
        }
        String lowerCaseName = fileName(filePath).toLowerCase(Locale.ROOT);
        if (lowerCaseName.endsWith(".zstd")) {
            lowerCaseName = lowerCaseName.substring(0, lowerCaseName.length() - ".zstd".length());
        } else if (lowerCaseName.endsWith(".zst")) {
            lowerCaseName = lowerCaseName.substring(0, lowerCaseName.length() - ".zst".length());
        }
        int lastDot = lowerCaseName.lastIndexOf('.');
        if (lastDot <= 0 || lastDot == lowerCaseName.length() - 1) {
            return null;
        }
        return lowerCaseName.substring(lastDot + 1);
    }

    public static Long toLong(Object value) {
        if (value instanceof Number number) {
            return number.longValue();
        }
        if (value == null) {
            return null;
        }
        return Long.valueOf(value.toString());
    }

    public static JsonNode nodeValue(JsonNode node, String... names) {
        if (node == null) {
            return null;
        }
        node = parseMaybeJson(node);
        for (String name : names) {
            JsonNode value = node.get(name);
            if (value != null && !value.isNull() && !value.isMissingNode()) {
                return value;
            }
        }
        return null;
    }

    public static JsonNode firstExisting(JsonNode node, String... names) {
        if (node == null) {
            return OBJECT_MAPPER.missingNode();
        }
        for (String name : names) {
            JsonNode value = node.path(name);
            if (!value.isMissingNode()) {
                return value;
            }
        }
        return OBJECT_MAPPER.missingNode();
    }

    public static String textValue(JsonNode node, String... names) {
        JsonNode value = nodeValue(node, names);
        return value == null ? null : value.asText();
    }

    public static Integer intValue(JsonNode node, String... names) {
        JsonNode value = nodeValue(node, names);
        return value == null || !value.isNumber() && !value.isTextual() ? null : value.asInt();
    }

    public static Integer intValue(Map<String, Object> values, String name) {
        return values == null ? null : intValue(values.get(name));
    }

    public static Integer intValue(Object value) {
        if (value instanceof Number number) {
            return number.intValue();
        }
        if (value instanceof String str && StringUtils.hasText(str)) {
            try {
                return Integer.parseInt(str);
            } catch (NumberFormatException ignored) {
                return null;
            }
        }
        return null;
    }

    public static int defaultInteger(Integer value, int defaultValue) {
        return value == null ? defaultValue : value;
    }

    public static Long longValue(JsonNode node, String... names) {
        JsonNode value = nodeValue(node, names);
        return value == null || !value.isNumber() && !value.isTextual() ? null : value.asLong();
    }

    public static Double doubleValue(JsonNode node, String... names) {
        JsonNode value = nodeValue(node, names);
        return value == null || !value.isNumber() && !value.isTextual() ? null : value.asDouble();
    }

    public static Boolean boolValue(JsonNode node, String... names) {
        JsonNode value = nodeValue(node, names);
        return value == null || !value.isBoolean() && !value.isTextual() ? null : value.asBoolean();
    }

    @SuppressWarnings("unchecked")
    public static Map<String, Object> toMap(JsonNode node) {
        if (node == null || !node.isObject()) {
            return null;
        }
        return OBJECT_MAPPER.convertValue(node, Map.class);
    }

    @SuppressWarnings("unchecked")
    public static List<Map<String, Object>> toListMap(JsonNode node) {
        if (node == null || !node.isArray()) {
            return Collections.emptyList();
        }
        return OBJECT_MAPPER.convertValue(node, List.class);
    }

    public static List<String> toStringList(JsonNode node) {
        if (node == null || !node.isArray()) {
            return Collections.emptyList();
        }
        List<String> values = new ArrayList<>();
        node.forEach(item -> values.add(item.asText()));
        return values;
    }

    public static String firstText(String... values) {
        for (String value : values) {
            if (StringUtils.hasText(value)) {
                return value;
            }
        }
        return null;
    }

    /**
     * 标准化软件版本号用于比较：转大写、剥掉开头的 V 前缀与末尾的版本类型后缀（RD/STABLE）。
     * 例如 V2.9.1.2-26W36-RD -> 2.9.1.2-26W36。
     * <p>
     * 配置侧（Trigger 配置、上传规则引擎）与车端上报的版本号都要先过这里，否则带不带后缀/前缀会比出错误结果。
     */
    public static String normalizeSoftwareVersion(String version) {
        if (version == null) {
            return "";
        }
        String upper = version.toUpperCase(Locale.ROOT);
        // 剥掉前导 V（车端版本号常见 V2.9.0.0-RD 格式，配置侧通常不带 V）
        if (upper.startsWith("V") && upper.length() > 1 && upper.charAt(1) >= '0' && upper.charAt(1) <= '9') {
            upper = upper.substring(1);
        }
        String[] parts = upper.split("-");
        if (parts.length > 1) {
            String last = parts[parts.length - 1];
            for (TriggerSoftwareVersion softwareVersion : TriggerSoftwareVersion.values()) {
                for (String suffix : softwareVersion.getSuffixes()) {
                    if (suffix.equalsIgnoreCase(last)) {
                        return upper.substring(0, upper.lastIndexOf('-'));
                    }
                }
            }
        }
        return upper;
    }

    /**
     * 比较两个软件版本号：按 {@code .} 或 {@code -} 分段逐段比较，数字段按数值比、其余按字符串比。
     *
     * @return 正数表示 v1 大于 v2，负数表示 v1 小于 v2，0 表示相等
     */
    public static int compareSoftwareVersions(String v1, String v2) {
        String left = v1 == null ? "" : v1;
        String right = v2 == null ? "" : v2;
        if (left.equals(right)) {
            return 0;
        }
        String[] parts1 = left.split("[.\\-]");
        String[] parts2 = right.split("[.\\-]");
        int maxLen = Math.max(parts1.length, parts2.length);
        for (int i = 0; i < maxLen; i++) {
            String p1 = i < parts1.length ? parts1[i] : "";
            String p2 = i < parts2.length ? parts2[i] : "";
            int cmp = compareVersionPart(p1, p2);
            if (cmp != 0) {
                return cmp;
            }
        }
        return 0;
    }

    private static int compareVersionPart(String p1, String p2) {
        try {
            long n1 = p1.isEmpty() ? 0 : Long.parseLong(p1);
            long n2 = p2.isEmpty() ? 0 : Long.parseLong(p2);
            return Long.compare(n1, n2);
        } catch (NumberFormatException e) {
            // 非数字段（如 V2 的前缀、周编号 26W36）按字符串比较
            return p1.compareTo(p2);
        }
    }

    /**
     * 文本节点若形如 JSON 对象/数组则尝试解析，解析失败原样返回。
     */
    public static JsonNode parseMaybeJson(JsonNode node) {
        if (node == null || node.isNull()) {
            return null;
        }
        if (!node.isTextual()) {
            return node;
        }
        String value = node.asText();
        if (!StringUtils.hasText(value) || !(value.trim().startsWith("{") || value.trim().startsWith("["))) {
            return node;
        }
        try {
            return OBJECT_MAPPER.readTree(value);
        } catch (JsonProcessingException e) {
            log.warn("parseMaybeJson,serviceData.jsonData 不是合法 JSON,value={}", value);
            return node;
        }
    }

    public static boolean tryLock(RLock lock, String lockKey, long waitTime, long leaseTime, TimeUnit unit) {
        try {
            return lock.tryLock(waitTime, leaseTime, unit);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("interrupted while acquiring lock: " + lockKey, e);
        }
    }

    public static boolean tryLock(RLock lock, String lockKey, long waitTime, TimeUnit unit) {
        try {
            return lock.tryLock(waitTime, unit);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("interrupted while acquiring lock: " + lockKey, e);
        }
    }

    public static void unlock(RLock lock) {
        if (lock != null && lock.isHeldByCurrentThread()) {
            lock.unlock();
        }
    }
}
