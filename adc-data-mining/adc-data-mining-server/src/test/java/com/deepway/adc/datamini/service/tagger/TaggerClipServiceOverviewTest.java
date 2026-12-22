package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerClipDetailRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerClipStatusViewRespVO;
import com.deepway.adc.datamini.dal.dataobject.ClipDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagStatusDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.repository.TaggerRepository;
import com.deepway.adc.datamini.repository.ClipRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagHistoryRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagStatusRepository;
import com.deepway.adc.datamini.enums.TaggerCoverageStateEnum;
import com.deepway.adc.datamini.enums.TaggerExecStatusEnum;
import com.deepway.adc.datamini.service.dto.tagger.RequirementMatchItem;
import com.deepway.adc.datamini.service.dto.tagger.RequirementResolveResult;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.time.Instant;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.when;

/**
 * Clip 详情视图（buildOverview）展示语义单元测试：
 * 账本孤儿（Requirement 未命中）打过标的按真实覆盖展示（COVERED/STALE，不因 tagger 下线被 EXCLUDED 掩盖）；
 * 从未成功的保留 EXCLUDED；Requirement 命中但账本无行的补充为 MISSING。
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TaggerClipServiceOverviewTest {

    @Mock
    private ClipRepository clipRepository;
    @Mock
    private TaggerClipTagStatusRepository clipTagStatusRepository;
    @Mock
    private TaggerClipTagHistoryRepository clipTagHistoryRepository;
    @Mock
    private RequirementResolver requirementResolver;
    @Mock
    private TaggerRepository taggerRepository;

    private TaggerClipService service;

    @BeforeEach
    void setUp() {
        service = new TaggerClipService(clipRepository, clipTagStatusRepository, clipTagHistoryRepository,
                requirementResolver, taggerRepository);
        ClipDO clip = clip("c1");
        when(clipRepository.selectClipByClipNo("c1")).thenReturn(clip);
        when(requirementResolver.resolve(clip)).thenReturn(new RequirementResolveResult());
        when(clipTagHistoryRepository.selectPageByClip(eq("c1"), isNull(), anyInt(), anyInt())).thenReturn(List.of());
        when(clipTagHistoryRepository.countByClip(eq("c1"), isNull())).thenReturn(0L);
    }

    @Test
    void offlineTaggerWithAchievementShowsRealCoverage() {
        // tagger 9 已下线（不在 Requirement 命中内），但 clip 已成功打上 v1.4 → COVERED（真实既成事实）
        ledger(9L, "v1.4", "v1.4", TaggerExecStatusEnum.SUCCESS.name());
        offlineTagger(9L, "weather", "天气标签器");

        TaggerClipStatusViewRespVO view = buildOverviewAndGet(9L);

        assertEquals(TaggerCoverageStateEnum.COVERED, view.getCoverageState());
        assertEquals("weather", view.getTaggerCode());
        assertEquals("天气标签器", view.getTaggerName());
        assertEquals("v1.4", view.getAchievedVersion());
    }

    @Test
    void offlineTaggerWithOldAchievementShowsStale() {
        // 下线前升版 v1.4 失败、仍挂着 v1.2 → STALE（挂着的标签版本旧于最近尝试目标）
        ledger(9L, "v1.2", "v1.4", TaggerExecStatusEnum.FAILED.name());
        offlineTagger(9L, "weather", "天气标签器");

        TaggerClipStatusViewRespVO view = buildOverviewAndGet(9L);

        assertEquals(TaggerCoverageStateEnum.STALE, view.getCoverageState());
    }

    @Test
    void offlineTaggerNeverSucceededKeepsExcluded() {
        // 尝试过但从未成功且已下线（不再重试）→ 保留 EXCLUDED，MISSING 专属活跃缺口
        ledger(9L, null, "v1.4", TaggerExecStatusEnum.FAILED.name());
        offlineTagger(9L, "weather", "天气标签器");

        TaggerClipStatusViewRespVO view = buildOverviewAndGet(9L);

        assertEquals(TaggerCoverageStateEnum.EXCLUDED, view.getCoverageState());
    }

    @Test
    void matchedWithoutLedgerRowSupplementedAsMissing() {
        // Requirement 命中但账本无行（从未发起）→ 补充展示 MISSING
        RequirementResolveResult resolved = new RequirementResolveResult();
        resolved.getMatched().add(new RequirementMatchItem(1L, "road", "道路标签器", "v2.0"));
        when(requirementResolver.resolve(clip("c1"))).thenReturn(resolved);

        TaggerClipStatusViewRespVO view = buildOverviewAndGet(1L);

        assertEquals(TaggerCoverageStateEnum.MISSING, view.getCoverageState());
    }

    // ==================== 夹具 ====================

    private TaggerClipStatusViewRespVO buildOverviewAndGet(long taggerId) {
        TaggerClipDetailRespVO detail = service.detail("c1", 10);
        return detail.getClip().getStatuses().stream()
                .filter(v -> taggerId == v.getTaggerId())
                .findFirst().orElseThrow(() -> new AssertionError("view not found: " + taggerId));
    }

    private static ClipDO clip(String clipNo) {
        ClipDO clip = new ClipDO();
        clip.setClipNo(clipNo);
        clip.setSourceType("RAW_DATA");
        clip.setCreateTime(Instant.parse("2026-09-01T00:00:00Z"));
        return clip;
    }

    private void ledger(long taggerId, String achievedVersion, String attemptVersion, String attemptStatus) {
        TaggerClipTagStatusDO row = new TaggerClipTagStatusDO();
        row.setClipNo("c1");
        row.setTaggerId(taggerId);
        row.setAchievedVersion(achievedVersion);
        row.setAttemptVersion(attemptVersion);
        row.setAttemptStatus(attemptStatus);
        when(clipTagStatusRepository.selectByClipNo("c1")).thenReturn(List.of(row));
    }

    private void offlineTagger(long id, String code, String name) {
        TaggerDO tagger = new TaggerDO();
        tagger.setId(id);
        tagger.setTaggerCode(code);
        tagger.setTaggerName(name);
        when(taggerRepository.selectByIds(anyList())).thenReturn(List.of(tagger));
    }
}
