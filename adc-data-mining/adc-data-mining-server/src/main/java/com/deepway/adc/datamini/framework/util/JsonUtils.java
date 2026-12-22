package com.deepway.adc.datamini.framework.util;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;

/**
 * JSON 序列化工具类（基于 Jackson）
 * <p>
 * 支持 Java record、Lombok @Data、普通 POJO、Map / List 等所有常见类型。
 * 内部共享一个线程安全的 {@link ObjectMapper} 实例，避免重复创建。
 */
public final class JsonUtils {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    static {
        // Java 8+ 时间类型支持（LocalDate / LocalDateTime 等）
        MAPPER.registerModule(new JavaTimeModule());
        MAPPER.disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);
        // 忽略未知字段，反序列化更健壮
        MAPPER.disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);
        // null 字段不输出
        MAPPER.setSerializationInclusion(JsonInclude.Include.NON_NULL);
    }

    private JsonUtils() {
    }

    /**
     * 将对象序列化为 JSON 字符串。
     * <p>
     * 序列化失败时返回 {@code toString()} 结果，永不抛异常（适合日志场景）。
     *
     * @param obj 待序列化对象（record / POJO / Map / List 等）
     * @return JSON 字符串
     */
    public static String toJson(Object obj) {
        if (obj == null) {
            return "null";
        }
        try {
            return MAPPER.writeValueAsString(obj);
        } catch (JsonProcessingException e) {
            return String.valueOf(obj);
        }
    }

    /**
     * 将对象序列化为格式化（带缩进）JSON 字符串，用于日志输出可读场景。
     */
    public static String toPrettyJson(Object obj) {
        if (obj == null) {
            return "null";
        }
        try {
            return MAPPER.writerWithDefaultPrettyPrinter().writeValueAsString(obj);
        } catch (JsonProcessingException e) {
            return String.valueOf(obj);
        }
    }

    /**
     * 获取内部共享的 {@link ObjectMapper} 实例（需要自定义配置时慎用）。
     */
    public static ObjectMapper getMapper() {
        return MAPPER;
    }
}
