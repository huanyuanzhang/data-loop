package com.deepway.adc.datamini.framework.util;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;

/**
 * 批次幂等键构造器（设计文档 §5.3）
 * <p>
 * 键 = SHA-256(触发类型:任务ID:尝试序号) 截断为 32 位十六进制。
 * 同一任务同一尝试序号重放必得同键——重复提交不产生重复 run（dispatch_batch ON CONFLICT 兜底）；
 * 发起失败后复用同键重试（P1）或递增序号重新发起。
 */
public final class IdempotencyKeyBuilder {

    private IdempotencyKeyBuilder() {
    }

    /**
     * @param triggerType 触发类型（P0 固定 REALTIME）
     * @param taskId      任务行 ID（攒批实例行）
     * @param attempt     尝试序号（P0 首次发起恒为 1）
     */
    public static String buildBatchKey(String triggerType, Long taskId, int attempt) {
        String raw = triggerType + ":" + taskId + ":" + attempt;
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(raw.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash).substring(0, 32);
        } catch (NoSuchAlgorithmException e) {
            // JDK 必带 SHA-256，理论不可达
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }
}
