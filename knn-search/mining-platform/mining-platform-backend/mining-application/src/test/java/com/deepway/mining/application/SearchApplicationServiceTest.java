package com.deepway.mining.application;

import com.deepway.mining.application.Ports.*;
import com.deepway.mining.application.SearchApplicationService.*;
import com.deepway.mining.common.ApiTypes.PageResult;
import com.deepway.mining.domain.MiningDomain.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatExceptionOfType;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class SearchApplicationServiceTest {
    private MetadataRepository repo;
    private VectorEnginePort selectDbEngine;
    private EmbeddingClientPort qwenClient;
    private RerankerClientPort rerankerClient;
    private MediaStoragePort mediaStorage;
    private SearchApplicationService service;

    private final VectorDatasourceConfig ds = new VectorDatasourceConfig(
            1L, "selectdb-main", "SelectDB", EngineType.SELECTDB, "127.0.0.1", 9030,
            "test", "root", null, "{}", "", true, "HEALTHY", "", null, null, null
    );
    private final EmbeddingModelConfig qwen = new EmbeddingModelConfig(
            10L, "qwen3-vl-8b", "Qwen3 VL 8B", EmbeddingProviderType.QWEN3_VL_HTTP,
            "http://mock/qwen3", "qwen3-vl-embedding-8b", null, "MULTIMODAL", 1024, true,
            "text instr", "img instr", 30000, "{}", "", true, null, null
    );
    private final RetrievalIndexConfig idx = new RetrievalIndexConfig(
            100L, "front-wide-qwen", "前广 Qwen3", 1L, "dwd_mining_clip_frame_di",
            "qwen3-vl-emb-8b-1024d", 10L, null, null, "{}", "", true, null, null
    );
    private final RerankerModelConfig reranker = new RerankerModelConfig(
            20L, "qwen-reranker", "Qwen3 VL Reranker", RerankerProviderType.QWEN3_VL_RERANKER,
            "http://mock/rerank", "qwen3-vl-reranker-2b", null, RerankerInputMode.TEXT_ONLY,
            30000, "{}", "", true, null, null
    );

    @BeforeEach
    void setUp() {
        repo = mock(MetadataRepository.class);
        selectDbEngine = mock(VectorEnginePort.class);
        qwenClient = mock(EmbeddingClientPort.class);
        rerankerClient = mock(RerankerClientPort.class);
        mediaStorage = mock(MediaStoragePort.class);

        when(selectDbEngine.engineType()).thenReturn(EngineType.SELECTDB);
        when(qwenClient.providerType()).thenReturn(EmbeddingProviderType.QWEN3_VL_HTTP);

        when(repo.findIndexByCode("front-wide-qwen")).thenReturn(Optional.of(idx));
        when(repo.findDatasourceById(1L)).thenReturn(Optional.of(ds));
        when(repo.findEmbeddingModelById(10L)).thenReturn(Optional.of(qwen));
        when(repo.findRerankerModelById(20L)).thenReturn(Optional.of(reranker));

        service = new SearchApplicationService(
                repo,
                new VectorEngineRegistry(List.of(selectDbEngine)),
                new EmbeddingClientRegistry(List.of(qwenClient)),
                rerankerClient,
                mediaStorage,
                new ObjectMapper(),
                4, 500, 30, false, "", ""
        );
    }

    private static FrameDocument doc(String id) {
        return new FrameDocument(id, "2026-12-04 19:08:55.000", "clip1", "front_wide", id, 0,
                "bos", "bos://b/k/" + id + ".jpg", "E2521", "shanghai", null, 60.0, false, false,
                "qwen3-vl-emb-8b-1024d", List.of("施工"), "雨夜施工锥桶 " + id, Map.of("weather", "rain"),
                "2026-12-04 19:08:00.000", "2026-12-04 19:08:30.000");
    }

    @Test
    void textSearchReusesSingleEmbeddingForSharedModelAndAppliesRerank() {
        when(qwenClient.embed(eq(qwen), any())).thenReturn(new EmbeddingResult(List.of(0.6f, 0.8f), 2, 12));
        when(selectDbEngine.searchDenseVector(eq(ds), eq(idx), any(), eq(SearchChannel.IMAGE_VEC), eq("image_vec"), any(), any(), anyInt()))
                .thenReturn(List.of(
                        new ChannelHit(SearchChannel.IMAGE_VEC, 1, 0.91, doc("f1")),
                        new ChannelHit(SearchChannel.IMAGE_VEC, 2, 0.84, doc("f2"))
                ));
        when(selectDbEngine.searchDenseVector(eq(ds), eq(idx), any(), eq(SearchChannel.TEXT_VEC), eq("text_vec"), any(), any(), anyInt()))
                .thenReturn(List.of(
                        new ChannelHit(SearchChannel.TEXT_VEC, 1, 0.88, doc("f1")),
                        new ChannelHit(SearchChannel.TEXT_VEC, 2, 0.85, doc("f2"))
                ));
        when(selectDbEngine.searchFulltext(eq(ds), eq(idx), any(), any(), eq("雨夜施工锥桶"), any(), any(), anyInt()))
                .thenReturn(List.of(
                        new ChannelHit(SearchChannel.FULLTEXT_BM25, 1, 14.0, doc("f1")),
                        new ChannelHit(SearchChannel.FULLTEXT_BM25, 2, 11.0, doc("f2"))
                ));
        when(rerankerClient.rerank(eq(reranker), eq("雨夜施工锥桶"), any()))
                .thenReturn(List.of(
                        new RerankScore("f2", 0.98),
                        new RerankScore("f1", 0.65)
                ));

        StrategyOverride override = new StrategyOverride(
                true, true, true, "caption_zh", FulltextMatchMode.MATCH_ANY, 50,
                FusionMethod.WEIGHTED_RRF, 60, 0.5, 0.3, 0.2,
                true, 20L, 10, true
        );
        SearchResponse resp = service.searchByText(new TextSearchRequest(
                "front-wide-qwen", null, override, "雨夜施工锥桶", null, null, 10
        ));

        // 图像与文本共用同一多模态模型 -> embed 只调用一次
        verify(qwenClient, times(1)).embed(eq(qwen), any());
        assertThat(resp.items()).hasSize(2);
        // 精排将 f2 提升到第 1 位，rankDelta 为正数
        assertThat(resp.items().get(0).docKey()).isEqualTo("f2");
        assertThat(resp.items().get(0).rerankScore()).isEqualTo(0.98);
        assertThat(resp.items().get(0).rankDelta()).isGreaterThan(0);
    }

    @Test
    void rerankerFailOpenFallsBackGracefullyWithWarning() {
        when(qwenClient.embed(eq(qwen), any())).thenReturn(new EmbeddingResult(List.of(1.0f), 1, 5));
        when(selectDbEngine.searchDenseVector(any(), any(), any(), eq(SearchChannel.IMAGE_VEC), any(), any(), any(), anyInt()))
                .thenReturn(List.of(new ChannelHit(SearchChannel.IMAGE_VEC, 1, 0.9, doc("f1"))));
        when(rerankerClient.rerank(any(), any(), any()))
                .thenThrow(new DomainException("RERANKER_API_ERROR", "timeout"));

        StrategyOverride override = new StrategyOverride(
                true, false, false, "caption_zh", FulltextMatchMode.MATCH_ANY, 20,
                FusionMethod.WEIGHTED_RRF, 60, 1.0, 0.0, 0.0,
                true, 20L, 10, true
        );
        SearchResponse resp = service.searchByText(new TextSearchRequest(
                "front-wide-qwen", null, override, "锥桶", null, null, 10
        ));

        assertThat(resp.items()).hasSize(1);
        assertThat(resp.items().get(0).docKey()).isEqualTo("f1");
        assertThat(resp.warnings()).anyMatch(w -> w.contains("降级"));
    }

    @Test
    void compareReturnsSideBySideResultsAndOverlapMetrics() {
        when(qwenClient.embed(eq(qwen), any())).thenReturn(new EmbeddingResult(List.of(1.0f), 1, 5));
        when(selectDbEngine.searchDenseVector(any(), any(), any(), eq(SearchChannel.IMAGE_VEC), any(), any(), any(), anyInt()))
                .thenReturn(List.of(
                        new ChannelHit(SearchChannel.IMAGE_VEC, 1, 0.9, doc("f1")),
                        new ChannelHit(SearchChannel.IMAGE_VEC, 2, 0.8, doc("f2"))
                ));
        when(selectDbEngine.searchFulltext(any(), any(), any(), any(), any(), any(), any(), anyInt()))
                .thenReturn(List.of(
                        new ChannelHit(SearchChannel.FULLTEXT_BM25, 1, 10.0, doc("f2")),
                        new ChannelHit(SearchChannel.FULLTEXT_BM25, 2, 8.0, doc("f3"))
                ));

        CompareResponse cmp = service.compare(new CompareRequest(
                "TEXT_TO_IMAGE", "施工锥桶", null, null, null, null, 10,
                List.of(
                        new CompareVariant("方案 A：纯图向量", "front-wide-qwen", null,
                                new StrategyOverride(true, false, false, null, null, 10, FusionMethod.WEIGHTED_RRF, 60, 1.0, 0.0, 0.0, false, null, 10, true), null),
                        new CompareVariant("方案 B：纯分词", "front-wide-qwen", null,
                                new StrategyOverride(false, false, true, "caption_zh", FulltextMatchMode.MATCH_ANY, 10, FusionMethod.WEIGHTED_RRF, 60, 0.0, 0.0, 1.0, false, null, 10, true), null)
                )
        ));

        assertThat(cmp.variants()).hasSize(2);
        assertThat(cmp.overlaps()).hasSize(1);
        assertThat(cmp.overlaps().get(0).overlap().intersectionCount()).isEqualTo(1);
        assertThat(cmp.overlaps().get(0).overlap().overlapRatio()).isEqualTo(0.5);
    }

    @Test
    void clipSearchFusesTextVecAndBm25AndHydratesFrames() {
        RetrievalIndexConfig clipIdx = stubClipIndex();

        ClipSearchResponse resp = service.searchClips(new ClipSearchRequest(
                "front-wide-clip-qwen", null, null, null, "左前加塞", null, null, 10, null
        ));

        verify(selectDbEngine, never()).searchDenseVector(any(), any(), any(), eq(SearchChannel.IMAGE_VEC), any(), any(), any(), anyInt());
        assertThat(resp.items()).hasSize(2);
        assertThat(resp.items().get(0).docKey()).isEqualTo("clip1|front_wide");
        assertThat(resp.items().get(0).clip().clipStartTs()).isEqualTo("2026-12-04 19:08:55.000");
        assertThat(resp.items().get(0).clip().clipEndTs()).isEqualTo("2026-12-04 19:09:25.000");
        assertThat(resp.items().get(0).frames()).hasSize(2);
        assertThat(resp.items().get(0).channelScores()).containsKeys(SearchChannel.TEXT_VEC, SearchChannel.FULLTEXT_BM25);
        assertThat(resp.channelRecallCounts().get(SearchChannel.TEXT_VEC)).isEqualTo(2);
        assertThat(resp.channelRecallCounts().get(SearchChannel.FULLTEXT_BM25)).isEqualTo(1);
    }

    @Test
    void clipSearchPushesClipTimeWindowIntoRecallFilter() {
        stubClipIndex();
        ScalarFilter window = new ScalarFilter(
                null, null, null, null, null, null, null, null, null, null, null, null,
                null, null, null, Map.of(),
                "2026-08-08 00:00:00.000", "2026-08-08 23:59:59.999"
        );

        service.searchClips(new ClipSearchRequest(
                "front-wide-clip-qwen", null, null, null, "左前加塞", null, window, 10, null
        ));

        ArgumentCaptor<ScalarFilter> captor = ArgumentCaptor.forClass(ScalarFilter.class);
        verify(selectDbEngine).searchDenseVector(eq(ds), any(), any(), eq(SearchChannel.TEXT_VEC),
                eq("text_vec"), any(), captor.capture(), anyInt());
        assertThat(captor.getValue().clipStartTime()).isEqualTo("2026-08-08 00:00:00.000");
        assertThat(captor.getValue().clipEndTime()).isEqualTo("2026-08-08 23:59:59.999");
        // 片段起始时间窗不得改写帧时间过滤列
        assertThat(captor.getValue().startTime()).isNull();
        assertThat(captor.getValue().endTime()).isNull();
    }

    @Test
    void clipSearchPersistsHistoryUnderCallerUserId() {
        stubClipIndex();
        SearchApplicationService historyService = new SearchApplicationService(
                repo,
                new VectorEngineRegistry(List.of(selectDbEngine)),
                new EmbeddingClientRegistry(List.of(qwenClient)),
                rerankerClient,
                mediaStorage,
                new ObjectMapper(),
                4, 500, 30, true, "", ""
        );

        historyService.searchClips(new ClipSearchRequest(
                "front-wide-clip-qwen", null, null, null, "左前加塞", null, null, 10, "wyang"
        ));

        ArgumentCaptor<SearchHistoryRecord> captor = ArgumentCaptor.forClass(SearchHistoryRecord.class);
        verify(repo).insertHistory(captor.capture());
        assertThat(captor.getValue().userId()).isEqualTo("wyang");
        assertThat(captor.getValue().searchType()).isEqualTo("TEXT_TO_CLIP");
    }

    @Test
    void publicTextSearchRecordsHistoryUnderAuthenticatedUser() {
        when(qwenClient.embed(eq(qwen), any())).thenReturn(new EmbeddingResult(List.of(1.0f), 1, 5));
        when(selectDbEngine.searchDenseVector(any(), any(), any(), eq(SearchChannel.IMAGE_VEC), any(), any(), any(), anyInt()))
                .thenReturn(List.of(new ChannelHit(SearchChannel.IMAGE_VEC, 1, 0.9, doc("f1"))));
        SearchApplicationService historyService = new SearchApplicationService(
                repo,
                new VectorEngineRegistry(List.of(selectDbEngine)),
                new EmbeddingClientRegistry(List.of(qwenClient)),
                rerankerClient,
                mediaStorage,
                new ObjectMapper(),
                4, 500, 30, true, "", ""
        );
        StrategyOverride imageOnly = new StrategyOverride(
                true, false, false, null, null, 20, FusionMethod.WEIGHTED_RRF, 60,
                1.0, 0.0, 0.0, false, null, 10, true
        );

        historyService.searchByText(new TextSearchRequest(
                "front-wide-qwen", null, imageOnly, "锥桶", null, null, 10), "1001");

        ArgumentCaptor<SearchHistoryRecord> captor = ArgumentCaptor.forClass(SearchHistoryRecord.class);
        verify(repo).insertHistory(captor.capture());
        assertThat(captor.getValue().userId()).isEqualTo("1001");
        assertThat(captor.getValue().searchType()).isEqualTo("TEXT_TO_IMAGE");
    }

    @Test
    void publicImageSearchRecordsHistoryUnderAuthenticatedUser() {
        when(qwenClient.embed(eq(qwen), any())).thenReturn(new EmbeddingResult(List.of(1.0f), 1, 5));
        when(selectDbEngine.searchDenseVector(any(), any(), any(), eq(SearchChannel.IMAGE_VEC), any(), any(), any(), anyInt()))
                .thenReturn(List.of(new ChannelHit(SearchChannel.IMAGE_VEC, 1, 0.9, doc("f1"))));
        SearchApplicationService historyService = new SearchApplicationService(
                repo,
                new VectorEngineRegistry(List.of(selectDbEngine)),
                new EmbeddingClientRegistry(List.of(qwenClient)),
                rerankerClient,
                mediaStorage,
                new ObjectMapper(),
                4, 500, 30, true, "", ""
        );

        historyService.searchByImage(new ImageSearchRequest(
                "front-wide-qwen", "data:image/jpeg;base64,AAAA", null, null, null, null, null, 10), "1001");

        ArgumentCaptor<SearchHistoryRecord> captor = ArgumentCaptor.forClass(SearchHistoryRecord.class);
        verify(repo).insertHistory(captor.capture());
        assertThat(captor.getValue().userId()).isEqualTo("1001");
        assertThat(captor.getValue().searchType()).isEqualTo("IMAGE_TO_IMAGE");
    }

    @Test
    void localHistoryQueryKeepsSeeingAllUsers() {
        when(repo.countHistory(null)).thenReturn(0L);
        when(repo.listHistory(0, 20, null)).thenReturn(List.of());
        assertThat(service.listHistory(1, 20, null).records()).isEmpty();
        verify(repo).listHistory(0, 20, null);

        when(repo.countHistory("wyang")).thenReturn(1L);
        when(repo.listHistory(0, 20, "wyang"))
                .thenReturn(List.of(new SearchHistoryRecord(1L, "wyang", "TEXT_TO_CLIP", "i", "", "{}", "q", "", "{}", 1, 5L, "{}", null)));
        PageResult<SearchHistoryRecord> page = service.listHistory(1, 20, "wyang");
        assertThat(page.total()).isEqualTo(1L);
        assertThat(page.records().get(0).userId()).isEqualTo("wyang");
        verify(repo).listHistory(0, 20, "wyang");
    }

    @Test
    void clipSearchClipsReturnedItemsToMaxTopK() {
        stubClipIndex();
        List<ChannelHit> hits = new ArrayList<>();
        for (int i = 1; i <= 12; i++) {
            hits.add(new ChannelHit(SearchChannel.TEXT_VEC, i, 0.9 - i * 0.01,
                    new FrameDocument("clip" + i + "|front_wide", "2026-12-04 19:08:55.000", "clip" + i,
                            "front_wide", null, null, "bos", "bos://b/k/c" + i + ".jpg", "E2521", "shanghai",
                            null, 40.0, false, false, "qwen3-vl-emb-8b-1024d", List.of(), "描述" + i,
                            Map.of(), "2026-12-04 19:08:55.000", "2026-12-04 19:09:25.000")));
        }
        when(selectDbEngine.searchDenseVector(eq(ds), any(), any(), eq(SearchChannel.TEXT_VEC),
                eq("text_vec"), any(), any(), anyInt())).thenReturn(hits);

        SearchApplicationService capped = new SearchApplicationService(
                repo,
                new VectorEngineRegistry(List.of(selectDbEngine)),
                new EmbeddingClientRegistry(List.of(qwenClient)),
                rerankerClient,
                mediaStorage,
                new ObjectMapper(),
                4, 10, 30, false, "", ""
        );

        ClipSearchResponse resp = capped.searchClips(new ClipSearchRequest(
                "front-wide-clip-qwen", null, null, null, "左前加塞", null, null, 50, null
        ));

        assertThat(resp.items()).hasSize(10);
    }

    @Test
    void textSearchFallsBackToConfiguredDefaultIndexWhenIndexCodeOmitted() {
        when(qwenClient.embed(eq(qwen), any())).thenReturn(new EmbeddingResult(List.of(1.0f), 1, 5));
        when(selectDbEngine.searchDenseVector(any(), any(), any(), eq(SearchChannel.IMAGE_VEC), any(), any(), any(), anyInt()))
                .thenReturn(List.of(new ChannelHit(SearchChannel.IMAGE_VEC, 1, 0.9, doc("f1"))));
        SearchApplicationService withDefaults = serviceWithDefaultIndices("front-wide-clip-qwen", "front-wide-qwen");

        SearchResponse resp = withDefaults.searchByText(new TextSearchRequest(
                null, null, null, "锥桶", null, null, 10));

        // 文搜图/图搜图缺省回落帧索引（默认策略三路：未 stub 的通道自然为空命中）
        verify(repo).findIndexByCode("front-wide-qwen");
        assertThat(resp.indexCode()).isEqualTo("front-wide-qwen");
        assertThat(resp.items()).hasSize(1);
    }

    @Test
    void imageSearchFallsBackToConfiguredDefaultIndexWhenIndexCodeOmitted() {
        when(qwenClient.embed(eq(qwen), any())).thenReturn(new EmbeddingResult(List.of(1.0f), 1, 5));
        when(selectDbEngine.searchDenseVector(any(), any(), any(), eq(SearchChannel.IMAGE_VEC), any(), any(), any(), anyInt()))
                .thenReturn(List.of(new ChannelHit(SearchChannel.IMAGE_VEC, 1, 0.9, doc("f1"))));
        SearchApplicationService withDefaults = serviceWithDefaultIndices("front-wide-clip-qwen", "front-wide-qwen");

        SearchResponse resp = withDefaults.searchByImage(new ImageSearchRequest(
                "", "data:image/jpeg;base64,AAAA", null, null, null, null, null, 10));

        assertThat(resp.indexCode()).isEqualTo("front-wide-qwen");
    }

    @Test
    void clipSearchFallsBackToConfiguredDefaultIndices() {
        stubClipIndex();
        SearchApplicationService withDefaults = serviceWithDefaultIndices("front-wide-clip-qwen", "front-wide-qwen");

        ClipSearchResponse resp = withDefaults.searchClips(new ClipSearchRequest(
                null, null, null, null, "左前加塞", null, null, 5, "1001"));

        assertThat(resp.indexCode()).isEqualTo("front-wide-clip-qwen");
        // 帧补齐索引同样走配置默认，不再依赖方法内写死的 preferred 编码
        verify(repo).findIndexByCode("front-wide-qwen");
        assertThat(resp.items().get(0).frames()).hasSize(2);
    }

    @Test
    void explicitIndexCodeWinsOverConfiguredDefault() {
        when(qwenClient.embed(eq(qwen), any())).thenReturn(new EmbeddingResult(List.of(1.0f), 1, 5));
        when(selectDbEngine.searchDenseVector(any(), any(), any(), eq(SearchChannel.IMAGE_VEC), any(), any(), any(), anyInt()))
                .thenReturn(List.of(new ChannelHit(SearchChannel.IMAGE_VEC, 1, 0.9, doc("f1"))));
        SearchApplicationService withDefaults = serviceWithDefaultIndices("no-such-clip", "no-such-frame");

        SearchResponse resp = withDefaults.searchByText(new TextSearchRequest(
                "front-wide-qwen", null, null, "锥桶", null, null, 10));

        assertThat(resp.indexCode()).isEqualTo("front-wide-qwen");
        verify(repo, never()).findIndexByCode("no-such-frame");
    }

    @Test
    void missingIndexCodeWithoutConfiguredDefaultIsRejectedClearly() {
        assertThatExceptionOfType(DomainException.class)
                .isThrownBy(() -> service.searchByText(new TextSearchRequest(
                        null, null, null, "锥桶", null, null, 10)))
                .withMessageContaining("未配置默认检索索引");
        assertThatExceptionOfType(DomainException.class)
                .isThrownBy(() -> service.searchClips(new ClipSearchRequest(
                        null, null, null, null, "左前加塞", null, null, 5, null)))
                .withMessageContaining("未配置默认检索索引");
    }

    private SearchApplicationService serviceWithDefaultIndices(String clipCode, String frameCode) {
        return new SearchApplicationService(
                repo,
                new VectorEngineRegistry(List.of(selectDbEngine)),
                new EmbeddingClientRegistry(List.of(qwenClient)),
                rerankerClient,
                mediaStorage,
                new ObjectMapper(),
                4, 500, 30, false, clipCode, frameCode
        );
    }

    private RetrievalIndexConfig stubClipIndex() {
        RetrievalIndexConfig clipIdx = new RetrievalIndexConfig(
                101L, "front-wide-clip-qwen", "前广 Clip 行为", 1L, "dwd_mining_clip_di",
                "qwen3-vl-emb-8b-1024d", 10L, 10L, null,
                "{\"frameTsField\":\"clip_start_ts\",\"frameIdField\":\"\",\"frameOffsetMsField\":\"\",\"frameUriField\":\"cover_frame_uri\",\"imageVecField\":\"\",\"textVecField\":\"text_vec\",\"captionZhField\":\"caption_zh\",\"tagsTextField\":\"tags_text\"}",
                "", true, null, null
        );
        when(repo.findIndexByCode("front-wide-clip-qwen")).thenReturn(Optional.of(clipIdx));
        when(repo.listIndexes()).thenReturn(List.of(idx, clipIdx));
        when(qwenClient.embed(eq(qwen), any())).thenReturn(new EmbeddingResult(List.of(0.6f, 0.8f), 2, 10));

        FrameDocument clip1 = new FrameDocument("clip1|front_wide", "2026-12-04 19:08:55.000", "clip1", "front_wide", null, null,
                "bos", "bos://b/k/cover1.jpg", "E2521", "shanghai", null, 40.0, false, false,
                "qwen3-vl-emb-8b-1024d", List.of("左前加塞", "跟车"), "左侧轿车向右变道切入自车正前方。", Map.of("ego_behavior", "跟车"),
                "2026-12-04 19:08:55.000", "2026-12-04 19:09:25.000");
        FrameDocument clip2 = new FrameDocument("clip2|front_wide", "2026-12-04 18:31:11.000", "clip2", "front_wide", null, null,
                "bos", "bos://b/k/cover2.jpg", "E2521", "shanghai", null, 20.0, false, false,
                "qwen3-vl-emb-8b-1024d", List.of("收费站通行"), "自车低速跟车通过收费站。", Map.of("ego_behavior", "收费站通行"),
                "2026-12-04 18:31:11.000", "2026-12-04 18:31:41.000");

        when(selectDbEngine.searchDenseVector(eq(ds), eq(clipIdx), any(), eq(SearchChannel.TEXT_VEC), eq("text_vec"), any(), any(), anyInt()))
                .thenReturn(List.of(
                        new ChannelHit(SearchChannel.TEXT_VEC, 1, 0.89, clip1),
                        new ChannelHit(SearchChannel.TEXT_VEC, 2, 0.72, clip2)
                ));
        when(selectDbEngine.searchFulltext(eq(ds), eq(clipIdx), any(), any(), eq("左前加塞"), any(), any(), anyInt()))
                .thenReturn(List.of(
                        new ChannelHit(SearchChannel.FULLTEXT_BM25, 1, 12.5, clip1)
                ));
        when(selectDbEngine.fetchFramesByClips(eq(ds), eq("dwd_mining_clip_frame_di"), any(), anyList()))
                .thenReturn(Map.of(
                        "clip1|front_wide", List.of(doc("f1"), doc("f2")),
                        "clip2|front_wide", List.of(doc("f3"))
                ));
        return clipIdx;
    }
}
