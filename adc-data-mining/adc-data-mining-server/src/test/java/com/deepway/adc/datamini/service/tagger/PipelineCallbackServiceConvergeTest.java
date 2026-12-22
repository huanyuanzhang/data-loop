package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.enums.TaggerExecStatusEnum;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagStatusDO;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * status 双维度收敛单元测试（方案 D §6.2 / §6.6）：
 * <p>
 * A 组·达成态 {@code shouldAdvanceAchieved}：仅入账 SUCCESS 且版本严格更高才前进，
 * 版本 null 显式短路；B 组·尝试态 {@code shouldConverge}：§3.3 收敛规则不变（仅字段改名）。
 * <p>
 * 两段在 {@code convergeStatus} 中的编排顺序为先 A 后 B、相互独立——"B 组收敛跳过（乱序旧版本
 * 成功晚到）但 A 组仍推进"（§6.6 用例 3，§5.1 漏洞 1 回归）由该编排结构保证，本测试按同一顺序
 * 组合断言两个纯函数。
 */
class PipelineCallbackServiceConvergeTest {

    private static final LocalDateTime T1 = LocalDateTime.parse("2026-09-01T10:00:00");
    private static final LocalDateTime T2 = LocalDateTime.parse("2026-09-01T11:00:00");

    private static TaggerClipTagStatusDO current(String attemptVersion, String attemptStatus,
                                                 LocalDateTime updatedAt) {
        TaggerClipTagStatusDO status = new TaggerClipTagStatusDO();
        status.setAttemptVersion(attemptVersion);
        status.setAttemptStatus(attemptStatus);
        status.setUpdatedAt(updatedAt);
        return status;
    }

    // ---------------- B 组 · 尝试态：§3.3 收敛规则（原 6 用例保持，仅字段改名） ----------------

    @Test
    void noCurrentRowAlwaysConverges() {
        assertEquals(true, PipelineCallbackService.shouldConverge(null, "FAILED", "v1.0", T1));
    }

    @Test
    void higherVersionAlwaysConverges() {
        TaggerClipTagStatusDO cur = current("v1.0", TaggerExecStatusEnum.SUCCESS.name(), T1);
        // 新版本更高：即使当前 SUCCESS 也覆盖（版本升级重打）
        assertEquals(true, PipelineCallbackService.shouldConverge(cur, "SUCCESS", "v2.0", T1));
        assertEquals(true, PipelineCallbackService.shouldConverge(cur, "FAILED", "v2.0", T1));
    }

    @Test
    void lowerVersionNeverConverges() {
        TaggerClipTagStatusDO cur = current("v2.0", TaggerExecStatusEnum.SUCCESS.name(), T1);
        assertEquals(false, PipelineCallbackService.shouldConverge(cur, "SUCCESS", "v1.0", T2));
        assertEquals(false, PipelineCallbackService.shouldConverge(cur, "FAILED", "v1.0", T2));
    }

    @Test
    void sameVersionSuccessIsTerminal() {
        TaggerClipTagStatusDO cur = current("v1.4", TaggerExecStatusEnum.SUCCESS.name(), T1);
        // 同版本 SUCCESS 终局：不被重复成功 / 失败覆盖
        assertEquals(false, PipelineCallbackService.shouldConverge(cur, "SUCCESS", "v1.4", T2));
        assertEquals(false, PipelineCallbackService.shouldConverge(cur, "FAILED", "v1.4", T2));
    }

    @Test
    void sameVersionFailedToSuccessConverges() {
        TaggerClipTagStatusDO cur = current("v1.4", TaggerExecStatusEnum.FAILED.name(), T1);
        // 同版本重试成功覆盖失败
        assertEquals(true, PipelineCallbackService.shouldConverge(cur, "SUCCESS", "v1.4", T2));
    }

    @Test
    void sameVersionFailedOutOfOrderNotConverges() {
        TaggerClipTagStatusDO cur = current("v1.4", TaggerExecStatusEnum.FAILED.name(), T2);
        // 乱序旧回调（时间更早）不覆盖
        assertEquals(false, PipelineCallbackService.shouldConverge(cur, "FAILED", "v1.4", T1));
        // 时间更晚的失败覆盖（正常顺序）
        assertEquals(true, PipelineCallbackService.shouldConverge(cur, "FAILED", "v1.4", T2.plusSeconds(60)));
    }

    // ---------------- A 组 · 达成态：§6.2 单调前进规则（§6.6 用例 1~6 判定部分） ----------------

    @Test
    void achievedKeptWhenNewerAttemptFails() {
        // 用例 1：v1.2 SUCCESS → v1.3 FAILED：达成态保持 v1.2，尝试态按 B 组规则覆盖为 v1.3/FAILED
        assertTrue(PipelineCallbackService.shouldAdvanceAchieved(true, "v1.2", null));
        assertFalse(PipelineCallbackService.shouldAdvanceAchieved(false, null, "v1.2"));
        assertEquals(true, PipelineCallbackService.shouldConverge(
                current("v1.2", TaggerExecStatusEnum.SUCCESS.name(), T1), "FAILED", "v1.3", T2));
    }

    @Test
    void achievedAdvancesOnFirstSuccess() {
        // 用例 2：新行直接 SUCCESS（无达成态）：从 NULL 推进
        assertTrue(PipelineCallbackService.shouldAdvanceAchieved(true, "v1.3", null));
    }

    @Test
    void outOfOrderOlderSuccessStillAdvancesAchieved() {
        // 用例 3（§5.1 漏洞 1 回归，§6.6 推翻原断言方向）：v1.2 成功回调晚于 v1.3 发起到达
        // —— B 组收敛跳过（cmp<0），但达成态仍从 NULL 前进到 v1.2（convergeStatus 先 A 后 B）
        TaggerClipTagStatusDO cur = current("v1.3", TaggerExecStatusEnum.DISPATCHED.name(), T2);
        assertEquals(false, PipelineCallbackService.shouldConverge(cur, "SUCCESS", "v1.2", T1));
        assertTrue(PipelineCallbackService.shouldAdvanceAchieved(true, "v1.2", null));
    }

    @Test
    void achievedNeverRegressesToOlderVersion() {
        // 用例 4：已达成 v1.3 后 v1.2 成功晚到：单调不减，不回退
        assertFalse(PipelineCallbackService.shouldAdvanceAchieved(true, "v1.2", "v1.3"));
    }

    @Test
    void alreadyTaggedTreatedAsCoverageAdvancesAchieved() {
        // 用例 5：ALREADY_TAGGED 视同覆盖 SUCCESS（outcome.execStatus = SUCCESS，版本 = 平台实际版本）
        assertTrue(PipelineCallbackService.shouldAdvanceAchieved(true, "v1.2", "v1.1"));
    }

    @Test
    void successWithNullVersionShortCircuits() {
        // 用例 6：入账 SUCCESS 但版本为 null：不推进且不抛异常（null 显式短路，
        // 防止 VersionCompare 把 null 视为最小值导致静默不推进的历史踩坑复发）
        assertFalse(PipelineCallbackService.shouldAdvanceAchieved(true, null, null));
        assertFalse(PipelineCallbackService.shouldAdvanceAchieved(true, null, "v1.0"));
    }

    @Test
    void achievedSameVersionNotOverwritten() {
        // 同版本重复成功：幂等，不重复推进（achieved_at 保持首次达成时间）
        assertFalse(PipelineCallbackService.shouldAdvanceAchieved(true, "v1.2", "v1.2"));
    }
}
