package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.controller.vo.clip.ClipRespVO;
import com.deepway.adc.datamini.controller.vo.clip.DatasetRefReqVO;
import com.deepway.adc.datamini.dal.dataobject.ClipDO;
import com.deepway.adc.datamini.dal.dataobject.DatasetPreheatStatusDO;
import com.deepway.adc.datamini.dal.dataobject.TagStatResponseDO;
import com.deepway.adc.datamini.enums.ClipQuerySourceEnum;
import com.deepway.adc.datamini.repository.ClipRepository;
import com.deepway.adc.datamini.repository.selectdb.ClipSelectdbRepository;
import com.deepway.adc.datamini.repository.selectdb.TagStatRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Field;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * ClipDetailFetcher 数据集预热状态回填测试：
 * dataset 非空时按 (datasetId, versionId) + clipNo 回填 preheatStatus / gtPreheatStatus（JSON 结构化），
 * dataset 缺失或解析失败时不回填、不阻断主流程。
 */
class ClipDetailFetcherTest {

    private ClipDetailFetcher fetcher;
    private ClipRepository clipRepository;
    private TagStatRepository tagStatRepository;
    private ClipSelectdbRepository clipSelectdbRepository;
    private TagCategoryPathResolver tagCategoryPathResolver;

    @BeforeEach
    void setUp() throws Exception {
        fetcher = new ClipDetailFetcher();
        clipRepository = mock(ClipRepository.class);
        tagStatRepository = mock(TagStatRepository.class);
        clipSelectdbRepository = mock(ClipSelectdbRepository.class);
        tagCategoryPathResolver = mock(TagCategoryPathResolver.class);
        setField(fetcher, "clipRepository", clipRepository);
        setField(fetcher, "tagStatRepository", tagStatRepository);
        setField(fetcher, "clipSelectdbRepository", clipSelectdbRepository);
        setField(fetcher, "tagCategoryPathResolver", tagCategoryPathResolver);
        setField(fetcher, "pincodeUrlPattern", "https://pingcode.example.com/items/{id}");

        ClipDO clip = new ClipDO();
        clip.setId(1L);
        clip.setClipNo("C1");
        when(clipRepository.selectAndArtifactByClipNos(List.of("C1"))).thenReturn(List.of(clip));
        when(tagStatRepository.selectTagsByClipNos(List.of("C1"))).thenReturn(List.of());
    }

    @Test
    void shouldFillPreheatStatusWhenDatasetProvided() {
        DatasetRefReqVO dataset = new DatasetRefReqVO();
        dataset.setDatasetId(42L);
        dataset.setVersionId(7L);
        when(clipSelectdbRepository.selectPreheatStatusByItemNos(eq(42L), eq(7L), eq(List.of("C1"))))
                .thenReturn(List.of(new DatasetPreheatStatusDO(
                        "C1", "READY", "{\"occ\":{\"status\":\"READY\",\"error\":null}}" )));

        List<ClipRespVO> clips = fetcher.fetchByClipNo(List.of("C1"), dataset);

        assertEquals(1, clips.size());
        ClipRespVO vo = clips.get(0);
        assertEquals("READY", vo.getPreheatStatus());
        assertEquals("READY", vo.getGtPreheatStatus().get("occ").getStatus());
        assertNull(vo.getGtPreheatStatus().get("occ").getError());
        verify(clipSelectdbRepository).selectPreheatStatusByItemNos(42L, 7L, List.of("C1"));
    }

    @Test
    void shouldSkipPreheatFillWhenDatasetMissing() {
        // dataset 为 null：不回填、不查数仓
        List<ClipRespVO> noDataset = fetcher.fetchByClipNo(List.of("C1"), null);
        assertEquals(1, noDataset.size());
        assertNull(noDataset.get(0).getPreheatStatus());
        assertNull(noDataset.get(0).getGtPreheatStatus());

        // datasetId 为 null：同样不回填
        DatasetRefReqVO noId = new DatasetRefReqVO();
        noId.setVersionId(7L);
        List<ClipRespVO> noIdResult = fetcher.fetchByClipNo(List.of("C1"), noId);
        assertEquals(1, noIdResult.size());
        assertNull(noIdResult.get(0).getPreheatStatus());

        verifyNoInteractions(clipSelectdbRepository);
    }

    @Test
    void shouldKeepGtPreheatNullWhenJsonInvalid() {
        DatasetRefReqVO dataset = new DatasetRefReqVO();
        dataset.setDatasetId(42L);
        when(clipSelectdbRepository.selectPreheatStatusByItemNos(eq(42L), any(), eq(List.of("C1"))))
                .thenReturn(List.of(new DatasetPreheatStatusDO(
                        "C1", "FAILED", "not-a-json")));

        List<ClipRespVO> clips = fetcher.fetchByClipNo(List.of("C1"), dataset);

        assertEquals("FAILED", clips.get(0).getPreheatStatus());
        assertNull(clips.get(0).getGtPreheatStatus());
    }

    @Test
    void shouldKeepGtPreheatNullWhenJsonBlank() {
        DatasetRefReqVO dataset = new DatasetRefReqVO();
        dataset.setDatasetId(42L);
        when(clipSelectdbRepository.selectPreheatStatusByItemNos(eq(42L), any(), eq(List.of("C1"))))
                .thenReturn(List.of(new DatasetPreheatStatusDO("C1", "PENDING", "  ")));

        List<ClipRespVO> clips = fetcher.fetchByClipNo(List.of("C1"), dataset);

        assertEquals("PENDING", clips.get(0).getPreheatStatus());
        assertNull(clips.get(0).getGtPreheatStatus());
    }

    @Test
    void shouldSkipTagQueryForDatasetAndExportSource() {
        when(tagStatRepository.selectTagsByClipNos(anyList())).thenReturn(List.of(tagRow()));

        for (ClipQuerySourceEnum source : List.of(ClipQuerySourceEnum.DATASET, ClipQuerySourceEnum.EXPORT)) {
            List<ClipRespVO> clips = fetcher.fetchByClipNo(List.of("C1"), null, source);
            assertEquals(1, clips.size());
            assertTrue(clips.get(0).getTags().isEmpty());
            assertTrue(clips.get(0).getTagDetails().isEmpty());
        }
        verify(tagStatRepository, never()).selectTagsByClipNos(anyList());
    }

    @Test
    void shouldFetchTagInfoForMiningSearchOrAbsentSource() {
        when(tagStatRepository.selectTagsByClipNos(anyList())).thenReturn(List.of(tagRow()));

        List<ClipRespVO> mining = fetcher.fetchByClipNo(List.of("C1"), null, ClipQuerySourceEnum.MINING_SEARCH);
        assertEquals(List.of("v1"), mining.get(0).getTags());
        // tagDetails 暂停回填，恢复后改回 assertEquals(1, mining.get(0).getTagDetails().size())
        assertTrue(mining.get(0).getTagDetails().isEmpty());

        List<ClipRespVO> absent = fetcher.fetchByClipNo(List.of("C1"), null, null);
        assertEquals(List.of("v1"), absent.get(0).getTags());
        // tagDetails 暂停回填，恢复后改回 assertEquals(1, absent.get(0).getTagDetails().size())
        assertTrue(absent.get(0).getTagDetails().isEmpty());
    }

    private static TagStatResponseDO tagRow() {
        TagStatResponseDO row = new TagStatResponseDO();
        row.setClipId("C1");
        row.setTagCode("tag_a");
        row.setTagName("标签A");
        row.setTagValue("v1");
        return row;
    }

    private static void setField(Object target, String name, Object value) throws Exception {
        Field field = target.getClass().getDeclaredField(name);
        field.setAccessible(true);
        field.set(target, value);
    }
}
