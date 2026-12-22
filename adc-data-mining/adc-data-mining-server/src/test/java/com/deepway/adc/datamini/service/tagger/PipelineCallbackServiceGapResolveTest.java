package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.service.tagger.PipelineCallbackService.GapResolution;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * 缺口消解单行判定单元测试（§4.4 + D-06/§5.4：需求单位含 target_version，同 (clip, tagger) 可多版本行）：
 * <p>
 * {@code decideGap(target, achieved, attempt)} 逐行判定——达成态已覆盖该行 → CLOSE；
 * 本次尝试覆盖该行需求却未达标 → MARK_FAILED；更高版本需求行本次未触及 → KEEP。
 * 回归点：低版本 run 成功不得误删高版本需求行；失败不得误伤新版本行。
 */
class PipelineCallbackServiceGapResolveTest {

    // ---------------- CLOSE：达成态已覆盖 ----------------

    @Test
    void achievedEqualsTargetCloses() {
        assertEquals(GapResolution.CLOSE, PipelineCallbackService.decideGap("v1.0", "v1.0", "v1.0"));
    }

    @Test
    void achievedHigherThanTargetCloses() {
        // v2 成功后 v1 需求行同样闭环（低版本需求被高版本达成覆盖）
        assertEquals(GapResolution.CLOSE, PipelineCallbackService.decideGap("v1.0", "v2.0", "v2.0"));
    }

    @Test
    void achievedCoversTargetEvenWhenThisAttemptFailed() {
        // 已达成 v2，后到的 v1 失败回调不改变该行已闭环的结论（达标判定与展示同源）
        assertEquals(GapResolution.CLOSE, PipelineCallbackService.decideGap("v1.0", "v2.0", "v1.0"));
    }

    // ---------------- KEEP：更高版本需求行本次未触及 ----------------

    @Test
    void lowerVersionSuccessKeepsHigherVersionRow() {
        // 多版本行场景核心回归：v1 成功（achieved=v1）不得删除 / 误标 v2 需求行
        assertEquals(GapResolution.KEEP, PipelineCallbackService.decideGap("v2.0", "v1.0", "v1.0"));
    }

    @Test
    void lowerVersionFailureKeepsHigherVersionRow() {
        // v1 失败不得把 v2 需求行标 FAILED
        assertEquals(GapResolution.KEEP, PipelineCallbackService.decideGap("v2.0", null, "v1.0"));
    }

    // ---------------- MARK_FAILED：本次尝试覆盖该行却未达标 ----------------

    @Test
    void sameVersionFailureMarksFailed() {
        assertEquals(GapResolution.MARK_FAILED, PipelineCallbackService.decideGap("v1.0", null, "v1.0"));
    }

    @Test
    void higherAttemptFailureMarksLowerRowFailed() {
        // 尝试 v2 失败：v1 需求行本应被 v2 成功一并覆盖，故同样记失败
        assertEquals(GapResolution.MARK_FAILED, PipelineCallbackService.decideGap("v1.0", null, "v2.0"));
    }

    @Test
    void successWithoutVersionMarksFailedConservatively() {
        // 成功但版本缺失：达成态未推进（achieved 仍 null）、无法定位版本 → 保守记 FAILED 留人工
        assertEquals(GapResolution.MARK_FAILED, PipelineCallbackService.decideGap("v1.0", null, null));
    }

    @Test
    void staleAchievedBelowTargetMarksFailedForMatchingAttempt() {
        // 历史达成 v1，本次尝试 v2 失败：v2 行记失败（v1 行由 CLOSE 分支另行闭环）
        assertEquals(GapResolution.MARK_FAILED, PipelineCallbackService.decideGap("v2.0", "v1.0", "v2.0"));
        assertEquals(GapResolution.CLOSE, PipelineCallbackService.decideGap("v1.0", "v1.0", "v2.0"));
    }
}
