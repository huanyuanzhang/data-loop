package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.enums.TaggerErrorCodeEnum;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 错误码分类单元测试（§3.4：parse 宽松解析 + GapAction 归类 + 自动重试标注）
 */
class TaggerErrorCodeEnumTest {

    @Test
    void parseKnownCodes() {
        assertSame(TaggerErrorCodeEnum.VERSION_MISMATCH, TaggerErrorCodeEnum.parse("VERSION_MISMATCH"));
        assertSame(TaggerErrorCodeEnum.ALREADY_TAGGED, TaggerErrorCodeEnum.parse("already_tagged"));
        assertSame(TaggerErrorCodeEnum.LOW_CONFIDENCE, TaggerErrorCodeEnum.parse(" LOW_CONFIDENCE "));
    }

    @Test
    void parseUnknownFallsBackToOther() {
        assertSame(TaggerErrorCodeEnum.OTHER, TaggerErrorCodeEnum.parse("SOMETHING_NEW"));
        assertSame(TaggerErrorCodeEnum.OTHER, TaggerErrorCodeEnum.parse(null));
        assertSame(TaggerErrorCodeEnum.OTHER, TaggerErrorCodeEnum.parse("  "));
    }

    @Test
    void gapActionMapping() {
        // P0 处理动作仅两类
        assertEquals(TaggerErrorCodeEnum.GapAction.DELETE_IF_VERSION_MATCHED, TaggerErrorCodeEnum.ALREADY_TAGGED.getAction());
        assertEquals(TaggerErrorCodeEnum.GapAction.DELETE_IF_VERSION_MATCHED, TaggerErrorCodeEnum.EMPTY_SESSION.getAction());
        assertEquals(TaggerErrorCodeEnum.GapAction.KEEP_AS_FAILED, TaggerErrorCodeEnum.VERSION_MISMATCH.getAction());
        assertEquals(TaggerErrorCodeEnum.GapAction.KEEP_AS_FAILED, TaggerErrorCodeEnum.CLIP_UNSUITABLE.getAction());
        assertEquals(TaggerErrorCodeEnum.GapAction.KEEP_AS_FAILED, TaggerErrorCodeEnum.TASK_KEY_INVALID.getAction());
    }

    @Test
    void autoRetryableFlag() {
        // P0 不实现自动重试，仅标注分类（LOW_CONFIDENCE/OTHER 可自动重试类）
        assertTrue(TaggerErrorCodeEnum.LOW_CONFIDENCE.isAutoRetryable());
        assertTrue(TaggerErrorCodeEnum.OTHER.isAutoRetryable());
        assertFalse(TaggerErrorCodeEnum.CLIP_NOT_FOUND.isAutoRetryable());
        assertFalse(TaggerErrorCodeEnum.VERSION_MISMATCH.isAutoRetryable());
        // 视同成功入账，无需重试
        assertFalse(TaggerErrorCodeEnum.EMPTY_SESSION.isAutoRetryable());
    }
}
