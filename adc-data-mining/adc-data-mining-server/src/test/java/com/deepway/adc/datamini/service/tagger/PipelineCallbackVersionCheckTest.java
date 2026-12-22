package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.enums.TaggerErrorCodeEnum;
import com.deepway.adc.datamini.enums.TaggerExecStatusEnum;
import com.deepway.adc.datamini.mq.message.PipelineCallbackMessage;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

/**
 * 平台回调版本核对单元测试（§6 防线②）：
 * 成功结果须 actual（results[].tagger_version，实际运行版本）与 declared（发起声明版本）
 * 一致才入账 SUCCESS；不一致/缺失按不一致处理记 FAILED(VERSION_MISMATCH)（P1 告警在日志层）
 */
class PipelineCallbackVersionCheckTest {

    private static PipelineCallbackMessage.TaggerResult result(String status, String error, String actualVersion) {
        PipelineCallbackMessage.TaggerResult result = new PipelineCallbackMessage.TaggerResult();
        result.setTagger("EgoFrameTagger");
        result.setStatus(status);
        result.setError(error);
        result.setClipNo("clip_no_1");
        result.setTaggerVersion(actualVersion);
        return result;
    }

    @Test
    void successWithMatchedVersionRecordsSuccess() {
        PipelineCallbackService.Outcome outcome =
                PipelineCallbackService.classify(result("succeeded", null, "v1.0"), "v1.0");
        assertEquals(TaggerExecStatusEnum.SUCCESS, outcome.execStatus());
        assertNull(outcome.errorCode());
        // 版本一致：缺口达标版本 = 声明版本
        assertEquals("v1.0", outcome.coveredVersion());
    }

    @Test
    void successWithNormalizedEqualVersionRecordsSuccess() {
        // v 前缀/补零差异按同版本（VersionCompare 归一语义，账本仍照实记原始字符串）
        PipelineCallbackService.Outcome outcome =
                PipelineCallbackService.classify(result("SUCCEEDED", null, "1.0"), "v1.0");
        assertEquals(TaggerExecStatusEnum.SUCCESS, outcome.execStatus());
    }

    @Test
    void successWithMismatchedVersionRecordsVersionMismatch() {
        // 平台实跑版本与声明不一致：不入账 SUCCESS，缺口保留（P0 无 STALE 生成）
        PipelineCallbackService.Outcome outcome =
                PipelineCallbackService.classify(result("succeeded", null, "v1.1"), "v1.0");
        assertEquals(TaggerExecStatusEnum.FAILED, outcome.execStatus());
        assertEquals(TaggerErrorCodeEnum.VERSION_MISMATCH.name(), outcome.errorCode());
        assertNull(outcome.coveredVersion());
    }

    @Test
    void successWithMissingActualTreatedAsMismatch() {
        // 缺失按不一致处理（fail-closed）
        PipelineCallbackService.Outcome outcome =
                PipelineCallbackService.classify(result("succeeded", null, null), "v1.0");
        assertEquals(TaggerExecStatusEnum.FAILED, outcome.execStatus());
        assertEquals(TaggerErrorCodeEnum.VERSION_MISMATCH.name(), outcome.errorCode());
    }

    @Test
    void successWithMissingDeclaredTreatedAsMismatch() {
        // 声明版本不可知（run_ref 无 declared_versions）同样无法确认一致，fail-closed
        PipelineCallbackService.Outcome outcome =
                PipelineCallbackService.classify(result("succeeded", null, "v1.0"), null);
        assertEquals(TaggerExecStatusEnum.FAILED, outcome.execStatus());
        assertEquals(TaggerErrorCodeEnum.VERSION_MISMATCH.name(), outcome.errorCode());
    }

    @Test
    void alreadyTaggedPrefersActualVersionForCoverage() {
        // 已打标视同覆盖：达标版本按平台回报实际版本核对（消解阶段与缺口目标版本精确比较）
        PipelineCallbackService.Outcome outcome =
                PipelineCallbackService.classify(result("failed", "already tagged", "v1.0"), "v1.0");
        assertEquals(TaggerExecStatusEnum.SUCCESS, outcome.execStatus());
        assertEquals(TaggerErrorCodeEnum.ALREADY_TAGGED.name(), outcome.errorCode());
        assertEquals("v1.0", outcome.coveredVersion());
    }

    @Test
    void alreadyTaggedFallsBackToDeclaredWhenActualMissing() {
        PipelineCallbackService.Outcome outcome =
                PipelineCallbackService.classify(result("failed", "already tagged", null), "v1.0");
        assertEquals(TaggerExecStatusEnum.SUCCESS, outcome.execStatus());
        assertEquals("v1.0", outcome.coveredVersion());
    }

    @Test
    void emptySessionFailureCountedAsSuccess() {
        // 空 Session（未处理任何 Clip）视同成功：error 原文留证，版本口径同已打标（实际版本优先）
        PipelineCallbackService.Outcome outcome = PipelineCallbackService.classify(
                result("failed", "没有处理任何 Clip，不能提交空 Session", "v1.0"), "v1.0");
        assertEquals(TaggerExecStatusEnum.SUCCESS, outcome.execStatus());
        assertEquals(TaggerErrorCodeEnum.EMPTY_SESSION.name(), outcome.errorCode());
        assertEquals("没有处理任何 Clip，不能提交空 Session", outcome.errorMessage());
        assertEquals("v1.0", outcome.coveredVersion());
    }

    @Test
    void emptySessionFallsBackToDeclaredWhenActualMissing() {
        PipelineCallbackService.Outcome outcome = PipelineCallbackService.classify(
                result("failed", "没有处理任何 Clip，不能提交空 Session", null), "v1.0");
        assertEquals(TaggerExecStatusEnum.SUCCESS, outcome.execStatus());
        assertEquals(TaggerErrorCodeEnum.EMPTY_SESSION.name(), outcome.errorCode());
        assertEquals("v1.0", outcome.coveredVersion());
    }

    @Test
    void plainFailureUnaffectedByReportedVersion() {
        // 平台报失败即保留失败，随报文携带的 tagger_version 不改变结论
        PipelineCallbackService.Outcome outcome = PipelineCallbackService.classify(
                result("failed", "clip not found: id=None clip_no=clip_no_1", "v1.0"), "v1.0");
        assertEquals(TaggerExecStatusEnum.FAILED, outcome.execStatus());
        assertEquals(TaggerErrorCodeEnum.CLIP_NOT_FOUND.name(), outcome.errorCode());
        assertNull(outcome.coveredVersion());
    }
}
