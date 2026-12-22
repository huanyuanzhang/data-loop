package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerErrorCodes;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerFailedGapPageRespVO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagStatusDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerFailedGapRowDO;
import com.deepway.adc.datamini.enums.TaggerStatusEnum;
import com.deepway.adc.datamini.repository.TaggerClipTagGapRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagStatusRepository;
import com.deepway.adc.datamini.repository.TaggerRepository;
import com.deepway.adc.framework.common.exception.ServiceException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * TaggerFailedGapService 单元测试（人工分页 / 删除 / 重试）：
 * <ul>
 *   <li>分页：pageSize 收敛 [1,200]、过滤值 trim 归一（空白不下推）、taggerCode 先定位 tagger_id
 *       （未登记空页不查缺口）、响应回显归一分页参数与总页数并回填 taggerCode</li>
 *   <li>删除守卫：不存在 / 非滞留（在途或被活跃任务认领）拒删抛 FAILED_GAP_NOT_STRANDED；成功删除审计</li>
 *   <li>人工重试：tagger 校验 → 版本判定（落后 / 数值相等但字符串不同的滞留行直接删行，高于 ACTIVE 拒绝）
 *       → 清零 fail_count（在途中止）→ 单个跨 tagger MANUAL RETRY 一次性发起 → 审计（含旧 fail_count）</li>
 * </ul>
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TaggerFailedGapServiceTest {

    @Mock private TaggerClipTagGapRepository clipTagGapRepository;
    @Mock private TaggerClipTagStatusRepository clipTagStatusRepository;
    @Mock private TaggerRepository taggerRepository;
    @Mock private TaggerBackfillTaskService backfillTaskService;
    @Mock private TaggerAuditService auditService;

    private TaggerFailedGapService service;

    @BeforeEach
    void setUp() {
        service = new TaggerFailedGapService(clipTagGapRepository, clipTagStatusRepository,
                taggerRepository, backfillTaskService, auditService);
    }

    // ============ 分页 ============

    @Test
    void pageFailedGaps_pageSize收敛与过滤归一() {
        when(taggerRepository.selectByCode("tagger-1")).thenReturn(onlineTagger(1L));
        when(clipTagGapRepository.pageFailedGaps(1L, "c1", "v1.0", "FAILED", "TIMEOUT", 200, 0))
                .thenReturn(List.of(failedRow(11L)));
        when(clipTagGapRepository.countFailedGaps(1L, "c1", "v1.0", "FAILED", "TIMEOUT")).thenReturn(1L);
        when(taggerRepository.selectByIds(List.of(1L))).thenReturn(List.of(onlineTagger(1L)));

        TaggerFailedGapPageRespVO resp = service.pageFailedGaps(" tagger-1 ", " c1 ", " v1.0 ", "FAILED", "TIMEOUT", 1, 500);

        assertEquals(1L, resp.getTotal());
        assertEquals(1L, resp.getPageNum());
        assertEquals(200L, resp.getPageSize());
        assertEquals(1L, resp.getTotalPages());
        assertEquals(1, resp.getRows().size());
        assertEquals(11L, resp.getRows().get(0).getId());
        assertEquals("clip-11", resp.getRows().get(0).getClipNo());
        assertEquals("tagger-1", resp.getRows().get(0).getTaggerCode());
        // pageSize 上限收敛 200；过滤值 trim 后下推
        verify(clipTagGapRepository).pageFailedGaps(1L, "c1", "v1.0", "FAILED", "TIMEOUT", 200, 0);
    }

    @Test
    void pageFailedGaps_空白过滤不下推() {
        when(clipTagGapRepository.pageFailedGaps(isNull(), isNull(), isNull(), isNull(), isNull(), eq(20), eq(0)))
                .thenReturn(List.of());
        when(clipTagGapRepository.countFailedGaps(isNull(), isNull(), isNull(), isNull(), isNull())).thenReturn(0L);

        TaggerFailedGapPageRespVO resp = service.pageFailedGaps(" ", " ", null, "", null, 1, 20);

        assertEquals(0L, resp.getTotal());
        assertEquals(0L, resp.getTotalPages());
        verify(clipTagGapRepository).pageFailedGaps(isNull(), isNull(), isNull(), isNull(), isNull(), eq(20), eq(0));
        // 空白 taggerCode 不下推定位
        verify(taggerRepository, never()).selectByCode(anyString());
        // 空页不发起编码批查（空 IN 列表不是合法 SQL）
        verify(taggerRepository, never()).selectByIds(any());
    }

    @Test
    void pageFailedGaps_页码下收与总页数() {
        when(clipTagGapRepository.pageFailedGaps(isNull(), isNull(), isNull(), isNull(), isNull(), eq(20), eq(0)))
                .thenReturn(List.of());
        when(clipTagGapRepository.countFailedGaps(isNull(), isNull(), isNull(), isNull(), isNull())).thenReturn(41L);

        TaggerFailedGapPageRespVO resp = service.pageFailedGaps(null, null, null, null, null, -3, 20);

        // 页码小于 1 收敛为首页（offset=0），响应回显归一后分页参数；总页数 = (41 + 20 - 1) / 20 = 3
        assertEquals(1L, resp.getPageNum());
        assertEquals(20L, resp.getPageSize());
        assertEquals(41L, resp.getTotal());
        assertEquals(3L, resp.getTotalPages());
        verify(clipTagGapRepository).pageFailedGaps(isNull(), isNull(), isNull(), isNull(), isNull(), eq(20), eq(0));
    }

    @Test
    void pageFailedGaps_taggerCode未登记返回空页_不查缺口() {
        when(taggerRepository.selectByCode("tagger-x")).thenReturn(null);

        TaggerFailedGapPageRespVO resp = service.pageFailedGaps("tagger-x", null, null, null, null, 2, 50);

        // 编码定位不到 tagger_id 即空页：不把条件退化成不过滤，避免误返全量；分页参数照常回显
        assertEquals(0L, resp.getTotal());
        assertEquals(0L, resp.getTotalPages());
        assertEquals(2L, resp.getPageNum());
        assertEquals(50L, resp.getPageSize());
        assertEquals(List.of(), resp.getRows());
        verify(clipTagGapRepository, never()).pageFailedGaps(any(), any(), any(), any(), any(), anyInt(), anyInt());
        verify(clipTagGapRepository, never()).countFailedGaps(any(), any(), any(), any(), any());
    }

    // ============ 删除 ============

    @Test
    void deleteFailedGaps_缺口不存在抛错误码() {
        when(clipTagGapRepository.selectFailedGapDetails(List.of(11L))).thenReturn(List.of());

        ServiceException ex = assertThrows(ServiceException.class,
                () -> service.deleteFailedGaps(List.of(11L)));

        assertEquals(TaggerErrorCodes.FAILED_GAP_NOT_STRANDED, ex.getCode());
        verify(clipTagGapRepository, never()).deleteStrandedById(anyLong());
        verify(auditService, never()).record(anyString(), anyString(), anyString(), any());
    }

    @Test
    void deleteFailedGaps_非滞留拒删抛错误码() {
        when(clipTagGapRepository.selectFailedGapDetails(List.of(11L))).thenReturn(List.of(failedRow(11L)));
        when(clipTagGapRepository.deleteStrandedById(11L)).thenReturn(0);

        ServiceException ex = assertThrows(ServiceException.class,
                () -> service.deleteFailedGaps(List.of(11L)));

        assertEquals(TaggerErrorCodes.FAILED_GAP_NOT_STRANDED, ex.getCode());
        verify(auditService, never()).record(anyString(), anyString(), anyString(), any());
    }

    @Test
    void deleteFailedGaps_滞留删除成功_审计留痕() {
        when(clipTagGapRepository.selectFailedGapDetails(List.of(11L))).thenReturn(List.of(failedRow(11L)));
        when(clipTagGapRepository.deleteStrandedById(11L)).thenReturn(1);

        int deleted = service.deleteFailedGaps(List.of(11L));

        assertEquals(1, deleted);
        // status 行不动（fail_count 延续连续失败语义）：不触碰 status 仓储
        verify(clipTagStatusRepository, never()).resetFailCountGuarded(anyString(), anyLong());
        verify(auditService).record(eq(TaggerFailedGapService.ACTION_FAILED_GAP_DELETE),
                eq(TaggerFailedGapService.TARGET_TAGGER_FAILED_GAP), eq("11"), any());
    }

    // ============ 人工重试 ============

    @Test
    void retryFailedGaps_清零并单任务跨taggerMANUAL_RETRY发起() {
        when(auditService.currentOperator()).thenReturn("alice");
        when(clipTagGapRepository.selectFailedGapDetails(List.of(11L, 12L)))
                .thenReturn(List.of(failedRow(11L, 1L), failedRow(12L, 2L)));
        when(taggerRepository.selectByIds(List.of(1L, 2L)))
                .thenReturn(List.of(onlineTagger(1L), onlineTagger(2L)));
        when(clipTagStatusRepository.resetFailCountGuarded("clip-11", 1L)).thenReturn(1);
        when(clipTagStatusRepository.resetFailCountGuarded("clip-12", 2L)).thenReturn(1);
        when(backfillTaskService.createAndDispatchManualRetryTask(any(), eq("alice"))).thenReturn(100L);

        Long taskId = service.retryFailedGaps(List.of(11L, 12L));

        assertEquals(100L, taskId);
        verify(clipTagStatusRepository).resetFailCountGuarded("clip-11", 1L);
        verify(clipTagStatusRepository).resetFailCountGuarded("clip-12", 2L);
        // 跨 tagger 一次性单任务：全部候选一次传入，不再按 tagger 分任务
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<com.deepway.adc.datamini.dal.dataobject.TaggerClipTagGapDO>> captor =
                ArgumentCaptor.forClass(List.class);
        verify(backfillTaskService).createAndDispatchManualRetryTask(captor.capture(), eq("alice"));
        assertEquals(2, captor.getValue().size());
        assertEquals(List.of(11L, 12L), captor.getValue().stream()
                .map(com.deepway.adc.datamini.dal.dataobject.TaggerClipTagGapDO::getId)
                .collect(java.util.stream.Collectors.toList()));
        verify(auditService).record(eq(TaggerFailedGapService.ACTION_FAILED_GAP_RETRY),
                eq(TaggerFailedGapService.TARGET_TAGGER_FAILED_GAP), eq("11"), any());
        verify(auditService).record(eq(TaggerFailedGapService.ACTION_FAILED_GAP_RETRY),
                eq(TaggerFailedGapService.TARGET_TAGGER_FAILED_GAP), eq("12"), any());
    }

    @Test
    void retryFailedGaps_在途中止抛错误码() {
        when(clipTagGapRepository.selectFailedGapDetails(List.of(11L))).thenReturn(List.of(failedRow(11L, 1L)));
        when(taggerRepository.selectByIds(List.of(1L))).thenReturn(List.of(onlineTagger(1L)));
        when(clipTagStatusRepository.resetFailCountGuarded("clip-11", 1L)).thenReturn(0);
        when(clipTagStatusRepository.selectByClipNoAndTaggerId("clip-11", 1L))
                .thenReturn(new TaggerClipTagStatusDO());

        ServiceException ex = assertThrows(ServiceException.class,
                () -> service.retryFailedGaps(List.of(11L)));

        assertEquals(TaggerErrorCodes.FAILED_GAP_NOT_STRANDED, ex.getCode());
        verify(backfillTaskService, never()).createAndDispatchManualRetryTask(any(), anyString());
        verify(auditService, never()).record(anyString(), anyString(), anyString(), any());
    }

    @Test
    void retryFailedGaps_版本落后行直接删除_其余照常重试() {
        when(auditService.currentOperator()).thenReturn("alice");
        TaggerDO tagger = onlineTagger(1L);
        tagger.setVersionNo("v2.0");
        TaggerFailedGapRowDO currentRow = failedRow(12L, 1L);
        currentRow.setTargetVersion("v2.0");
        when(clipTagGapRepository.selectFailedGapDetails(List.of(11L, 12L)))
                .thenReturn(List.of(failedRow(11L, 1L), currentRow));
        when(taggerRepository.selectByIds(List.of(1L))).thenReturn(List.of(tagger));
        when(clipTagGapRepository.deleteStrandedById(11L)).thenReturn(1);
        when(clipTagStatusRepository.resetFailCountGuarded("clip-12", 1L)).thenReturn(1);
        when(backfillTaskService.createAndDispatchManualRetryTask(any(), eq("alice"))).thenReturn(100L);

        Long taskId = service.retryFailedGaps(List.of(11L, 12L));

        assertEquals(100L, taskId);
        // 版本落后行（v1.0 < v2.0）按调度轮口径删行并审计，不参与清零与发起
        verify(clipTagGapRepository).deleteStrandedById(11L);
        verify(clipTagGapRepository, never()).deleteStrandedById(12L);
        verify(clipTagStatusRepository, never()).resetFailCountGuarded("clip-11", 1L);
        verify(clipTagStatusRepository).resetFailCountGuarded("clip-12", 1L);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<com.deepway.adc.datamini.dal.dataobject.TaggerClipTagGapDO>> captor =
                ArgumentCaptor.forClass(List.class);
        verify(backfillTaskService).createAndDispatchManualRetryTask(captor.capture(), eq("alice"));
        assertEquals(List.of(12L), captor.getValue().stream()
                .map(com.deepway.adc.datamini.dal.dataobject.TaggerClipTagGapDO::getId)
                .collect(java.util.stream.Collectors.toList()));
        verify(auditService).record(eq(TaggerFailedGapService.ACTION_FAILED_GAP_DELETE),
                eq(TaggerFailedGapService.TARGET_TAGGER_FAILED_GAP), eq("11"), any());
        verify(auditService).record(eq(TaggerFailedGapService.ACTION_FAILED_GAP_RETRY),
                eq(TaggerFailedGapService.TARGET_TAGGER_FAILED_GAP), eq("12"), any());
    }

    @Test
    void retryFailedGaps_版本数值相等但字符串不同_删行且全部落后不建任务() {
        when(auditService.currentOperator()).thenReturn("alice");
        TaggerFailedGapRowDO row = failedRow(11L, 1L);
        row.setTargetVersion("1.0");
        when(clipTagGapRepository.selectFailedGapDetails(List.of(11L))).thenReturn(List.of(row));
        when(taggerRepository.selectByIds(List.of(1L))).thenReturn(List.of(onlineTagger(1L)));
        when(clipTagGapRepository.deleteStrandedById(11L)).thenReturn(1);

        Long taskId = service.retryFailedGaps(List.of(11L));

        assertNull(taskId);
        verify(clipTagGapRepository).deleteStrandedById(11L);
        verify(clipTagStatusRepository, never()).resetFailCountGuarded(anyString(), anyLong());
        verify(backfillTaskService, never()).createAndDispatchManualRetryTask(any(), anyString());
        verify(auditService).record(eq(TaggerFailedGapService.ACTION_FAILED_GAP_DELETE),
                eq(TaggerFailedGapService.TARGET_TAGGER_FAILED_GAP), eq("11"), any());
    }

    @Test
    void retryFailedGaps_版本高于ACTIVE拒绝() {
        TaggerFailedGapRowDO row = failedRow(11L, 1L);
        row.setTargetVersion("v9.0");
        when(clipTagGapRepository.selectFailedGapDetails(List.of(11L))).thenReturn(List.of(row));
        when(taggerRepository.selectByIds(List.of(1L))).thenReturn(List.of(onlineTagger(1L)));

        ServiceException ex = assertThrows(ServiceException.class,
                () -> service.retryFailedGaps(List.of(11L)));

        assertEquals(TaggerErrorCodes.FAILED_GAP_VERSION_INVALID, ex.getCode());
        verify(clipTagGapRepository, never()).deleteStrandedById(anyLong());
        verify(clipTagStatusRepository, never()).resetFailCountGuarded(anyString(), anyLong());
        verify(backfillTaskService, never()).createAndDispatchManualRetryTask(any(), anyString());
    }

    @Test
    void retryFailedGaps_版本落后行非滞留中止() {
        TaggerDO tagger = onlineTagger(1L);
        tagger.setVersionNo("v2.0");
        when(clipTagGapRepository.selectFailedGapDetails(List.of(11L))).thenReturn(List.of(failedRow(11L, 1L)));
        when(taggerRepository.selectByIds(List.of(1L))).thenReturn(List.of(tagger));
        when(clipTagGapRepository.deleteStrandedById(11L)).thenReturn(0);

        ServiceException ex = assertThrows(ServiceException.class,
                () -> service.retryFailedGaps(List.of(11L)));

        assertEquals(TaggerErrorCodes.FAILED_GAP_NOT_STRANDED, ex.getCode());
        verify(clipTagStatusRepository, never()).resetFailCountGuarded(anyString(), anyLong());
        verify(backfillTaskService, never()).createAndDispatchManualRetryTask(any(), anyString());
        verify(auditService, never()).record(anyString(), anyString(), anyString(), any());
    }

    @Test
    void retryFailedGaps_无status行_照常发起() {
        when(auditService.currentOperator()).thenReturn("alice");
        when(clipTagGapRepository.selectFailedGapDetails(List.of(11L))).thenReturn(List.of(failedRow(11L, 1L)));
        when(taggerRepository.selectByIds(List.of(1L))).thenReturn(List.of(onlineTagger(1L)));
        when(clipTagStatusRepository.resetFailCountGuarded("clip-11", 1L)).thenReturn(0);
        when(clipTagStatusRepository.selectByClipNoAndTaggerId("clip-11", 1L)).thenReturn(null);
        when(backfillTaskService.createAndDispatchManualRetryTask(any(), eq("alice"))).thenReturn(100L);

        Long taskId = service.retryFailedGaps(List.of(11L));

        assertEquals(100L, taskId);
        verify(backfillTaskService).createAndDispatchManualRetryTask(any(), eq("alice"));
    }

    @Test
    void retryFailedGaps_tagger未上线抛异常_不清零() {
        when(clipTagGapRepository.selectFailedGapDetails(List.of(11L))).thenReturn(List.of(failedRow(11L, 1L)));
        TaggerDO tagger = onlineTagger(1L);
        tagger.setStatus("OFFLINE");
        when(taggerRepository.selectByIds(List.of(1L))).thenReturn(List.of(tagger));

        ServiceException ex = assertThrows(ServiceException.class,
                () -> service.retryFailedGaps(List.of(11L)));

        assertEquals(TaggerErrorCodes.TAGGER_STATE_INVALID, ex.getCode());
        verify(clipTagStatusRepository, never()).resetFailCountGuarded(anyString(), anyLong());
        verify(backfillTaskService, never()).createAndDispatchManualRetryTask(any(), anyString());
    }

    @Test
    void retryFailedGaps_tagger不存在抛异常() {
        when(clipTagGapRepository.selectFailedGapDetails(List.of(11L))).thenReturn(List.of(failedRow(11L, 1L)));
        when(taggerRepository.selectByIds(List.of(1L))).thenReturn(List.of());

        ServiceException ex = assertThrows(ServiceException.class,
                () -> service.retryFailedGaps(List.of(11L)));

        assertEquals(TaggerErrorCodes.TAGGER_NOT_FOUND, ex.getCode());
    }

    // ============ 辅助 ============

    private static TaggerFailedGapRowDO failedRow(Long id) {
        return failedRow(id, 1L);
    }

    private static TaggerFailedGapRowDO failedRow(Long id, Long taggerId) {
        TaggerFailedGapRowDO row = new TaggerFailedGapRowDO();
        row.setId(id);
        row.setClipNo("clip-" + id);
        row.setTaggerId(taggerId);
        row.setGapType("FAILED");
        row.setTargetVersion("v1.0");
        row.setFailCount(3);
        row.setAttemptStatus("FAILED");
        row.setAttemptErrorCode("TIMEOUT");
        return row;
    }

    private static TaggerDO onlineTagger(Long id) {
        TaggerDO tagger = new TaggerDO();
        tagger.setId(id);
        tagger.setTaggerCode("tagger-" + id);
        tagger.setStatus(TaggerStatusEnum.ONLINE.name());
        tagger.setPipelineId("pipe-1");
        tagger.setVersionNo("v1.0");
        return tagger;
    }
}
