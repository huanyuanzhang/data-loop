package com.deepway.mining.interfaces.rest;

import com.deepway.mining.application.SearchApplicationService;
import com.deepway.mining.application.SearchApplicationService.ClipSearchItem;
import com.deepway.mining.application.SearchApplicationService.ClipSearchRequest;
import com.deepway.mining.application.SearchApplicationService.ClipSearchResponse;
import com.deepway.mining.common.ApiTypes.ApiResponse;
import com.deepway.mining.domain.MiningDomain.DomainException;
import com.deepway.mining.domain.MiningDomain.FrameDocument;
import com.deepway.mining.domain.MiningDomain.ScalarFilter;
import com.deepway.mining.domain.MiningDomain.SearchHistoryRecord;
import com.deepway.mining.domain.MiningDomain.SearchLatencyBreakdown;
import com.deepway.mining.interfaces.rest.InternalSemanticController.RecallRequest;
import com.deepway.mining.interfaces.rest.InternalSemanticController.RecallResponse;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class InternalSemanticControllerTest {

    private SearchApplicationService search;
    private InternalSemanticController controller;

    private static FrameDocument clipDoc(String clipId, String startTs, String endTs) {
        return new FrameDocument(clipId + "|front_wide", startTs, clipId, "front_wide", null, null,
                "bos", "bos://b/cover.jpg", "E2507_2808", "shanghai", null, 40.0, false, false,
                "qwen3-vl-emb-8b-1024d", List.of("施工"), "整段行为描述", Map.of(), startTs, endTs);
    }

    private static FrameDocument frameDoc(String clipId, String frameId) {
        return new FrameDocument(clipId + "|" + frameId, "2026-08-08 12:19:13.500", clipId, "front_wide",
                frameId, 10_500, "bos", "bos://b/" + frameId + ".jpg", "E2507_2808", "shanghai", null,
                30.0, false, false, "qwen3-vl-emb-8b-1024d", List.of(), "帧描述", Map.of(),
                "2026-08-08 12:19:03.000", "2026-08-08 12:19:33.000");
    }

    @BeforeEach
    void setUp() {
        search = mock(SearchApplicationService.class);
        controller = new InternalSemanticController(
                search, "selectdb-front-wide-clip-qwen3", "selectdb-front-wide-qwen3", 500);
    }

    private void stubOneClipHit() {
        ClipSearchItem item = new ClipSearchItem(
                "clip_E2507_2808_20260808121903967|front_wide", 1, 0.0328, 0.0328, null, null,
                clipDoc("clip_E2507_2808_20260808_20260808121903967_20260808121933967",
                        "2026-08-08 12:19:03.967", "2026-08-08 12:19:33.967"),
                Map.of(),
                List.of(frameDoc("clip_E2507_2808_20260808_20260808121903967_20260808121933967", "f1"),
                        frameDoc("clip_E2507_2808_20260808_20260808121903967_20260808121933967", "f2"))
        );
        when(search.searchClips(any())).thenReturn(new ClipSearchResponse(
                "selectdb-front-wide-clip-qwen3", "前广 Clip 行为", "SELECTDB", "qwen3-vl-emb-8b-1024d",
                "bos-front", null, List.of(item), Map.of(),
                new SearchLatencyBreakdown(0, 120, 0, 30, 25, 3, 0, 188), List.of("精排降级")
        ));
    }

    @Test
    void recallRequiresClipStartTime() {
        assertThatThrownBy(() -> controller.recall("wyang",
                new RecallRequest("雨夜施工", null, null, null, null, null, 20)))
                .isInstanceOf(DomainException.class)
                .hasMessageContaining("clipStartTime 必填");
    }

    @Test
    void recallRejectsImageOnlyQuery() {
        assertThatThrownBy(() -> controller.recall("wyang",
                new RecallRequest(null, "data:image/jpeg;base64,AAAA", null, "2026-08-08", null, null, null)))
                .isInstanceOf(DomainException.class)
                .hasMessageContaining("只支持文本查询");
    }

    @Test
    void recallExpandsBareDateToWholeDayClosedWindowAndKeepsLocalWallClock() {
        stubOneClipHit();

        controller.recall("wyang", new RecallRequest(
                "雨夜施工", null, null, "2026-08-08", null,
                "clip_E2507_2808_20260808_20260808121903967_20260808121933967", 20));

        ArgumentCaptor<ClipSearchRequest> captor = ArgumentCaptor.forClass(ClipSearchRequest.class);
        verify(search).searchClips(captor.capture());
        ScalarFilter f = captor.getValue().filter();
        assertThat(f.clipStartTime()).isEqualTo("2026-08-08 00:00:00.000");
        // 只给起始日期时上界留空，表示「该时刻之后」不设限
        assertThat(f.clipEndTime()).isNull();
        // 东八区日历日口径：Z / 偏移不做换算
        assertThat(ClipTimeWindow.normalizeLower("2026-08-08T12:19:03Z")).isEqualTo("2026-08-08 12:19:03.000");
        assertThat(ClipTimeWindow.normalizeUpper("2026-08-08T12:19:03.967+08:00"))
                .isEqualTo("2026-08-08 12:19:03.967");
        assertThat(captor.getValue().filter().clipId())
                .isEqualTo("clip_E2507_2808_20260808_20260808121903967_20260808121933967");
        // 帧时间过滤列不受片段窗口影响
        assertThat(f.startTime()).isNull();
        assertThat(f.endTime()).isNull();
        assertThat(captor.getValue().indexCode()).isEqualTo("selectdb-front-wide-clip-qwen3");
        assertThat(captor.getValue().frameIndexCode()).isEqualTo("selectdb-front-wide-qwen3");
        assertThat(captor.getValue().topK()).isEqualTo(20);
        assertThat(captor.getValue().userId()).isEqualTo("wyang");
    }

    @Test
    void recallSwapsInvertedWindow() {
        stubOneClipHit();

        controller.recall("wyang", new RecallRequest(
                "雨夜施工", null, null, "2026-08-09", "2026-08-01", null, null));

        ArgumentCaptor<ClipSearchRequest> captor = ArgumentCaptor.forClass(ClipSearchRequest.class);
        verify(search).searchClips(captor.capture());
        assertThat(captor.getValue().filter().clipStartTime()).isEqualTo("2026-08-01 00:00:00.000");
        assertThat(captor.getValue().filter().clipEndTime()).isEqualTo("2026-08-09 23:59:59.999");
    }

    @Test
    void recallMapsClipRowsAndHitFrames() throws Exception {
        stubOneClipHit();

        ApiResponse<RecallResponse> out = controller.recall("wyang",
                new RecallRequest("雨夜施工", null, null, "2026-08-08", null, null, null));

        RecallResponse data = out.data();
        assertThat(data.latencyMs()).isEqualTo(188L);
        assertThat(data.warnings()).contains("精排降级");
        assertThat(data.items()).hasSize(1);
        var clip = data.items().get(0);
        assertThat(clip.clipId()).isEqualTo("clip_E2507_2808_20260808_20260808121903967_20260808121933967");
        assertThat(clip.clipStartTime()).isEqualTo("2026-08-08 12:19:03.967");
        assertThat(clip.clipEndTime()).isEqualTo("2026-08-08 12:19:33.967");
        assertThat(clip.score()).isEqualTo(0.0328);
        assertThat(clip.frameCount()).isEqualTo(2);
        assertThat(clip.frames()).hasSize(2);
        assertThat(clip.frames().get(0).frameUri()).startsWith("bos://");
        assertThat(clip.frames().get(0).frameOffsetMs()).isEqualTo(10_500);
        assertThat(clip.frames().get(0).cameraView()).isEqualTo("front_wide");
        assertThat(clip.frames().get(0).captionZh()).isEqualTo("帧描述");
        // 对内契约的出参键名就是 record 分量名：断言线上 JSON 真的换成 frameCount，而不是只改了 Java 字段
        String json = new ObjectMapper().writeValueAsString(data);
        assertThat(json).contains("\"frameCount\":2");
        assertThat(json).doesNotContain("hitFrameCount");
    }

    @Test
    void recallFallsBackToAnonymousWithoutHeader() {
        stubOneClipHit();

        controller.recall(null, new RecallRequest("雨夜施工", null, null, "2026-08-08", null, null, null));

        ArgumentCaptor<ClipSearchRequest> captor = ArgumentCaptor.forClass(ClipSearchRequest.class);
        verify(search).searchClips(captor.capture());
        assertThat(captor.getValue().userId()).isEqualTo("anonymous");
    }

    @Test
    void warnsWhenRequestedTopKExceedsEffectiveCap() {
        stubOneClipHit();

        ApiResponse<RecallResponse> out = controller.recall("wyang",
                new RecallRequest("雨夜施工", null, null, "2026-08-08", null, null, 1000));

        assertThat(out.data().warnings())
                .anyMatch(w -> w.contains("topK=1000") && w.contains("上限 500"));
        // 夹紧由应用服务的 clampTopK 执行，控制器只负责把请求值透传并声明被夹
        ArgumentCaptor<ClipSearchRequest> captor = ArgumentCaptor.forClass(ClipSearchRequest.class);
        verify(search).searchClips(captor.capture());
        assertThat(captor.getValue().topK()).isEqualTo(1000);
    }

    @Test
    void staysQuietWhenTopKWithinCap() {
        stubOneClipHit();

        ApiResponse<RecallResponse> out = controller.recall("wyang",
                new RecallRequest("雨夜施工", null, null, "2026-08-08", null, null, 100));

        assertThat(out.data().warnings()).noneMatch(w -> w.contains("上限"));
    }

    @Test
    void recallRejectsMalformedTime() {
        assertThatThrownBy(() -> controller.recall("wyang",
                new RecallRequest("雨夜施工", null, null, "8月8号", null, null, null)))
                .isInstanceOf(DomainException.class)
                .hasMessageContaining("时间格式");
    }

    @Test
    void historyRequiresUserIdToKeepIsolation() {
        assertThatThrownBy(() -> controller.history(null, 1, 20, null))
                .isInstanceOf(DomainException.class)
                .hasMessageContaining("userId");
    }

    @Test
    void historyPrefersExplicitUserIdOverHeaderAndFallsBackToHeader() {
        SearchApplicationService svc = search;
        when(svc.listHistory(eq(2), anyInt(), eq("other"))).thenReturn(null);
        controller.history("wyang", 2, 50, "other");
        verify(svc).listHistory(2, 50, "other");

        when(svc.listHistory(eq(1), anyInt(), eq("wyang"))).thenReturn(null);
        controller.history("wyang", 1, 20, null);
        verify(svc).listHistory(1, 20, "wyang");
    }

    @Test
    void historyDetailReturnsSnapshotToItsOwner() {
        SearchHistoryRecord rec = new SearchHistoryRecord(
                7L, "wyang", "TEXT_TO_CLIP", "selectdb-front-wide-clip-qwen3", "clip-behavior-default",
                "{}", "雨夜施工", "", "{}", 3, 188L, "{}", null);
        when(search.requireHistory(7L)).thenReturn(rec);
        assertThat(controller.historyDetail("wyang", null, 7L).data().strategySnapshotJson()).isEqualTo("{}");
        assertThat(controller.historyDetail(null, "wyang", 7L).data().userId()).isEqualTo("wyang");
    }

    @Test
    void historyDetailRejectsMissingUser() {
        assertThatThrownBy(() -> controller.historyDetail(null, null, 7L))
                .isInstanceOf(DomainException.class)
                .hasMessageContaining("userId");
    }

    @Test
    void historyDetailHidesOtherUsersRecordAsNotFound() {
        when(search.requireHistory(8L)).thenReturn(new SearchHistoryRecord(
                8L, "liciong", "TEXT_TO_CLIP", "i", "s", "{}", "q", "", "{}", 1, 1L, "{}", null));

        assertThatThrownBy(() -> controller.historyDetail("wyang", null, 8L))
                .isInstanceOf(DomainException.class)
                .satisfies(ex -> assertThat(((DomainException) ex).code()).isEqualTo("HISTORY_NOT_FOUND"));
    }

    @Test
    void rejectsOverlongUserIdInsteadOfLosingHistorySilently() {
        String tooLong = "u".repeat(65);

        assertThatThrownBy(() -> controller.history(null, 1, 20, tooLong))
                .isInstanceOf(DomainException.class)
                .hasMessageContaining("64 字符");

        assertThatThrownBy(() -> controller.recall(tooLong,
                new RecallRequest("雨夜施工", null, null, "2026-08-08", null, null, null)))
                .isInstanceOf(DomainException.class)
                .hasMessageContaining("64 字符");

        // 恰好 64 字符放行
        stubOneClipHit();
        controller.recall("u".repeat(64), new RecallRequest("雨夜施工", null, null, "2026-08-08", null, null, null));
        ArgumentCaptor<ClipSearchRequest> captor = ArgumentCaptor.forClass(ClipSearchRequest.class);
        verify(search).searchClips(captor.capture());
        assertThat(captor.getValue().userId()).hasSize(64);
    }
}
