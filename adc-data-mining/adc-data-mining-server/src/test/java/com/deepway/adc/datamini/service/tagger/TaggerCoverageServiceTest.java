package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerCoverageImportReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerCoverageRespVO;
import com.deepway.adc.datamini.dal.dataobject.TaggerCoverageStatDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerVersionDO;
import com.deepway.adc.datamini.dal.mapper.TaggerCoverageStatMapper;
import com.deepway.adc.datamini.repository.TaggerRepository;
import com.deepway.adc.datamini.repository.TaggerVersionRepository;
import com.deepway.adc.framework.common.exception.ServiceException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.time.LocalDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * TaggerCoverageService 单元测试（D-02 / §4.8 覆盖率快照导入与展示口径）：
 * <ul>
 *   <li>importSnapshot：参数校验 + upsert 调用 + completeFlag 传递</li>
 *   <li>getCoverage：无快照/有快照的展示口径、N=0、旧配置标记、汇总计算</li>
 * </ul>
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TaggerCoverageServiceTest {

    @Mock private TaggerCoverageStatMapper coverageStatMapper;
    @Mock private TaggerRepository taggerRepository;
    @Mock private TaggerVersionRepository taggerVersionRepository;

    private TaggerCoverageService service;

    @BeforeEach
    void setUp() {
        service = new TaggerCoverageService(coverageStatMapper, taggerRepository, taggerVersionRepository);
    }

    // ============ importSnapshot ============

    @Test
    void importSnapshot_snapshotId为空_抛异常() {
        TaggerCoverageImportReqVO req = new TaggerCoverageImportReqVO();
        req.setSnapshotId("");
        assertThrows(ServiceException.class, () -> service.importSnapshot(req));
    }

    @Test
    void importSnapshot_空rows返回0() {
        TaggerCoverageImportReqVO req = new TaggerCoverageImportReqVO();
        req.setSnapshotId("snap-001");
        req.setRows(List.of());
        assertEquals(0, service.importSnapshot(req));
        verify(coverageStatMapper, never()).upsert(any());
    }

    @Test
    void importSnapshot_行缺taggerId_抛异常() {
        TaggerCoverageImportReqVO req = new TaggerCoverageImportReqVO();
        req.setSnapshotId("snap-001");
        TaggerCoverageImportReqVO.Row row = new TaggerCoverageImportReqVO.Row();
        row.setTaggerId(null);
        req.setRows(List.of(row));
        assertThrows(ServiceException.class, () -> service.importSnapshot(req));
    }

    @Test
    void importSnapshot_正常导入_upsert逐行() {
        TaggerCoverageImportReqVO req = new TaggerCoverageImportReqVO();
        req.setSnapshotId("snap-001");
        req.setCompleteFlag(true);
        TaggerCoverageImportReqVO.Row r1 = row(1L, "sourceA", "v1.0", 100L, 80L, 15L, 5L);
        TaggerCoverageImportReqVO.Row r2 = row(2L, "sourceB", "v1.0", 50L, 50L, 0L, 0L);
        req.setRows(List.of(r1, r2));

        int count = service.importSnapshot(req);

        assertEquals(2, count);
        verify(coverageStatMapper, times(2)).upsert(any());
    }

    // ============ getCoverage ============

    @Test
    void getCoverage_tagger不存在_抛异常() {
        when(taggerRepository.selectById(99L)).thenReturn(null);
        assertThrows(ServiceException.class, () -> service.getCoverage(99L));
    }

    @Test
    void getCoverage_无完整快照_待统计() {
        TaggerDO tagger = tagger(1L, "t1");
        when(taggerRepository.selectById(1L)).thenReturn(tagger);
        when(taggerVersionRepository.selectActiveByTaggerId(1L)).thenReturn(null);
        when(coverageStatMapper.selectLatestByTaggerId(1L)).thenReturn(List.of());

        TaggerCoverageRespVO vo = service.getCoverage(1L);

        assertNotNull(vo);
        assertFalse(vo.isHasCompleteSnapshot());
        assertEquals("待统计", vo.getOverallCoverageDisplay());
        assertTrue(vo.getItems().isEmpty());
    }

    @Test
    void getCoverage_有快照_正常计算() {
        TaggerDO tagger = tagger(1L, "t1");
        when(taggerRepository.selectById(1L)).thenReturn(tagger);
        TaggerVersionDO active = new TaggerVersionDO();
        active.setVersion("v1.0");
        when(taggerVersionRepository.selectActiveByTaggerId(1L)).thenReturn(active);

        TaggerCoverageStatDO stat = coverageStat("snap-001", 1L, "sourceA", "v1.0",
                200L, 180L, 15L, 5L);
        when(coverageStatMapper.selectLatestByTaggerId(1L)).thenReturn(List.of(stat));

        TaggerCoverageRespVO vo = service.getCoverage(1L);

        assertTrue(vo.isHasCompleteSnapshot());
        assertEquals(1, vo.getItems().size());
        TaggerCoverageRespVO.Item item = vo.getItems().get(0);
        assertEquals(200L, item.getRequiredN());
        assertEquals(180L, item.getAchievedC());
        assertEquals(20L, item.getGapG());
        assertFalse(item.isStaleConfig());
        assertEquals("当前口径", item.getStatLabel());
        // 覆盖率 = 180/200 = 90.00%
        assertEquals("90.00%", item.getCoverageRateDisplay());
    }

    @Test
    void getCoverage_旧配置标记() {
        TaggerDO tagger = tagger(1L, "t1");
        when(taggerRepository.selectById(1L)).thenReturn(tagger);
        TaggerVersionDO active = new TaggerVersionDO();
        active.setVersion("v2.0");
        when(taggerVersionRepository.selectActiveByTaggerId(1L)).thenReturn(active);

        TaggerCoverageStatDO stat = coverageStat("snap-001", 1L, "sourceA", "v1.0",
                100L, 90L, 8L, 2L);
        when(coverageStatMapper.selectLatestByTaggerId(1L)).thenReturn(List.of(stat));

        TaggerCoverageRespVO vo = service.getCoverage(1L);

        assertTrue(vo.isHasCompleteSnapshot());
        TaggerCoverageRespVO.Item item = vo.getItems().get(0);
        assertTrue(item.isStaleConfig());
        assertEquals("旧配置统计", item.getStatLabel());
        // 全部分片旧配置 → 整体待统计
        assertEquals("待统计", vo.getOverallCoverageDisplay());
    }

    @Test
    void getCoverage_N等于0_显示无适用数据() {
        TaggerDO tagger = tagger(1L, "t1");
        when(taggerRepository.selectById(1L)).thenReturn(tagger);
        TaggerVersionDO active = new TaggerVersionDO();
        active.setVersion("v1.0");
        when(taggerVersionRepository.selectActiveByTaggerId(1L)).thenReturn(active);

        TaggerCoverageStatDO stat = coverageStat("snap-001", 1L, "sourceA", "v1.0",
                0L, 0L, 0L, 0L);
        when(coverageStatMapper.selectLatestByTaggerId(1L)).thenReturn(List.of(stat));

        TaggerCoverageRespVO vo = service.getCoverage(1L);

        TaggerCoverageRespVO.Item item = vo.getItems().get(0);
        assertNull(item.getCoverageRate());
        assertEquals("—（无适用数据）", item.getCoverageRateDisplay());
        assertEquals("—（无适用数据）", vo.getOverallCoverageDisplay());
    }

    // ============ 辅助 ============

    private static TaggerDO tagger(Long id, String code) {
        TaggerDO t = new TaggerDO();
        t.setId(id);
        t.setTaggerCode(code);
        return t;
    }

    private static TaggerCoverageImportReqVO.Row row(Long taggerId, String sourceType, String version,
                                                      Long n, Long c, Long m, Long s) {
        TaggerCoverageImportReqVO.Row r = new TaggerCoverageImportReqVO.Row();
        r.setTaggerId(taggerId);
        r.setSourceType(sourceType);
        r.setTargetVersion(version);
        r.setRequiredN(n);
        r.setAchievedC(c);
        r.setMissingM(m);
        r.setStaleS(s);
        return r;
    }

    private static TaggerCoverageStatDO coverageStat(String snapId, Long taggerId, String sourceType,
                                                      String version, Long n, Long c, Long m, Long s) {
        TaggerCoverageStatDO stat = new TaggerCoverageStatDO();
        stat.setSnapshotId(snapId);
        stat.setTaggerId(taggerId);
        stat.setSourceType(sourceType);
        stat.setTargetVersion(version);
        stat.setRequiredN(n);
        stat.setAchievedC(c);
        stat.setMissingM(m);
        stat.setStaleS(s);
        stat.setGeneratedAt(LocalDateTime.now());
        return stat;
    }
}
