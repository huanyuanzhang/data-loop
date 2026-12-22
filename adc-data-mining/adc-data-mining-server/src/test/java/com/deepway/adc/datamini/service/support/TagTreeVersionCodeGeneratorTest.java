package com.deepway.adc.datamini.service.support;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * 标签树语义化版本号生成器测试。
 */
class TagTreeVersionCodeGeneratorTest {

    @Test
    void shouldStartFromInitialVersionWhenNoVersionExists() {
        assertEquals("v1.0.0", TagTreeVersionCodeGenerator.nextVersionCode(List.of()));
    }

    @Test
    void shouldIncreasePatchVersionFromLatestSemanticVersion() {
        assertEquals("v1.0.1", TagTreeVersionCodeGenerator.nextVersionCode(List.of("v1.0.0")));
    }

    @Test
    void shouldIgnoreLegacyTimestampVersion() {
        assertEquals("v1.0.1", TagTreeVersionCodeGenerator.nextVersionCode(
                List.of("tree-20260728120000000", "v1.0.0")));
    }

    @Test
    void shouldCompareVersionPartsNumerically() {
        // 修订号按数值比较（42 > 9），且历史遗留的超大修订号会被折算进次版本：v1.0.42 -> v1.4.3。
        assertEquals("v1.4.3", TagTreeVersionCodeGenerator.nextVersionCode(
                List.of("v1.0.9", "v1.0.42")));
    }

    @Test
    void shouldKeepIncrementingPatchBelowBase() {
        assertEquals("v2.0.1", TagTreeVersionCodeGenerator.nextVersionCode(List.of("v2.0.0")));
    }

    @Test
    void shouldCarryPatchToMinorAtBase() {
        assertEquals("v2.1.0", TagTreeVersionCodeGenerator.nextVersionCode(List.of("v2.0.9")));
    }

    @Test
    void shouldCarryMinorToMajorAtBase() {
        assertEquals("v3.0.0", TagTreeVersionCodeGenerator.nextVersionCode(List.of("v2.9.9")));
    }

    @Test
    void shouldIgnoreMalformedSemanticVersions() {
        assertEquals("v1.0.0", TagTreeVersionCodeGenerator.nextVersionCode(
                List.of("v1.0", "V1.0.0", "tree-20260728120000000")));
    }
}
