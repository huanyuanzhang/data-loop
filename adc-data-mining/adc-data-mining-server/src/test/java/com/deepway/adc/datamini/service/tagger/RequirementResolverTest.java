package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerErrorCodes;
import com.deepway.adc.datamini.dal.dataobject.ClipDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerScopeDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerVersionDO;
import com.deepway.adc.datamini.dal.mapper.*;
import com.deepway.adc.datamini.repository.TaggerScopeRepository;
import com.deepway.adc.datamini.repository.ClipRepository;
import com.deepway.adc.datamini.repository.TaggerRepository;
import com.deepway.adc.datamini.repository.TaggerVersionRepository;
import com.deepway.adc.datamini.service.dto.tagger.RequirementResolveResult;
import com.deepway.adc.datamini.service.dto.tagger.RequirementUnmatchItem;
import com.deepway.adc.framework.common.exception.ServiceException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Requirement 判定引擎单元测试（§3.6 三级收敛：ONLINE → scope → ACTIVE 版本）
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class RequirementResolverTest {

    @Mock
    private ClipRepository clipRepository;
    @Mock
    private TaggerRepository taggerRepository;
    @Mock
    private TaggerScopeRepository taggerScopeRepository;
    @Mock
    private TaggerVersionRepository taggerVersionRepository;

    private RequirementResolver resolver;

    @BeforeEach
    void setUp() {
        resolver = new RequirementResolver(clipRepository, taggerRepository, taggerScopeRepository, taggerVersionRepository);
    }

    private static ClipDO clip(String clipNo, String sourceType) {
        ClipDO clip = new ClipDO();
        clip.setClipId(clipNo);
        clip.setClipNo(clipNo);
        clip.setSourceType(sourceType);
        clip.setCreateTime(Instant.parse("2026-09-01T00:00:00Z"));
        return clip;
    }

    private static TaggerDO tagger(Long id, String code, String status) {
        TaggerDO tagger = new TaggerDO();
        tagger.setId(id);
        tagger.setTaggerCode(code);
        tagger.setStatus(status);
        return tagger;
    }

    private static TaggerScopeDO scope(Long taggerId, String sourceType, boolean enabled,
                                       LocalDateTime from, LocalDateTime to) {
        TaggerScopeDO scope = new TaggerScopeDO();
        scope.setTaggerId(taggerId);
        scope.setSourceType(sourceType);
        scope.setEnabled(enabled);
        scope.setEffectiveFrom(from);
        scope.setEffectiveTo(to);
        return scope;
    }

    private static TaggerVersionDO activeVersion(Long taggerId, String version) {
        TaggerVersionDO versionDO = new TaggerVersionDO();
        versionDO.setTaggerId(taggerId);
        versionDO.setVersion(version);
        versionDO.setStatus("ACTIVE");
        return versionDO;
    }

    @Test
    void clipNotFoundThrows() {
        when(clipRepository.selectClipByClipNo("nope")).thenReturn(null);
        ServiceException e = assertThrows(ServiceException.class,
                () -> resolver.resolve("nope"));
        assertEquals(TaggerErrorCodes.CLIP_NOT_FOUND, e.getCode());
    }

    @Test
    void offlineTaggerNeverMatches() {
        when(clipRepository.selectClipByClipNo("c1")).thenReturn(clip("c1", "RAW_DATA"));
        when(taggerRepository.selectByStatus("ONLINE")).thenReturn(List.of());
        RequirementResolveResult result = resolver.resolve(clip("c1", "RAW_DATA"));
        assertTrue(result.getMatched().isEmpty());
        assertTrue(result.getUnmatched().isEmpty());
    }

    @Test
    void scopeSourceNotMatched() {
        when(clipRepository.selectClipByClipNo("c1")).thenReturn(clip("c1", "RAW_DATA"));
        when(taggerRepository.selectByStatus("ONLINE"))
                .thenReturn(List.of(tagger(1L, "weather", "ONLINE")));
        when(taggerScopeRepository.selectEnabledByTaggerIds(anyList()))
                .thenReturn(List.of(scope(1L, "SLICE_DATA", true, null, null)));

        RequirementResolveResult result = resolver.resolve(clip("c1", "RAW_DATA"));

        assertTrue(result.getMatched().isEmpty());
        assertEquals(1, result.getUnmatched().size());
        assertEquals(RequirementUnmatchItem.REASON_SCOPE_NOT_MATCHED, result.getUnmatched().get(0).getReason());
    }

    @Test
    void clipOutsideEffectiveWindow() {
        // 时间窗：2026-09-05 之后；clip 创建于 2026-09-01 → 窗外
        when(clipRepository.selectClipByClipNo("c1")).thenReturn(clip("c1", "RAW_DATA"));
        when(taggerRepository.selectByStatus("ONLINE"))
                .thenReturn(List.of(tagger(1L, "weather", "ONLINE")));
        when(taggerScopeRepository.selectEnabledByTaggerIds(anyList()))
                .thenReturn(List.of(scope(1L, "RAW_DATA", true,
                        LocalDateTime.parse("2026-09-05T00:00:00"), null)));

        RequirementResolveResult result = resolver.resolve(clip("c1", "RAW_DATA"));

        assertTrue(result.getMatched().isEmpty());
        assertEquals(RequirementUnmatchItem.REASON_TIME_WINDOW_OUT, result.getUnmatched().get(0).getReason());
    }

    @Test
    void noActiveVersionExcluded() {
        when(clipRepository.selectClipByClipNo("c1")).thenReturn(clip("c1", "RAW_DATA"));
        when(taggerRepository.selectByStatus("ONLINE"))
                .thenReturn(List.of(tagger(1L, "weather", "ONLINE")));
        when(taggerScopeRepository.selectEnabledByTaggerIds(anyList()))
                .thenReturn(List.of(scope(1L, "RAW_DATA", true, null, null)));
        when(taggerVersionRepository.selectActiveByTaggerIds(anyList())).thenReturn(List.of());

        RequirementResolveResult result = resolver.resolve(clip("c1", "RAW_DATA"));

        assertTrue(result.getMatched().isEmpty());
        assertEquals(RequirementUnmatchItem.REASON_NO_ACTIVE_VERSION, result.getUnmatched().get(0).getReason());
    }

    @Test
    void fullMatchCarriesActiveVersion() {
        when(clipRepository.selectClipByClipNo("c1")).thenReturn(clip("c1", "RAW_DATA"));
        // selectByStatus 已按 status 过滤，DB 不会返回 OFFLINE tagger，service 层无需二次校验
        when(taggerRepository.selectByStatus("ONLINE"))
                .thenReturn(List.of(tagger(1L, "weather", "ONLINE"), tagger(2L, "road", "ONLINE")));
        when(taggerScopeRepository.selectEnabledByTaggerIds(anyList()))
                .thenReturn(List.of(scope(1L, "RAW_DATA", true, null, null),
                        scope(2L, "RAW_DATA", true, null, null)));
        when(taggerVersionRepository.selectActiveByTaggerIds(anyList()))
                .thenReturn(List.of(activeVersion(1L, "v1.4"), activeVersion(2L, "v2.0")));

        RequirementResolveResult result = resolver.resolve(clip("c1", "RAW_DATA"));

        assertEquals(2, result.getMatched().size());
        assertEquals("v1.4", result.getMatched().get(0).getTargetVersion());
        assertEquals("weather", result.getMatched().get(0).getTaggerCode());
        assertTrue(result.getUnmatched().isEmpty());
    }

    @Test
    void wildcardScopeMatchesAnySourceType() {
        when(clipRepository.selectClipByClipNo("c1")).thenReturn(clip("c1", "RAW_DATA"));
        when(taggerRepository.selectByStatus("ONLINE"))
                .thenReturn(List.of(tagger(1L, "weather", "ONLINE")));
        when(taggerScopeRepository.selectEnabledByTaggerIds(anyList()))
                .thenReturn(List.of(scope(1L, TaggerScopeDO.SOURCE_TYPE_ALL, true, null, null)));
        when(taggerVersionRepository.selectActiveByTaggerIds(anyList()))
                .thenReturn(List.of(activeVersion(1L, "v1.0")));

        RequirementResolveResult result = resolver.resolve(clip("c1", "RAW_DATA"));

        assertEquals(1, result.getMatched().size());
        assertTrue(result.getUnmatched().isEmpty());
    }

    @Test
    void wildcardScopeTimeWindowStillApplies() {
        // 通配规则配置了窗外时间窗：来源视为命中，未中原因应为 TIME_WINDOW_OUT 而非 SCOPE_NOT_MATCHED
        when(clipRepository.selectClipByClipNo("c1")).thenReturn(clip("c1", "RAW_DATA"));
        when(taggerRepository.selectByStatus("ONLINE"))
                .thenReturn(List.of(tagger(1L, "weather", "ONLINE")));
        when(taggerScopeRepository.selectEnabledByTaggerIds(anyList()))
                .thenReturn(List.of(scope(1L, TaggerScopeDO.SOURCE_TYPE_ALL, true,
                        LocalDateTime.parse("2026-09-05T00:00:00"), null)));

        RequirementResolveResult result = resolver.resolve(clip("c1", "RAW_DATA"));

        assertTrue(result.getMatched().isEmpty());
        assertEquals(RequirementUnmatchItem.REASON_TIME_WINDOW_OUT, result.getUnmatched().get(0).getReason());
    }

    @Test
    void wildcardScopeNullClipSourceTypeNotMatched() {
        // clip 自身无来源类型时不被通配兜底，避免静默全量漏判语义反转
        when(clipRepository.selectClipByClipNo("c1")).thenReturn(clip("c1", null));
        when(taggerRepository.selectByStatus("ONLINE"))
                .thenReturn(List.of(tagger(1L, "weather", "ONLINE")));
        when(taggerScopeRepository.selectEnabledByTaggerIds(anyList()))
                .thenReturn(List.of(scope(1L, TaggerScopeDO.SOURCE_TYPE_ALL, true, null, null)));

        RequirementResolveResult result = resolver.resolve(clip("c1", null));

        assertTrue(result.getMatched().isEmpty());
        assertEquals(1, result.getUnmatched().size());
        assertEquals(RequirementUnmatchItem.REASON_SCOPE_NOT_MATCHED, result.getUnmatched().get(0).getReason());
    }

    @Test
    void withinWindowBoundaryInclusive() {
        LocalDateTime t = LocalDateTime.parse("2026-09-01T00:00:00");
        // 闭区间：端点即命中
        assertTrue(RequirementResolver.withinWindow(t, t, t));
        assertTrue(RequirementResolver.withinWindow(t, null, null));
        assertTrue(RequirementResolver.withinWindow(null, t, t));
    }

    // ============ resolveAll 批量判定（页级配置只加载一次） ============

    @Test
    void resolveAll_空列表_返回空map() {
        assertTrue(resolver.resolveAll(List.of()).isEmpty());
    }

    @Test
    void resolveAll_与逐clip判定等价() {
        when(taggerRepository.selectByStatus("ONLINE"))
                .thenReturn(List.of(tagger(1L, "weather", "ONLINE")));
        when(taggerScopeRepository.selectEnabledByTaggerIds(anyList()))
                .thenReturn(List.of(scope(1L, "RAW_DATA", true, null, null)));
        when(taggerVersionRepository.selectActiveByTaggerIds(anyList()))
                .thenReturn(List.of(activeVersion(1L, "v1.4")));

        Map<String, RequirementResolveResult> results =
                resolver.resolveAll(List.of(clip("c1", "RAW_DATA"), clip("c2", "SLICE_DATA")));

        assertEquals(2, results.size());
        assertEquals(1, results.get("c1").getMatched().size());
        assertEquals("v1.4", results.get("c1").getMatched().get(0).getTargetVersion());
        assertTrue(results.get("c2").getMatched().isEmpty());
        assertEquals(RequirementUnmatchItem.REASON_SCOPE_NOT_MATCHED, results.get("c2").getUnmatched().get(0).getReason());
    }

    @Test
    void resolveAll_配置只加载一次_消除逐clip的配置查询N乘1热点() {
        when(taggerRepository.selectByStatus("ONLINE"))
                .thenReturn(List.of(tagger(1L, "weather", "ONLINE")));
        when(taggerScopeRepository.selectEnabledByTaggerIds(anyList()))
                .thenReturn(List.of(scope(1L, "RAW_DATA", true, null, null)));
        when(taggerVersionRepository.selectActiveByTaggerIds(anyList()))
                .thenReturn(List.of(activeVersion(1L, "v1.4")));

        resolver.resolveAll(List.of(clip("c1", "RAW_DATA"), clip("c2", "RAW_DATA"), clip("c3", "RAW_DATA")));

        verify(taggerRepository, times(1)).selectByStatus("ONLINE");
        verify(taggerScopeRepository, times(1)).selectEnabledByTaggerIds(anyList());
        verify(taggerVersionRepository, times(1)).selectActiveByTaggerIds(anyList());
    }

    @Test
    void resolveAll_单clip_与resolve行为一致() {
        when(taggerRepository.selectByStatus("ONLINE"))
                .thenReturn(List.of(tagger(1L, "weather", "ONLINE")));
        when(taggerScopeRepository.selectEnabledByTaggerIds(anyList()))
                .thenReturn(List.of(scope(1L, "RAW_DATA", true, null, null)));
        when(taggerVersionRepository.selectActiveByTaggerIds(anyList()))
                .thenReturn(List.of(activeVersion(1L, "v1.4")));

        RequirementResolveResult viaResolve = resolver.resolve(clip("c1", "RAW_DATA"));
        RequirementResolveResult viaResolveAll =
                resolver.resolveAll(List.of(clip("c1", "RAW_DATA"))).get("c1");

        assertEquals(viaResolve.getMatched().size(), viaResolveAll.getMatched().size());
        assertEquals(viaResolve.getMatched().get(0).getTargetVersion(),
                viaResolveAll.getMatched().get(0).getTargetVersion());
        assertEquals(viaResolve.getUnmatched().size(), viaResolveAll.getUnmatched().size());
    }
}
