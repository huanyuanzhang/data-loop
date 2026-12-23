package com.deepway.mining.domain;

import com.deepway.mining.domain.FusionEngine.CompareOverlap;
import com.deepway.mining.domain.FusionEngine.FusionParams;
import com.deepway.mining.domain.MiningDomain.*;
import org.junit.jupiter.api.Test;

import java.util.EnumMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class FusionEngineTest {

    private static FrameDocument doc(String key) {
        return new FrameDocument(key, null, "clip1", "front_wide", key, 0, "bos",
                "bos://b/k/" + key + ".jpg", "v1", "shanghai", null, 60.0, false, false,
                "qwen3-vl-emb-8b-1024d", List.of(), "caption " + key, Map.of(),
                null, null);
    }

    @Test
    void weightedRrfCombinesMultiChannelRanksCorrectly() {
        Map<SearchChannel, List<ChannelHit>> channels = new EnumMap<>(SearchChannel.class);
        channels.put(SearchChannel.IMAGE_VEC, List.of(
                new ChannelHit(SearchChannel.IMAGE_VEC, 1, 0.92, doc("A")),
                new ChannelHit(SearchChannel.IMAGE_VEC, 2, 0.85, doc("B")),
                new ChannelHit(SearchChannel.IMAGE_VEC, 3, 0.70, doc("C"))
        ));
        channels.put(SearchChannel.TEXT_VEC, List.of(
                new ChannelHit(SearchChannel.TEXT_VEC, 1, 0.90, doc("B")),
                new ChannelHit(SearchChannel.TEXT_VEC, 2, 0.80, doc("A"))
        ));
        channels.put(SearchChannel.FULLTEXT_BM25, List.of(
                new ChannelHit(SearchChannel.FULLTEXT_BM25, 1, 18.5, doc("B")),
                new ChannelHit(SearchChannel.FULLTEXT_BM25, 2, 12.1, doc("D"))
        ));

        List<FusedResultItem> fused = FusionEngine.fuse(channels, new FusionParams(
                FusionMethod.WEIGHTED_RRF, 60,
                Map.of(SearchChannel.IMAGE_VEC, 0.5, SearchChannel.TEXT_VEC, 0.3, SearchChannel.FULLTEXT_BM25, 0.2),
                10
        ));

        assertThat(fused).hasSize(4);
        // B hits all three channels (rank 2, 1, 1), A hits two (rank 1, 2) -> B should rank #1
        assertThat(fused.get(0).docKey()).isEqualTo("B");
        assertThat(fused.get(0).channelScores()).containsKeys(
                SearchChannel.IMAGE_VEC, SearchChannel.TEXT_VEC, SearchChannel.FULLTEXT_BM25
        );
        assertThat(fused.get(1).docKey()).isEqualTo("A");
        assertThat(fused.get(0).finalScore()).isGreaterThan(fused.get(1).finalScore());
    }

    @Test
    void minMaxWeightedNormalizesDifferentScoreScales() {
        Map<SearchChannel, List<ChannelHit>> channels = new EnumMap<>(SearchChannel.class);
        channels.put(SearchChannel.IMAGE_VEC, List.of(
                new ChannelHit(SearchChannel.IMAGE_VEC, 1, 0.9, doc("A")),
                new ChannelHit(SearchChannel.IMAGE_VEC, 2, 0.5, doc("B"))
        ));
        channels.put(SearchChannel.FULLTEXT_BM25, List.of(
                new ChannelHit(SearchChannel.FULLTEXT_BM25, 1, 25.0, doc("B")),
                new ChannelHit(SearchChannel.FULLTEXT_BM25, 2, 5.0, doc("A"))
        ));

        List<FusedResultItem> fused = FusionEngine.fuse(channels, new FusionParams(
                FusionMethod.MINMAX_WEIGHTED, 60,
                Map.of(SearchChannel.IMAGE_VEC, 0.7, SearchChannel.FULLTEXT_BM25, 0.3),
                10
        ));

        assertThat(fused).hasSize(2);
        // A: 0.7*1.0 + 0.3*0.0 = 0.7; B: 0.7*0.0 + 0.3*1.0 = 0.3
        assertThat(fused.get(0).docKey()).isEqualTo("A");
        assertThat(fused.get(0).finalScore()).isEqualTo(0.7);
        assertThat(fused.get(1).docKey()).isEqualTo("B");
        assertThat(fused.get(1).finalScore()).isEqualTo(0.3);
    }

    @Test
    void computeOverlapAndJaccard() {
        CompareOverlap overlap = FusionEngine.computeOverlap(
                List.of("A", "B", "C", "D"),
                List.of("B", "C", "E", "F")
        );
        assertThat(overlap.intersectionCount()).isEqualTo(2);
        assertThat(overlap.overlapRatio()).isEqualTo(0.5);
        assertThat(overlap.jaccard()).isEqualTo(0.333333);
    }
}
