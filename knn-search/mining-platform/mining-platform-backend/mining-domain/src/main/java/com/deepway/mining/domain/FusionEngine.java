package com.deepway.mining.domain;

import com.deepway.mining.domain.MiningDomain.ChannelHit;
import com.deepway.mining.domain.MiningDomain.ChannelScoreDetail;
import com.deepway.mining.domain.MiningDomain.FrameDocument;
import com.deepway.mining.domain.MiningDomain.FusedResultItem;
import com.deepway.mining.domain.MiningDomain.FusionMethod;
import com.deepway.mining.domain.MiningDomain.SearchChannel;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 应用层多路融合算法引擎（纯领域计算，跨向量引擎通用）。
 * 支持：
 * 1. WEIGHTED_RRF：加权倒数排名融合，免疫向量相似度与 BM25 分数量纲差异。
 * 2. MINMAX_WEIGHTED：每路 Min-Max 归一化到 [0, 1] 后按权重线性加权，便于与 RRF 效果对比。
 */
public final class FusionEngine {
    private FusionEngine() {}

    public record FusionParams(
            FusionMethod method,
            int rrfK,
            Map<SearchChannel, Double> weights,
            int limit
    ) {}

    public record CompareOverlap(
            int leftCount,
            int rightCount,
            int intersectionCount,
            double overlapRatio,
            double jaccard
    ) {}

    public static List<FusedResultItem> fuse(
            Map<SearchChannel, List<ChannelHit>> channelResults,
            FusionParams params
    ) {
        if (channelResults == null || channelResults.isEmpty()) {
            return List.of();
        }
        int rrfK = Math.max(1, params.rrfK());
        int limit = Math.max(1, params.limit());
        FusionMethod method = params.method() == null ? FusionMethod.WEIGHTED_RRF : params.method();

        // 计算每路权重总和用于归一化权重（保留相对比例，便于分数直观解释）
        double weightSum = 0.0;
        Map<SearchChannel, Double> activeWeights = new EnumMap<>(SearchChannel.class);
        for (Map.Entry<SearchChannel, List<ChannelHit>> entry : channelResults.entrySet()) {
            if (entry.getValue() == null || entry.getValue().isEmpty()) {
                continue;
            }
            double w = params.weights() == null ? 1.0 : Math.max(0.0, params.weights().getOrDefault(entry.getKey(), 0.0));
            if (w > 0.0) {
                activeWeights.put(entry.getKey(), w);
                weightSum += w;
            }
        }
        if (activeWeights.isEmpty()) {
            return List.of();
        }

        // 若采用 MINMAX_WEIGHTED，预先计算每路 min/max
        Map<SearchChannel, double[]> minMaxByChannel = new EnumMap<>(SearchChannel.class);
        if (method == FusionMethod.MINMAX_WEIGHTED) {
            for (SearchChannel ch : activeWeights.keySet()) {
                List<ChannelHit> hits = channelResults.get(ch);
                double min = Double.POSITIVE_INFINITY;
                double max = Double.NEGATIVE_INFINITY;
                for (ChannelHit hit : hits) {
                    min = Math.min(min, hit.rawScore());
                    max = Math.max(max, hit.rawScore());
                }
                minMaxByChannel.put(ch, new double[]{min, max});
            }
        }

        Map<String, MutableCandidate> candidates = new LinkedHashMap<>();
        for (Map.Entry<SearchChannel, Double> wEntry : activeWeights.entrySet()) {
            SearchChannel channel = wEntry.getKey();
            double normalizedWeight = wEntry.getValue() / weightSum;
            List<ChannelHit> hits = channelResults.get(channel);
            double[] mm = minMaxByChannel.get(channel);

            for (int i = 0; i < hits.size(); i++) {
                ChannelHit hit = hits.get(i);
                int rank = hit.rank() > 0 ? hit.rank() : (i + 1);
                String docKey = hit.document().docKey();
                MutableCandidate cand = candidates.computeIfAbsent(docKey, k -> new MutableCandidate(docKey, hit.document()));

                // 保留已命中该通道的最好名次，防止底层重复行叠加刷分
                if (cand.channelScores.containsKey(channel)) {
                    continue;
                }

                double normScore;
                double contribution;
                if (method == FusionMethod.MINMAX_WEIGHTED) {
                    double range = mm[1] - mm[0];
                    normScore = range <= 1e-12 ? 1.0 : (hit.rawScore() - mm[0]) / range;
                    contribution = normalizedWeight * normScore;
                } else {
                    normScore = 1.0 / (rrfK + rank);
                    contribution = normalizedWeight * normScore;
                }
                cand.fusedScore += contribution;
                cand.bestRank = Math.min(cand.bestRank, rank);
                cand.channelScores.put(channel, new ChannelScoreDetail(
                        channel, rank, hit.rawScore(), round6(normScore), round6(contribution)
                ));
            }
        }

        List<MutableCandidate> sorted = new ArrayList<>(candidates.values());
        sorted.sort(Comparator
                .comparingDouble((MutableCandidate c) -> c.fusedScore).reversed()
                .thenComparingInt(c -> c.bestRank)
                .thenComparing(c -> c.docKey));

        int count = Math.min(limit, sorted.size());
        List<FusedResultItem> out = new ArrayList<>(count);
        for (int i = 0; i < count; i++) {
            MutableCandidate c = sorted.get(i);
            double score = round6(c.fusedScore);
            out.add(new FusedResultItem(
                    c.docKey,
                    i + 1,
                    score,
                    score,
                    null,
                    null,
                    c.document,
                    Map.copyOf(c.channelScores)
            ));
        }
        return out;
    }

    /**
     * 计算 A/B 对比两组结果的重合度指标（Overlap@K 与 Jaccard）。
     */
    public static CompareOverlap computeOverlap(List<String> leftDocKeys, List<String> rightDocKeys) {
        Set<String> left = new HashSet<>(leftDocKeys == null ? List.of() : leftDocKeys);
        Set<String> right = new HashSet<>(rightDocKeys == null ? List.of() : rightDocKeys);
        if (left.isEmpty() && right.isEmpty()) {
            return new CompareOverlap(0, 0, 0, 0.0, 0.0);
        }
        Set<String> intersection = new HashSet<>(left);
        intersection.retainAll(right);
        Set<String> union = new HashSet<>(left);
        union.addAll(right);
        int denom = Math.max(1, Math.min(left.size(), right.size()));
        double overlap = (double) intersection.size() / denom;
        double jaccard = union.isEmpty() ? 0.0 : (double) intersection.size() / union.size();
        return new CompareOverlap(left.size(), right.size(), intersection.size(), round6(overlap), round6(jaccard));
    }

    private static double round6(double v) {
        return Math.round(v * 1_000_000.0) / 1_000_000.0;
    }

    private static final class MutableCandidate {
        final String docKey;
        final FrameDocument document;
        final Map<SearchChannel, ChannelScoreDetail> channelScores = new EnumMap<>(SearchChannel.class);
        double fusedScore = 0.0;
        int bestRank = Integer.MAX_VALUE;

        MutableCandidate(String docKey, FrameDocument document) {
            this.docKey = docKey;
            this.document = document;
        }
    }
}
