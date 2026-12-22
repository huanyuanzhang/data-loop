package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.service.support.TaggerVersionCompare;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 版本号比较单元测试（收敛规则 / 防线②基础工具）
 */
class TaggerVersionCompareTest {

    @Test
    void sameVersion() {
        assertEquals(0, TaggerVersionCompare.compare("v1.4", "v1.4"));
        assertEquals(0, TaggerVersionCompare.compare("1.4", "v1.4"));
        assertEquals(0, TaggerVersionCompare.compare("v1.4.0", "v1.4"));
    }

    @Test
    void numericSegmentCompare() {
        // 数值比较而非字典序：1.10 > 1.9
        assertTrue(TaggerVersionCompare.compare("v1.10", "v1.9") > 0);
        assertTrue(TaggerVersionCompare.compare("v1.9", "v1.10") < 0);
        assertTrue(TaggerVersionCompare.compare("v2.0", "v1.99") > 0);
    }

    @Test
    void nullIsSmallest() {
        assertTrue(TaggerVersionCompare.compare(null, "v1.0") < 0);
        assertTrue(TaggerVersionCompare.compare("v1.0", null) > 0);
        assertEquals(0, TaggerVersionCompare.compare(null, null));
    }

    @Test
    void nonNumericSegmentTreatedAsZero() {
        // 非数字段视为 0（不参与数值比较，账本照实记录原始字符串）：v1.4-rc1 ≈ v1.0 < v1.4
        assertTrue(TaggerVersionCompare.compare("v1.4-rc1", "v1.4") < 0);
        // 保证不抛异常，且与自身相等
        assertEquals(0, TaggerVersionCompare.compare("v1.4-rc1", "v1.4-rc1"));
    }
}
