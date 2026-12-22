package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.enums.TaggerCoverageStateEnum;
import com.deepway.adc.datamini.enums.TaggerExecStatusEnum;
import com.deepway.adc.datamini.enums.TaggerProgressStateEnum;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagStatusDO;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

/**
 * 覆盖状态 / 尝试进展计算单元测试（方案 D §6.6 读路径：coverageState 只读 A 组·达成态，
 * progressState 只读 B 组·尝试态，两者互不干扰）
 */
class TaggerClipServiceCoverageTest {

    private static TaggerClipTagStatusDO status(String achievedVersion, String attemptStatus) {
        TaggerClipTagStatusDO status = new TaggerClipTagStatusDO();
        status.setAchievedVersion(achievedVersion);
        status.setAttemptStatus(attemptStatus);
        return status;
    }

    @Test
    void noFactRowIsMissing() {
        assertEquals(TaggerCoverageStateEnum.MISSING, TaggerClipService.computeCoverageState(null, "v1.4"));
        assertNull(TaggerClipService.computeProgressState(null));
    }

    @Test
    void achievedAtTargetOrHigherIsCovered() {
        // 用例 12：achieved = target → COVERED（达成态高于目标同样 COVERED）
        assertEquals(TaggerCoverageStateEnum.COVERED,
                TaggerClipService.computeCoverageState(status("v1.4", null), "v1.4"));
        assertEquals(TaggerCoverageStateEnum.COVERED,
                TaggerClipService.computeCoverageState(status("v1.5", null), "v1.4"));
    }

    @Test
    void achievedBelowTargetIsStale() {
        assertEquals(TaggerCoverageStateEnum.STALE,
                TaggerClipService.computeCoverageState(status("v1.0", null), "v1.4"));
    }

    @Test
    void coverageStateIgnoresAttemptDimension() {
        // 覆盖度只看达成态：尝试在途 / 失败不改变 coverageState（MISSING 含"发起后未成功"）
        assertEquals(TaggerCoverageStateEnum.MISSING,
                TaggerClipService.computeCoverageState(status(null, TaggerExecStatusEnum.DISPATCHED.name()),
                        "v1.4"));
        assertEquals(TaggerCoverageStateEnum.MISSING,
                TaggerClipService.computeCoverageState(status(null, TaggerExecStatusEnum.FAILED.name()),
                        "v1.4"));
        assertEquals(TaggerCoverageStateEnum.STALE,
                TaggerClipService.computeCoverageState(status("v1.2", TaggerExecStatusEnum.FAILED.name()),
                        "v1.3"));
    }

    @Test
    void progressStateReflectsAttemptDimensionOnly() {
        assertEquals(TaggerProgressStateEnum.OK,
                TaggerClipService.computeProgressState(status(null, TaggerExecStatusEnum.SUCCESS.name())));
        assertEquals(TaggerProgressStateEnum.IN_PROGRESS,
                TaggerClipService.computeProgressState(status(null, TaggerExecStatusEnum.DISPATCHED.name())));
        assertEquals(TaggerProgressStateEnum.IN_PROGRESS,
                TaggerClipService.computeProgressState(status(null, TaggerExecStatusEnum.RUNNING.name())));
        assertEquals(TaggerProgressStateEnum.IN_PROGRESS,
                TaggerClipService.computeProgressState(status(null, TaggerExecStatusEnum.PENDING.name())));
        assertEquals(TaggerProgressStateEnum.FAILED,
                TaggerClipService.computeProgressState(status(null, TaggerExecStatusEnum.FAILED.name())));
        assertEquals(TaggerProgressStateEnum.FAILED,
                TaggerClipService.computeProgressState(status(null, TaggerExecStatusEnum.TIMEOUT.name())));
        assertEquals(TaggerProgressStateEnum.FAILED,
                TaggerClipService.computeProgressState(status(null, TaggerExecStatusEnum.CANCELLED.name())));
    }

    @Test
    void versionSwitchRetryScenarioReadsTwoDimensions() {
        // 用例 10（§2 场景验收，§4.2 运营误读回归）：v1.2 已成功 → 发起 v1.3 失败
        // coverageState=STALE（仍挂着 v1.2 的标签）且 progressState=FAILED（升 v1.3 最近一次失败）
        TaggerClipTagStatusDO status = status("v1.2", TaggerExecStatusEnum.FAILED.name());
        status.setAttemptVersion("v1.3");
        assertEquals(TaggerCoverageStateEnum.STALE,
                TaggerClipService.computeCoverageState(status, "v1.3"));
        assertEquals(TaggerProgressStateEnum.FAILED, TaggerClipService.computeProgressState(status));
    }

    @Test
    void inFlightWithoutAchievementReadsMissingAndInProgress() {
        // 用例 11：首次发起未回调：coverageState=MISSING 且 progressState=IN_PROGRESS
        TaggerClipTagStatusDO status = status(null, TaggerExecStatusEnum.DISPATCHED.name());
        status.setAttemptVersion("v1.3");
        assertEquals(TaggerCoverageStateEnum.MISSING,
                TaggerClipService.computeCoverageState(status, "v1.3"));
        assertEquals(TaggerProgressStateEnum.IN_PROGRESS, TaggerClipService.computeProgressState(status));
    }
}
