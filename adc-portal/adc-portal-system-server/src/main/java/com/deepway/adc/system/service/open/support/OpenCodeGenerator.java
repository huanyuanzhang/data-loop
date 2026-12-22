package com.deepway.adc.system.service.open.support;

import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;

/**
 * 开放平台业务编码生成器。
 *
 * <p>编码包含毫秒时间戳和随机后缀，便于人工识别创建时间，同时避免多实例并发创建时依赖单机序列。</p>
 */
public final class OpenCodeGenerator {

    private static final DateTimeFormatter TIMESTAMP_FORMATTER =
            DateTimeFormatter.ofPattern("yyyyMMddHHmmssSSS");
    private static final String RANDOM_CHARS = "0123456789abcdefghijklmnopqrstuvwxyz";
    private static final int RANDOM_LENGTH = 8;
    private static final SecureRandom RANDOM = new SecureRandom();

    private OpenCodeGenerator() {
    }

    public static String nextAppCode() {
        return nextCode("app");
    }

    public static String nextApiCode() {
        return nextCode("api");
    }

    private static String nextCode(String prefix) {
        StringBuilder randomPart = new StringBuilder(RANDOM_LENGTH);
        for (int i = 0; i < RANDOM_LENGTH; i++) {
            randomPart.append(RANDOM_CHARS.charAt(RANDOM.nextInt(RANDOM_CHARS.length())));
        }
        return prefix + LocalDateTime.now().format(TIMESTAMP_FORMATTER) + randomPart;
    }
}
