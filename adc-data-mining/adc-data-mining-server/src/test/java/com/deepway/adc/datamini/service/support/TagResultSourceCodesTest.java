package com.deepway.adc.datamini.service.support;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class TagResultSourceCodesTest {

    @Test
    void shouldTreatNullAndEmptyAsNoFilter() {
        assertNull(TagResultSourceCodes.firstInvalid(null));
        assertNull(TagResultSourceCodes.firstInvalid(List.of()));
        assertNull(TagResultSourceCodes.normalize(null));
        assertNull(TagResultSourceCodes.normalize(List.of()));
        assertFalse(TagResultSourceCodes.hasAny(null));
        assertFalse(TagResultSourceCodes.hasAny(List.of()));
    }

    @Test
    void shouldTrimAndDedupePreservingOrder() {
        assertEquals(List.of("AI", "MANUAL"),
                TagResultSourceCodes.normalize(List.of(" AI ", "MANUAL", "AI")));
    }

    @Test
    void shouldRejectBlankAndUnknownCodes() {
        assertEquals(" ", TagResultSourceCodes.firstInvalid(List.of(" ")));
        assertEquals("ai", TagResultSourceCodes.firstInvalid(List.of("AI", "ai")), "code 精确匹配，大小写敏感");
        assertEquals("NOT_A_SOURCE", TagResultSourceCodes.firstInvalid(List.of("NOT_A_SOURCE")));
        assertNull(TagResultSourceCodes.firstInvalid(List.of("AI", "MANUAL")));
    }

    @Test
    void shouldDetectAnyEffectiveSource() {
        assertFalse(TagResultSourceCodes.hasAny(List.of(" ")), "空白来源不算有效过滤");
        assertTrue(TagResultSourceCodes.hasAny(List.of("AI")));
    }
}
