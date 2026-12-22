package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.config.TaggerProperties;
import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerErrorCodes;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerGapConditionImportReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerGapConditionImportRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerGapImportFilterReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerGapImportPreviewRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerGapReconcileReqVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerGapReconcileRespVO;
import com.deepway.adc.datamini.dal.dataobject.ClipDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagGapDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagStatusDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.enums.ProcessStatusEnum;
import com.deepway.adc.datamini.repository.ClipRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagGapRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagStatusRepository;
import com.deepway.adc.datamini.repository.TaggerRepository;
import com.deepway.adc.datamini.service.dto.tagger.RequirementMatchItem;
import com.deepway.adc.datamini.service.dto.tagger.RequirementResolveResult;
import com.deepway.adc.datamini.service.dto.tagger.WarehouseGapCandidate;
import com.deepway.adc.framework.common.exception.ServiceException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * TaggerGapReconcileService 单元测试（D-02 / D-03 数仓对账导入）：
 * <ul>
 *   <li>importWarehouseCandidates：参数校验 + 各处理分支（已达成/新增/UK冲突/待复核）</li>
 *   <li>迟到回调辅助：isTimeoutSettled 纯逻辑判定</li>
 * </ul>
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TaggerGapReconcileServiceTest {

    @Mock private ClipRepository clipRepository;
    @Mock private RequirementResolver requirementResolver;
    @Mock private TaggerClipTagGapRepository clipTagGapRepository;
    @Mock private TaggerClipTagStatusRepository clipTagStatusRepository;
    @Mock private TaggerBackfillTaskService backfillTaskService;
    @Mock private TaggerRepository taggerRepository;

    private TaggerProperties taggerProperties;
    private TaggerGapReconcileService service;

    @BeforeEach
    void setUp() {
        taggerProperties = new TaggerProperties();
        service = new TaggerGapReconcileService(clipRepository, requirementResolver, clipTagGapRepository,
                clipTagStatusRepository, backfillTaskService, taggerRepository, taggerProperties, Runnable::run);
    }

    // ============ importWarehouseCandidates 参数校验 ============

    @Test
    void importWarehouseCandidates_空列表_抛异常() {
        assertThrows(ServiceException.class, () ->
                service.importWarehouseCandidates("snap-001", List.of(), false));
    }

    @Test
    void importWarehouseCandidates_null列表_抛异常() {
        assertThrows(ServiceException.class, () ->
                service.importWarehouseCandidates("snap-001", null, false));
    }

    // ============ 各处理分支 ============

    @Test
    void importWarehouseCandidates_字段缺失_记待复核() {
        WarehouseGapCandidate badCandidate = new WarehouseGapCandidate();
        badCandidate.setClipNo(null);  // clipNo 为 null

        TaggerGapReconcileRespVO resp = service.importWarehouseCandidates("snap-001",
                List.of(badCandidate), false);

        assertEquals(1, resp.getTotalCandidates());
        assertEquals(1, resp.getNeedsReview());
        verify(clipTagGapRepository, never()).insertIgnore(any());
    }

    @Test
    void importWarehouseCandidates_已达成_跳过() {
        WarehouseGapCandidate candidate = warehouseCandidate("clip-1", 1L, "v1.0");
        // achieved v1.0 >= target v1.0 → 已达成
        TaggerClipTagStatusDO status = statusWithAchieved("v1.0");
        when(clipTagStatusRepository.selectByClipNoAndTaggerId("clip-1", 1L)).thenReturn(status);

        TaggerGapReconcileRespVO resp = service.importWarehouseCandidates("snap-001",
                List.of(candidate), false);

        assertEquals(1, resp.getAlreadyAchieved());
        assertEquals(0, resp.getInsertedNew());
        verify(clipTagGapRepository, never()).insertIgnore(any());
    }

    @Test
    void importWarehouseCandidates_新增缺口() {
        WarehouseGapCandidate candidate = warehouseCandidate("clip-1", 1L, "v1.0");
        when(clipTagStatusRepository.selectByClipNoAndTaggerId("clip-1", 1L)).thenReturn(null);
        when(clipTagGapRepository.selectByClipNo("clip-1")).thenReturn(List.of());
        when(clipTagGapRepository.insertIgnore(any())).thenReturn(1);

        TaggerGapReconcileRespVO resp = service.importWarehouseCandidates("snap-001",
                List.of(candidate), false);

        assertEquals(1, resp.getInsertedNew());
        assertEquals(0, resp.getAlreadyExists());
        verify(clipTagGapRepository).insertIgnore(any());
    }

    @Test
    void importWarehouseCandidates_UK冲突_已存在() {
        WarehouseGapCandidate candidate = warehouseCandidate("clip-1", 1L, "v1.0");
        when(clipTagStatusRepository.selectByClipNoAndTaggerId("clip-1", 1L)).thenReturn(null);
        when(clipTagGapRepository.selectByClipNo("clip-1")).thenReturn(List.of());
        when(clipTagGapRepository.insertIgnore(any())).thenReturn(0);  // UK 冲突

        TaggerGapReconcileRespVO resp = service.importWarehouseCandidates("snap-001",
                List.of(candidate), false);

        assertEquals(0, resp.getInsertedNew());
        assertEquals(1, resp.getAlreadyExists());
    }

    @Test
    void importWarehouseCandidates_新增新版本行() {
        WarehouseGapCandidate candidate = warehouseCandidate("clip-1", 1L, "v2.0");
        when(clipTagStatusRepository.selectByClipNoAndTaggerId("clip-1", 1L)).thenReturn(null);
        // 已存在旧版本行
        TaggerClipTagGapDO oldGap = new TaggerClipTagGapDO();
        oldGap.setTaggerId(1L);
        oldGap.setTargetVersion("v1.0");
        when(clipTagGapRepository.selectByClipNo("clip-1")).thenReturn(List.of(oldGap));
        when(clipTagGapRepository.insertIgnore(any())).thenReturn(1);

        TaggerGapReconcileRespVO resp = service.importWarehouseCandidates("snap-001",
                List.of(candidate), false);

        assertEquals(1, resp.getNewVersionRow());
        assertEquals(0, resp.getInsertedNew());
    }

    @Test
    void importWarehouseCandidates_处理异常_记待复核不中断() {
        WarehouseGapCandidate good = warehouseCandidate("clip-1", 1L, "v1.0");
        WarehouseGapCandidate bad = warehouseCandidate("clip-2", 2L, "v1.0");

        // good: 正常新增
        when(clipTagStatusRepository.selectByClipNoAndTaggerId("clip-1", 1L)).thenReturn(null);
        when(clipTagGapRepository.selectByClipNo("clip-1")).thenReturn(List.of());
        when(clipTagGapRepository.insertIgnore(any())).thenReturn(1);

        // bad: 查询抛异常
        when(clipTagStatusRepository.selectByClipNoAndTaggerId("clip-2", 2L))
                .thenThrow(new RuntimeException("db error"));

        TaggerGapReconcileRespVO resp = service.importWarehouseCandidates("snap-001",
                List.of(good, bad), false);

        assertEquals(2, resp.getTotalCandidates());
        assertEquals(1, resp.getInsertedNew());
        assertEquals(1, resp.getNeedsReview());
    }

    @Test
    void importWarehouseCandidates_混合场景() {
        WarehouseGapCandidate achieved = warehouseCandidate("clip-1", 1L, "v1.0");
        WarehouseGapCandidate inserted = warehouseCandidate("clip-2", 1L, "v1.0");
        WarehouseGapCandidate existing = warehouseCandidate("clip-3", 1L, "v1.0");

        // clip-1: 已达成
        when(clipTagStatusRepository.selectByClipNoAndTaggerId("clip-1", 1L))
                .thenReturn(statusWithAchieved("v1.0"));
        // clip-2: 新增
        when(clipTagStatusRepository.selectByClipNoAndTaggerId("clip-2", 1L)).thenReturn(null);
        when(clipTagGapRepository.selectByClipNo("clip-2")).thenReturn(List.of());
        when(clipTagGapRepository.insertIgnore(any())).thenReturn(1).thenReturn(0);
        // clip-3: UK 冲突
        when(clipTagStatusRepository.selectByClipNoAndTaggerId("clip-3", 1L)).thenReturn(null);
        when(clipTagGapRepository.selectByClipNo("clip-3")).thenReturn(List.of());

        TaggerGapReconcileRespVO resp = service.importWarehouseCandidates("snap-001",
                List.of(achieved, inserted, existing), false);

        assertEquals(3, resp.getTotalCandidates());
        assertEquals(1, resp.getAlreadyAchieved());
        assertEquals(1, resp.getInsertedNew());
        assertEquals(1, resp.getAlreadyExists());
    }

    // ============ 条件筛选 VO 校验纯逻辑 ============

    @Test
    void filterReqVO_至少一条件与时间范围校验() {
        assertFalse(filter(null, null, null, null).isFilterPresent());
        assertTrue(filter(null, null, List.of("c1"), null).isFilterPresent());
        assertTrue(filter(null, null, null, List.of("v1")).isFilterPresent());
        assertTrue(filter(range("2026-01-01T00:00:00Z", null), null, null, null).isFilterPresent());

        // 成对 + 可解析 + start<=end
        assertTrue(filter(range("2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z"), null, null, null).isTimeRangeValid());
        assertFalse(filter(range(null, "2026-01-01T00:00:00Z"), null, null, null).isTimeRangeValid());
        assertFalse(filter(range("2026-02-01T00:00:00Z", "2026-01-01T00:00:00Z"), null, null, null).isTimeRangeValid());
        assertFalse(filter(range("bad-time", "2026-01-01T00:00:00Z"), null, null, null).isTimeRangeValid());
        // 不支持相对时间 days
        TimeRangeReqVO withDays = new TimeRangeReqVO();
        withDays.setDays(7);
        assertFalse(filter(withDays, null, null, null).isTimeRangeValid());
    }

    @Test
    void filterReqVO_时间形态_本地日期时间与ISO混用皆可解析() {
        // 前端主流形态：yyyy-MM-dd HH:mm:ss（无时区，按系统时区解释）
        assertTrue(filter(range("2026-08-01 00:00:00", "2026-12-01 23:59:59"), null, null, null).isTimeRangeValid());
        // 秒可省略；T 分隔与空格分隔等价
        assertTrue(filter(range("2026-08-01 00:00", "2026-08-01T00:00:00"), null, null, null).isTimeRangeValid());
        // 与带时区形态混用（start 本地、end UTC）
        assertTrue(filter(range("2026-08-01 00:00:00", "2026-12-01T00:00:00Z"), null, null, null).isTimeRangeValid());
        assertFalse(filter(range("2026-12-01 23:59:59", "2026-08-01 00:00:00"), null, null, null).isTimeRangeValid());
        // 纯日期形态不支持（end 当天零点会静默排除当日数据，语义含糊）
        assertFalse(filter(range("2026-08-01", "2026-12-01"), null, null, null).isTimeRangeValid());

        // 无时区形态按系统时区物化为绝对时刻；带偏移量形态按偏移量解释
        assertEquals(LocalDateTime.of(2026, 8, 1, 0, 0).atZone(ZoneId.systemDefault()).toInstant(),
                TaggerGapImportFilterReqVO.parseTime(" 2026-08-01 00:00:00 "));
        assertEquals(Instant.parse("2026-08-01T00:00:00Z"),
                TaggerGapImportFilterReqVO.parseTime("2026-08-01T08:00:00+08:00"));
        assertNull(TaggerGapImportFilterReqVO.parseTime("2026-08-01"));
    }

    // ============ 条件导入 previewByCondition ============

    @Test
    void previewByCondition_条件组装_标准化固定与批量归一化() {
        when(clipRepository.selectCountByConditions(any(), any())).thenReturn(3L);

        TaggerGapImportPreviewRespVO resp = service.previewByCondition(
                filter(range("2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z"),
                        null, List.of(" c-1 ", "", "c-1"), List.of(" v1 ")));

        assertEquals(3L, resp.getMatchedClipCount());
        assertEquals(10000, resp.getMaxClips());
        assertFalse(resp.isExceeded());
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Map<String, Object>> captor = ArgumentCaptor.forClass(Map.class);
        verify(clipRepository).selectCountByConditions(captor.capture(), isNull());
        Map<String, Object> conditions = captor.getValue();
        // 状态服务端固定 STANDARDIZED，不接受前端传值
        assertEquals(ProcessStatusEnum.STANDARDIZED.name(), conditions.get("standardizationStatus"));
        assertEquals("2026-01-01T00:00:00Z", conditions.get("createTimeStart"));
        assertEquals("2026-02-01T00:00:00Z", conditions.get("createTimeEnd"));
        // trim/去空/去重
        assertEquals(List.of("c-1"), conditions.get("clipNos"));
        assertEquals(List.of("v1"), conditions.get("vehicleIds"));
        assertFalse(conditions.containsKey("collectTimeStart"));
    }

    @Test
    void previewByCondition_本地时间形态_物化为绝对时刻下推() {
        when(clipRepository.selectCountByConditions(any(), any())).thenReturn(3L);

        service.previewByCondition(filter(range("2026-08-01 00:00:00", "2026-12-01 23:59:59"), null, null, null));

        @SuppressWarnings("unchecked")
        ArgumentCaptor<Map<String, Object>> captor = ArgumentCaptor.forClass(Map.class);
        verify(clipRepository).selectCountByConditions(captor.capture(), isNull());
        Map<String, Object> conditions = captor.getValue();
        // 无时区入参按系统时区解释为绝对时刻，下推 ISO Instant 串（PG CAST timestamptz 同刻）
        ZoneId zone = ZoneId.systemDefault();
        assertEquals(LocalDateTime.of(2026, 8, 1, 0, 0).atZone(zone).toInstant().toString(),
                conditions.get("createTimeStart"));
        assertEquals(LocalDateTime.of(2026, 12, 1, 23, 59, 59).atZone(zone).toInstant().toString(),
                conditions.get("createTimeEnd"));
    }

    @Test
    void previewByCondition_超限_exceeded标记() {
        when(clipRepository.selectCountByConditions(any(), any())).thenReturn(10001L);
        TaggerGapImportPreviewRespVO resp = service.previewByCondition(filter(null, null, List.of("c1"), null));
        assertTrue(resp.isExceeded());
    }

    // ============ 条件导入 importByCondition ============

    @Test
    void importByCondition_入口count超限_拒绝不截断() {
        when(clipRepository.selectCountByConditions(any(), any())).thenReturn(10001L);
        ServiceException e = assertThrows(ServiceException.class, () -> service.importByCondition(
                conditionImport(filter(null, null, null, null)), "op"));
        assertEquals(TaggerErrorCodes.GAP_IMPORT_LIMIT_EXCEEDED, e.getCode());
        verify(clipRepository, never()).selectClipsByConditions(any(), any());
    }

    @Test
    void importByCondition_单页_单步查询_计数与span聚合_扇出() {
        when(clipRepository.selectCountByConditions(any(), any())).thenReturn(2L);
        when(clipRepository.selectClipsByConditions(any(), any()))
                .thenReturn(List.of(standardClip("clip-1"), standardClip("clip-2")));
        stubResolveAllMatch(1L, "v1.0");
        when(clipTagGapRepository.selectByClipNos(anyList())).thenReturn(List.of());
        when(clipTagStatusRepository.selectByClipNos(anyList())).thenReturn(List.of());
        stubInsertIgnoreWithIds(10L, 11L);
        when(taggerRepository.selectById(1L)).thenReturn(tagger(1L, "v1.0"));
        when(backfillTaskService.createBackfillTaskWithGapSpan(eq(1L), eq("MANUAL"), isNull(), isNull(), isNull(),
                eq("op"), eq(10L), eq(11L))).thenReturn(99L);

        TaggerGapConditionImportRespVO resp = service.importByCondition(
                conditionImport(filter(null, null, List.of("clip-1", "clip-2"), null)), "op");

        assertEquals(2, resp.getSummary().getInsertedNew());
        assertEquals(1, resp.getJobs().size());
        TaggerGapConditionImportRespVO.DispatchJobItem job = resp.getJobs().get(0);
        assertEquals(1L, job.getTaggerId());
        assertEquals("v1.0", job.getTargetVersion());
        assertEquals(2, job.getNewGapCount());
        assertEquals(99L, job.getTaskId());
        assertFalse(job.isSkipped());
        // 单步页码分页：一次查询直接带回 clip 行，conditions 携带 limit/offset 与固定 STANDARDIZED
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Map<String, Object>> captor = ArgumentCaptor.forClass(Map.class);
        verify(clipRepository).selectClipsByConditions(captor.capture(), isNull());
        Map<String, Object> conditions = captor.getValue();
        assertEquals(0, conditions.get("offset"));
        assertEquals(100, conditions.get("limit"));
        assertEquals(ProcessStatusEnum.STANDARDIZED.name(), conditions.get("standardizationStatus"));
        verify(backfillTaskService).createBackfillTaskWithGapSpan(eq(1L), eq("MANUAL"), isNull(), isNull(),
                isNull(), eq("op"), eq(10L), eq(11L));
    }

    @Test
    void importByCondition_多页页码分页_偏移逐页推进_跨页汇总扇出() {
        taggerProperties.getGapImport().setPageSize(1);
        when(clipRepository.selectCountByConditions(any(), any())).thenReturn(2L);
        when(clipRepository.selectClipsByConditions(any(), any())).thenAnswer(inv -> {
            Map<String, Object> conditions = inv.getArgument(0);
            int offset = (Integer) conditions.get("offset");
            return offset == 0 ? List.of(standardClip("clip-1")) : List.of(standardClip("clip-2"));
        });
        stubResolveAllMatch(1L, "v1.0");
        when(clipTagGapRepository.selectByClipNos(anyList())).thenReturn(List.of());
        when(clipTagStatusRepository.selectByClipNos(anyList())).thenReturn(List.of());
        stubInsertIgnoreWithIds(10L, 11L);

        TaggerGapConditionImportRespVO resp = service.importByCondition(
                conditionImport(filter(null, null, null, null)), "op");

        assertFalse(resp.isAborted());
        assertEquals(2, resp.getSummary().getInsertedNew());
        // 跨页 span 合并：同 (tagger, version) 数量相加、id 跨度取并
        assertEquals(1, resp.getJobs().size());
        assertEquals(2, resp.getJobs().get(0).getNewGapCount());
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Map<String, Object>> captor = ArgumentCaptor.forClass(Map.class);
        verify(clipRepository, times(2)).selectClipsByConditions(captor.capture(), any());
        assertEquals(0, captor.getAllValues().get(0).get("offset"));
        assertEquals(1, captor.getAllValues().get(1).get("offset"));
        assertEquals(1, captor.getAllValues().get(1).get("limit"));
        // 页码分页不使用游标
        assertFalse(captor.getAllValues().get(1).containsKey("clipNo"));
    }

    @Test
    void importByCondition_单页查询异常_返回部分结果且已插入部分照常扇出() {
        taggerProperties.getGapImport().setPageSize(1);
        when(clipRepository.selectCountByConditions(any(), any())).thenReturn(2L);
        when(clipRepository.selectClipsByConditions(any(), any())).thenAnswer(inv -> {
            Map<String, Object> conditions = inv.getArgument(0);
            if ((Integer) conditions.get("offset") == 0) {
                return List.of(standardClip("clip-1"));
            }
            throw new RuntimeException("db error");
        });
        stubResolveAllMatch(1L, "v1.0");
        when(clipTagGapRepository.selectByClipNos(anyList())).thenReturn(List.of());
        when(clipTagStatusRepository.selectByClipNos(anyList())).thenReturn(List.of());
        stubInsertIgnoreWithIds(10L);
        when(taggerRepository.selectById(1L)).thenReturn(tagger(1L, "v1.0"));
        when(backfillTaskService.createBackfillTaskWithGapSpan(eq(1L), eq("MANUAL"), isNull(), isNull(), isNull(),
                eq("op"), eq(10L), eq(10L))).thenReturn(99L);

        TaggerGapConditionImportRespVO resp = service.importByCondition(
                conditionImport(filter(null, null, null, null)), "op");

        assertTrue(resp.isAborted());
        assertEquals("QUERY_FAILED", resp.getAbortReason());
        assertEquals(1, resp.getSummary().getInsertedNew());
        assertEquals(1, resp.getJobs().size());
        assertEquals(99L, resp.getJobs().get(0).getTaskId());
    }

    // ============ 页级批量写入 reconcileClips ============

    @Test
    void importCandidates_批量写入_RETURNING区分新增新版本行与UK冲突_页内重复按冲突计() {
        TaggerGapReconcileReqVO req = new TaggerGapReconcileReqVO();
        req.setClipNos(List.of("clip-1", "clip-1", "clip-2", "clip-3"));
        when(clipRepository.selectByClipNos(anyList()))
                .thenReturn(List.of(standardClip("clip-1"), standardClip("clip-2"), standardClip("clip-3")));
        stubResolveAllMatch(1L, "v1.0");
        TaggerClipTagGapDO lowerVersion = new TaggerClipTagGapDO();
        lowerVersion.setId(1L);
        lowerVersion.setClipNo("clip-2");
        lowerVersion.setTaggerId(1L);
        lowerVersion.setTargetVersion("v0.9");
        when(clipTagGapRepository.selectByClipNos(anyList())).thenReturn(List.of(lowerVersion));
        when(clipTagStatusRepository.selectByClipNos(anyList())).thenReturn(List.of());
        // 按序：clip-1 → 10，clip-2 → 11，clip-3 不返回（UK 冲突）
        stubInsertIgnoreWithIds(10L, 11L);

        TaggerGapReconcileRespVO resp = service.importCandidates(req);

        assertEquals(1, resp.getInsertedNew());
        assertEquals(1, resp.getNewVersionRow());
        // 页内重复 clip-1 + clip-3 UK 冲突
        assertEquals(2, resp.getAlreadyExists());
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<TaggerClipTagGapDO>> captor = ArgumentCaptor.forClass(List.class);
        verify(clipTagGapRepository, times(1)).insertIgnoreReturning(captor.capture());
        assertEquals(3, captor.getValue().size());
        verify(clipTagGapRepository, never()).insertIgnore(any());
    }

    @Test
    void importCandidates_批量写入分块_单块异常整块记待复核不阻断其余块() {
        List<String> clipNos = new ArrayList<>();
        List<ClipDO> clips = new ArrayList<>();
        for (int i = 0; i < 501; i++) {
            clipNos.add("clip-" + i);
            clips.add(standardClip("clip-" + i));
        }
        TaggerGapReconcileReqVO req = new TaggerGapReconcileReqVO();
        req.setClipNos(clipNos);
        when(clipRepository.selectByClipNos(anyList())).thenReturn(clips);
        stubResolveAllMatch(1L, "v1.0");
        when(clipTagGapRepository.selectByClipNos(anyList())).thenReturn(List.of());
        when(clipTagStatusRepository.selectByClipNos(anyList())).thenReturn(List.of());
        when(clipTagGapRepository.insertIgnoreReturning(anyList()))
                .thenThrow(new RuntimeException("db error"))
                .thenAnswer(inv -> {
                    List<TaggerClipTagGapDO> gaps = inv.getArgument(0);
                    return List.of(returnedRow(gaps.get(0), 900L));
                });

        TaggerGapReconcileRespVO resp = service.importCandidates(req);

        // 500 行一块：首块失败逐项记待复核，第二块 1 行正常写入
        verify(clipTagGapRepository, times(2)).insertIgnoreReturning(anyList());
        assertEquals(500, resp.getNeedsReview());
        assertEquals(1, resp.getInsertedNew());
    }

    // ============ 条件导入扇出 fanOut ============

    @Test
    void fanOut_版本漂移_跳过不建作业() {
        when(clipRepository.selectCountByConditions(any(), any())).thenReturn(1L);
        when(clipRepository.selectClipsByConditions(any(), any())).thenReturn(List.of(standardClip("clip-1")));
        stubResolveAllMatch(1L, "v1.0");
        when(clipTagGapRepository.selectByClipNos(anyList())).thenReturn(List.of());
        when(clipTagStatusRepository.selectByClipNos(anyList())).thenReturn(List.of());
        stubInsertIgnoreWithIds(10L);
        when(taggerRepository.selectById(1L)).thenReturn(tagger(1L, "v2.0")); // 导入后 ACTIVE 已切到 v2.0

        TaggerGapConditionImportRespVO resp = service.importByCondition(
                conditionImport(filter(null, null, List.of("clip-1"), null)), "op");

        assertEquals(1, resp.getJobs().size());
        assertTrue(resp.getJobs().get(0).isSkipped());
        assertEquals("VERSION_DRIFT", resp.getJobs().get(0).getSkipReason());
        assertNull(resp.getJobs().get(0).getTaskId());
        verify(backfillTaskService, never()).createBackfillTaskWithGapSpan(any(), any(), any(), any(),
                any(), any(), anyLong(), anyLong());
    }

    @Test
    void fanOut_tagger缺失_跳过不建作业() {
        when(clipRepository.selectCountByConditions(any(), any())).thenReturn(1L);
        when(clipRepository.selectClipsByConditions(any(), any())).thenReturn(List.of(standardClip("clip-1")));
        stubResolveAllMatch(1L, "v1.0");
        when(clipTagGapRepository.selectByClipNos(anyList())).thenReturn(List.of());
        when(clipTagStatusRepository.selectByClipNos(anyList())).thenReturn(List.of());
        stubInsertIgnoreWithIds(10L);
        when(taggerRepository.selectById(1L)).thenReturn(null);

        TaggerGapConditionImportRespVO resp = service.importByCondition(
                conditionImport(filter(null, null, List.of("clip-1"), null)), "op");

        assertEquals("TAGGER_UNAVAILABLE", resp.getJobs().get(0).getSkipReason());
        verify(backfillTaskService, never()).createBackfillTaskWithGapSpan(any(), any(), any(), any(),
                any(), any(), anyLong(), anyLong());
    }

    @Test
    void fanOut_单项失败_不阻断其余() {
        when(clipRepository.selectCountByConditions(any(), any())).thenReturn(2L);
        when(clipRepository.selectClipsByConditions(any(), any()))
                .thenReturn(List.of(standardClip("clip-1"), standardClip("clip-2")));
        // clip-1 → tagger 1，clip-2 → tagger 2（同版本 v1.0）
        when(requirementResolver.resolveAll(anyList())).thenAnswer(inv -> {
            List<ClipDO> clips = inv.getArgument(0);
            Map<String, RequirementResolveResult> results = new HashMap<>();
            for (ClipDO clip : clips) {
                long taggerId = "clip-1".equals(clip.getClipNo()) ? 1L : 2L;
                RequirementResolveResult result = new RequirementResolveResult();
                result.setClipNo(clip.getClipNo());
                result.setSourceType(clip.getSourceType());
                result.getMatched().add(new RequirementMatchItem(taggerId,
                        "t" + taggerId, "标签器" + taggerId, "v1.0"));
                results.put(clip.getClipNo(), result);
            }
            return results;
        });
        when(clipTagGapRepository.selectByClipNos(anyList())).thenReturn(List.of());
        when(clipTagStatusRepository.selectByClipNos(anyList())).thenReturn(List.of());
        stubInsertIgnoreWithIds(10L, 11L);
        when(taggerRepository.selectById(1L)).thenReturn(tagger(1L, "v1.0"));
        when(taggerRepository.selectById(2L)).thenReturn(tagger(2L, "v1.0"));
        when(backfillTaskService.createBackfillTaskWithGapSpan(eq(1L), eq("MANUAL"), isNull(), isNull(), isNull(),
                eq("op"), eq(10L), eq(10L))).thenThrow(new RuntimeException("boom"));
        when(backfillTaskService.createBackfillTaskWithGapSpan(eq(2L), eq("MANUAL"), isNull(), isNull(), isNull(),
                eq("op"), eq(11L), eq(11L))).thenReturn(77L);

        TaggerGapConditionImportRespVO resp = service.importByCondition(
                conditionImport(filter(null, null, List.of("clip-1", "clip-2"), null)), "op");

        assertEquals(2, resp.getJobs().size());
        TaggerGapConditionImportRespVO.DispatchJobItem failed = resp.getJobs().stream()
                .filter(j -> j.getTaggerId() == 1L).findFirst().orElseThrow();
        TaggerGapConditionImportRespVO.DispatchJobItem ok = resp.getJobs().stream()
                .filter(j -> j.getTaggerId() == 2L).findFirst().orElseThrow();
        assertTrue(failed.isSkipped());
        assertEquals("CREATE_FAILED", failed.getSkipReason());
        assertEquals(77L, ok.getTaskId());
        assertFalse(ok.isSkipped());
    }

    // ============ isTimeoutSettled 纯逻辑测试（迟到回调支持） ============

    @Test
    void isTimeoutSettled_TIMEOUT加SETTLED_返回true() {
        com.deepway.adc.datamini.dal.dataobject.TaggerPipelineRunRefDO runRef =
                new com.deepway.adc.datamini.dal.dataobject.TaggerPipelineRunRefDO();
        runRef.setRunStatus("TIMEOUT");
        runRef.setSettleStatus("SETTLED");
        assertEquals(true, PipelineCallbackService.isTimeoutSettled(runRef));
    }

    @Test
    void isTimeoutSettled_非TIMEOUT_返回false() {
        com.deepway.adc.datamini.dal.dataobject.TaggerPipelineRunRefDO runRef =
                new com.deepway.adc.datamini.dal.dataobject.TaggerPipelineRunRefDO();
        runRef.setRunStatus("SUCCESS");
        runRef.setSettleStatus("SETTLED");
        assertEquals(false, PipelineCallbackService.isTimeoutSettled(runRef));
    }

    @Test
    void isTimeoutSettled_TIMEOUT但未SETTLED_返回false() {
        com.deepway.adc.datamini.dal.dataobject.TaggerPipelineRunRefDO runRef =
                new com.deepway.adc.datamini.dal.dataobject.TaggerPipelineRunRefDO();
        runRef.setRunStatus("TIMEOUT");
        runRef.setSettleStatus("PENDING");
        assertEquals(false, PipelineCallbackService.isTimeoutSettled(runRef));
    }

    // ============ 辅助 ============

    private static WarehouseGapCandidate warehouseCandidate(String clipNo, Long taggerId, String version) {
        WarehouseGapCandidate c = new WarehouseGapCandidate();
        c.setClipNo(clipNo);
        c.setTaggerId(taggerId);
        c.setVersion(version);
        c.setClipCreatedAt(LocalDateTime.now());
        c.setSourceType("ADC");
        return c;
    }

    private static TaggerClipTagStatusDO statusWithAchieved(String achievedVersion) {
        TaggerClipTagStatusDO status = new TaggerClipTagStatusDO();
        status.setAchievedVersion(achievedVersion);
        return status;
    }

    private static ClipDO standardClip(String clipNo) {
        ClipDO clip = new ClipDO();
        clip.setClipNo(clipNo);
        clip.setSourceType("ADC");
        clip.setProcessStatus(ProcessStatusEnum.STANDARDIZED.name());
        clip.setCreateTime(Instant.parse("2026-01-01T00:00:00Z"));
        return clip;
    }

    private static TimeRangeReqVO range(String start, String end) {
        TimeRangeReqVO range = new TimeRangeReqVO();
        range.setStart(start);
        range.setEnd(end);
        return range;
    }

    private static TaggerGapImportFilterReqVO filter(TimeRangeReqVO createTime, TimeRangeReqVO collectTime,
                                                     List<String> clipNos, List<String> vehicleIds) {
        TaggerGapImportFilterReqVO filter = new TaggerGapImportFilterReqVO();
        filter.setCreateTime(createTime);
        filter.setCollectTime(collectTime);
        filter.setClipNos(clipNos);
        filter.setVehicleIds(vehicleIds);
        return filter;
    }

    private static TaggerGapConditionImportReqVO conditionImport(TaggerGapImportFilterReqVO filter) {
        TaggerGapConditionImportReqVO req = new TaggerGapConditionImportReqVO();
        req.setFilter(filter);
        return req;
    }

    private static TaggerDO tagger(Long id, String versionNo) {
        TaggerDO tagger = new TaggerDO();
        tagger.setId(id);
        tagger.setTaggerCode("t" + id);
        tagger.setTaggerName("标签器" + id);
        tagger.setStatus("ONLINE");
        tagger.setPipelineId("pipe-" + id);
        tagger.setVersionNo(versionNo);
        return tagger;
    }

    /** resolveAll stub：全部 clip 命中同一 (taggerId, version) */
    private void stubResolveAllMatch(long taggerId, String version) {
        when(requirementResolver.resolveAll(anyList())).thenAnswer(inv -> {
            List<ClipDO> clips = inv.getArgument(0);
            Map<String, RequirementResolveResult> results = new HashMap<>();
            for (ClipDO clip : clips) {
                RequirementResolveResult result = new RequirementResolveResult();
                result.setClipNo(clip.getClipNo());
                result.setSourceType(clip.getSourceType());
                result.getMatched().add(new RequirementMatchItem(taggerId,
                        "t" + taggerId, "标签器" + taggerId, version));
                results.put(clip.getClipNo(), result);
            }
            return results;
        });
    }

    /** insertIgnoreReturning stub：按序为入参行分配自增 id 并作为 RETURNING 行返回，超出 ids 数量的行视为 UK 冲突不返回 */
    private void stubInsertIgnoreWithIds(long... ids) {
        AtomicLong seq = new AtomicLong(0);
        when(clipTagGapRepository.insertIgnoreReturning(anyList())).thenAnswer(inv -> {
            List<TaggerClipTagGapDO> gaps = inv.getArgument(0);
            List<TaggerClipTagGapDO> returned = new ArrayList<>();
            for (TaggerClipTagGapDO gap : gaps) {
                long idx = seq.getAndIncrement();
                if (idx < ids.length) {
                    returned.add(returnedRow(gap, ids[(int) idx]));
                }
            }
            return returned;
        });
    }

    /** 模拟 RETURNING id, clip_no, tagger_id, target_version 的结果行（新对象，非入参实例） */
    private static TaggerClipTagGapDO returnedRow(TaggerClipTagGapDO gap, long id) {
        TaggerClipTagGapDO row = new TaggerClipTagGapDO();
        row.setId(id);
        row.setClipNo(gap.getClipNo());
        row.setTaggerId(gap.getTaggerId());
        row.setTargetVersion(gap.getTargetVersion());
        return row;
    }
}
