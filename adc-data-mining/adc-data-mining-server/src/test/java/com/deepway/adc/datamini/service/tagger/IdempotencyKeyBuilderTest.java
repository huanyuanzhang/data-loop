package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.framework.util.IdempotencyKeyBuilder;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

/**
 * 批次幂等键确定性单元测试（§5.3：同输入必同键，重放不产生重复 run）
 */
class IdempotencyKeyBuilderTest {

    @Test
    void deterministic() {
        String k1 = IdempotencyKeyBuilder.buildBatchKey("REALTIME", 100L, 1);
        String k2 = IdempotencyKeyBuilder.buildBatchKey("REALTIME", 100L, 1);
        assertEquals(k1, k2);
    }

    @Test
    void differentTaskOrAttemptYieldsDifferentKey() {
        String base = IdempotencyKeyBuilder.buildBatchKey("REALTIME", 100L, 1);
        assertNotEquals(base, IdempotencyKeyBuilder.buildBatchKey("REALTIME", 101L, 1));
        assertNotEquals(base, IdempotencyKeyBuilder.buildBatchKey("REALTIME", 100L, 2));
        assertNotEquals(base, IdempotencyKeyBuilder.buildBatchKey("RETAG", 100L, 1));
    }

    @Test
    void fixedLengthHex() {
        String key = IdempotencyKeyBuilder.buildBatchKey("REALTIME", 1L, 1);
        assertEquals(32, key.length());
        assertEquals(key, key.toLowerCase());
    }
}
