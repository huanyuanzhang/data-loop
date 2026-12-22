package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.controller.vo.clip.ClipNoListRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipQueryReqVO;
import com.deepway.adc.datamini.controller.vo.clip.DatasetRefReqVO;
import com.deepway.adc.datamini.controller.vo.clip.MetadataFilterReqVO;
import com.deepway.adc.datamini.controller.vo.clip.PageReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import com.deepway.adc.datamini.service.support.QueryEngine;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Field;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * clipNoList 全量查询 Service 层：数量上限下传引擎（达标由引擎提前终止）、请求条件下传。
 */
class ClipQueryServiceClipNoListTest {

    private static final TimeRangeReqVO COLLECT_TIME =
            new TimeRangeReqVO("2025-01-01T00:00:00Z", "2025-01-31T23:59:59Z", null);

    @Test
    void shouldReturnClipNoListFromEngine() throws Exception {
        QueryEngine queryEngine = mock(QueryEngine.class);
        when(queryEngine.intersectClipNoList(any(), any(), any(), any(), any(), anyInt()))
                .thenReturn(List.of("CLIP_0001", "CLIP_0002"));
        ClipQueryServiceImpl service = serviceWith(queryEngine, 10000);

        ClipNoListRespVO response = service.clipNoList(request());

        assertEquals(List.of("CLIP_0001", "CLIP_0002"), response.getClipNoList());
    }

    @Test
    void shouldPassMaxSizeToEngine() throws Exception {
        QueryEngine queryEngine = mock(QueryEngine.class);
        when(queryEngine.intersectClipNoList(any(), any(), any(), any(), any(), anyInt())).thenReturn(List.of());
        ClipQueryServiceImpl service = serviceWith(queryEngine, 2);

        service.clipNoList(request());

        verify(queryEngine).intersectClipNoList(any(), any(), any(), any(), any(), eq(2));
    }

    @Test
    void shouldPassQueryConditionsToEngine() throws Exception {
        QueryEngine queryEngine = mock(QueryEngine.class);
        when(queryEngine.intersectClipNoList(any(), any(), any(), any(), any(), anyInt())).thenReturn(List.of());
        ClipQueryServiceImpl service = serviceWith(queryEngine, 10000);
        DatasetRefReqVO dataset = new DatasetRefReqVO();
        dataset.setDatasetId(1L);
        dataset.setVersionId(2L);
        MetadataFilterReqVO metadataFilter = new MetadataFilterReqVO();
        metadataFilter.setClipNo("E2520_0038");
        ClipQueryReqVO request = new ClipQueryReqVO(COLLECT_TIME, dataset, metadataFilter, null,
                List.of("AI"), new PageReqVO(1, 20), null, null);

        service.clipNoList(request);

        verify(queryEngine).intersectClipNoList(COLLECT_TIME, dataset, metadataFilter, null, List.of("AI"), 10000);
    }

    private static ClipQueryReqVO request() {
        return new ClipQueryReqVO(COLLECT_TIME, null, null, null, null, new PageReqVO(1, 20), null, null);
    }

    private static ClipQueryServiceImpl serviceWith(QueryEngine queryEngine, int maxSize) throws Exception {
        ClipQueryServiceImpl service = new ClipQueryServiceImpl();
        setField(service, "queryEngine", queryEngine);
        setField(service, "clipNoListMaxSize", maxSize);
        return service;
    }

    private static void setField(Object target, String fieldName, Object fieldValue) throws Exception {
        Field field = target.getClass().getDeclaredField(fieldName);
        field.setAccessible(true);
        field.set(target, fieldValue);
    }
}
