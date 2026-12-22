package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.config.TaggerProperties;
import com.deepway.adc.datamini.repository.TaggerCallbackRecordRepository;
import com.deepway.adc.datamini.service.dto.tagger.TaggerCallbackFailSampleBO;
import com.deepway.adc.datamini.service.dto.tagger.TaggerCallbackFailStatBO;
import com.deepway.adc.datamini.service.support.TaggerDingTalkNotifier;
import com.deepway.adc.datamini.service.tagger.TaggerErrorNoticeService.Level;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

import java.time.Duration;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 失败监控告警单元测试（doc/tagger-error-notice-design.md）：
 * 分级纯逻辑（无失败不发送 / 常规汇总 / 平台级阈值 / 连续轮次升级）、
 * markdown 组装（分布段内嵌错误详情 / 哨兵行标签 / 示例截断）、Redis 连续轮次计数、
 * 保留期清理失败不阻断告警。
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TaggerErrorNoticeServiceTest {

    private static final String COUNTER_KEY = "tagger:error-notice:continuous-rounds";

    @Mock
    private TaggerCallbackRecordRepository callbackRecordRepository;
    @Mock
    private StringRedisTemplate stringRedisTemplate;
    @Mock
    private ValueOperations<String, String> valueOperations;
    @Mock
    private TaggerDingTalkNotifier dingTalkNotifier;

    private TaggerProperties properties;
    private TaggerErrorNoticeService service;

    @BeforeEach
    void setUp() {
        properties = new TaggerProperties();
        when(stringRedisTemplate.opsForValue()).thenReturn(valueOperations);
        when(valueOperations.increment(COUNTER_KEY)).thenReturn(1L);
        service = new TaggerErrorNoticeService(callbackRecordRepository, properties, stringRedisTemplate,
                dingTalkNotifier);
    }

    private TaggerCallbackFailStatBO stat(String taggerCode, String errorCode, long failCnt, long clipCnt) {
        TaggerCallbackFailStatBO bo = new TaggerCallbackFailStatBO();
        bo.setTaggerCode(taggerCode);
        bo.setErrorCode(errorCode);
        bo.setFailCnt(failCnt);
        bo.setClipCnt(clipCnt);
        return bo;
    }

    private TaggerCallbackFailSampleBO sample(String taggerCode, String errorCode, String errorMessage) {
        TaggerCallbackFailSampleBO bo = new TaggerCallbackFailSampleBO();
        bo.setTaggerCode(taggerCode);
        bo.setErrorCode(errorCode);
        bo.setErrorMessage(errorMessage);
        return bo;
    }

    // ---------------- 分级纯逻辑 ----------------

    @Test
    void summaryBelowThresholds() {
        assertEquals(Level.SUMMARY, TaggerErrorNoticeService.decideLevel(5, 20, 1, 3));
    }

    @Test
    void platformThresholdTakesPrecedence() {
        assertEquals(Level.PLATFORM, TaggerErrorNoticeService.decideLevel(20, 20, 5, 3));
    }

    @Test
    void persistentAfterContinuousRounds() {
        assertEquals(Level.PERSISTENT, TaggerErrorNoticeService.decideLevel(5, 20, 3, 3));
    }

    @Test
    void singleRoundNotPersistent() {
        assertEquals(Level.SUMMARY, TaggerErrorNoticeService.decideLevel(5, 20, 2, 3));
    }

    // ---------------- markdown 组装 ----------------

    @Test
    void markdownContainsDistribution() {
        String md = TaggerErrorNoticeService.buildMarkdown(Level.SUMMARY, 7, 5, 1, 360,
                List.of(stat("weather", "OTHER", 5, 4), stat("road", "CLIP_NOT_FOUND", 2, 2)), List.of());
        assertTrue(md.contains("失败总数**：7 条"));
        assertTrue(md.contains("涉及 clip**：5 个"));
        assertTrue(md.contains("weather：OTHER 5 条（4 个 clip）"));
        assertTrue(md.contains("road：CLIP_NOT_FOUND 2 条（2 个 clip）"));
        assertFalse(md.contains("归属"));
        assertFalse(md.contains("【手动】"));
        assertFalse(md.contains("【系统】"));
        assertFalse(md.contains("**错误详情**（"));
        assertFalse(md.contains("重跑"));
        assertFalse(md.contains("存量"));
    }

    @Test
    void markdownSamplesMergedIntoDistributionByTaggerAndCode() {
        String longMessage = "x".repeat(150);
        String md = TaggerErrorNoticeService.buildMarkdown(Level.SUMMARY, 6, 4, 1, 360,
                List.of(stat("weather", "OTHER", 4, 3), stat("road", "OTHER", 2, 1)),
                List.of(sample("weather", "OTHER", "short error"), sample("weather", "OTHER", longMessage),
                        sample("road", "OTHER", "road failed: abc")));
        assertTrue(md.contains("**失败分布**（tagger / 错误码 / 错误详情，每类最多 3 条）"));
        assertFalse(md.contains("**错误详情**（"));
        assertTrue(md.contains("- weather：OTHER 4 条（3 个 clip）\n  - short error\n  - "
                + "x".repeat(100) + "…\n"));
        assertTrue(md.contains("- road：OTHER 2 条（1 个 clip）\n  - road failed: abc\n"));
        assertFalse(md.contains("x".repeat(101)));
    }

    @Test
    void markdownSampleCollapsesNewlines() {
        String md = TaggerErrorNoticeService.buildMarkdown(Level.SUMMARY, 1, 1, 1, 360,
                List.of(stat("weather", "OTHER", 1, 1)),
                List.of(sample("weather", "OTHER", "line1\nline2\r\nline3")));
        assertTrue(md.contains("  - line1 line2 line3"));
    }

    @Test
    void sentinelRowLabeledItemFailure() {
        String md = TaggerErrorNoticeService.buildMarkdown(Level.SUMMARY, 1, 1, 1, 360,
                List.of(stat("", "OTHER", 1, 1)), List.of(sample("", "OTHER", "item boom")));
        assertTrue(md.contains("- item失败(无tagger明细)：OTHER 1 条（1 个 clip）\n  - item boom\n"));
    }

    @Test
    void platformMarkdownCarriesHint() {
        String md = TaggerErrorNoticeService.buildMarkdown(Level.PLATFORM, 30, 20, 1, 360,
                List.of(stat("weather", "OTHER", 30, 20)), List.of());
        assertTrue(md.contains("平台级故障"));
        assertTrue(TaggerErrorNoticeService.title(Level.PLATFORM).contains("P0"));
        assertTrue(TaggerErrorNoticeService.title(Level.PERSISTENT).contains("P1"));
    }

    // ---------------- scanOnce 编排 ----------------

    @Test
    void noFailuresClearsCounterAndSkipsSend() {
        when(callbackRecordRepository.selectFailedStatsInWindow(anyInt())).thenReturn(List.of());

        service.scanOnce();

        verify(stringRedisTemplate).delete(COUNTER_KEY);
        verify(dingTalkNotifier, never()).sendErrorNotice(anyString(), anyString());
    }

    @Test
    void failuresIncrementCounterAndSend() {
        when(callbackRecordRepository.selectFailedStatsInWindow(anyInt()))
                .thenReturn(List.of(stat("weather", "OTHER", 3, 2)));
        when(callbackRecordRepository.countFailedClipsInWindow(anyInt())).thenReturn(2L);
        when(valueOperations.increment(COUNTER_KEY)).thenReturn(2L);

        service.scanOnce();

        verify(valueOperations).increment(COUNTER_KEY);
        verify(stringRedisTemplate).expire(eq(COUNTER_KEY), any(Duration.class));
        verify(callbackRecordRepository).selectFailedSamplesInWindow(anyInt(), eq(3));
        verify(dingTalkNotifier).sendErrorNotice(eq("Tagger 打标失败告警"), contains("失败总数**：3 条"));
    }

    @Test
    void platformThresholdUpgradesTitle() {
        properties.getErrorNotice().setPlatformFailThreshold(2);
        when(callbackRecordRepository.selectFailedStatsInWindow(anyInt()))
                .thenReturn(List.of(stat("weather", "OTHER", 3, 2)));
        when(callbackRecordRepository.countFailedClipsInWindow(anyInt())).thenReturn(2L);

        service.scanOnce();

        verify(dingTalkNotifier).sendErrorNotice(contains("P0"), anyString());
    }

    @Test
    void cleanupRunsAndFailureDoesNotBlockNotice() {
        properties.getErrorNotice().setRetentionDays(30);
        when(callbackRecordRepository.deleteExpired(anyInt(), anyInt())).thenThrow(new RuntimeException("db down"));
        when(callbackRecordRepository.selectFailedStatsInWindow(anyInt()))
                .thenReturn(List.of(stat("weather", "OTHER", 1, 1)));
        when(callbackRecordRepository.countFailedClipsInWindow(anyInt())).thenReturn(1L);

        service.scanOnce();

        verify(callbackRecordRepository).deleteExpired(30, 1000);
        verify(dingTalkNotifier).sendErrorNotice(anyString(), anyString());
    }

    @Test
    void retentionZeroSkipsCleanup() {
        properties.getErrorNotice().setRetentionDays(0);
        when(callbackRecordRepository.selectFailedStatsInWindow(anyInt())).thenReturn(List.of());

        service.scanOnce();

        verify(callbackRecordRepository, never()).deleteExpired(anyInt(), anyInt());
    }
}
