package com.deepway.mining.application;

import com.deepway.mining.application.Ports.*;
import com.deepway.mining.common.ApiTypes;
import com.deepway.mining.common.ApiTypes.PageResult;
import com.deepway.mining.domain.FusionEngine;
import com.deepway.mining.domain.FusionEngine.CompareOverlap;
import com.deepway.mining.domain.FusionEngine.FusionParams;
import com.deepway.mining.domain.MiningDomain.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 核心多模态检索编排服务：
 * - 文搜图（支持图向量 / 文本向量 / 中文分词任意组合、并行召回、加权 RRF / Min-Max 融合、可选模型精排）
 * - 图搜图（支持上传 base64 / 已有帧 frameUri / 图片 URL + 可选补充文本指令）
 * - 模型与策略 A/B 并行对比评估（含 Top-K 重合率与 Jaccard 统计）
 */
@Service
public class SearchApplicationService implements DisposableBean {
    private static final Logger log = LoggerFactory.getLogger(SearchApplicationService.class);

    private final MetadataRepository repo;
    private final VectorEngineRegistry vectorEngines;
    private final EmbeddingClientRegistry embeddingClients;
    private final RerankerClientPort rerankerClient;
    private final MediaStoragePort mediaStorage;
    private final ObjectMapper json;
    private final ExecutorService executor;
    private final int maxTopK;
    private final int defaultTopK;
    private final boolean historyEnabled;
    private final String defaultClipIndexCode;
    private final String defaultFrameIndexCode;

    public SearchApplicationService(
            MetadataRepository repo,
            VectorEngineRegistry vectorEngines,
            EmbeddingClientRegistry embeddingClients,
            RerankerClientPort rerankerClient,
            MediaStoragePort mediaStorage,
            ObjectMapper json,
            @Value("${mining.search.executor-threads:16}") int executorThreads,
            @Value("${mining.search.max-top-k:500}") int maxTopK,
            @Value("${mining.search.default-top-k:30}") int defaultTopK,
            @Value("${mining.search.history-enabled:true}") boolean historyEnabled,
            @Value("${mining.search.default-clip-index-code:}") String defaultClipIndexCode,
            @Value("${mining.search.default-frame-index-code:}") String defaultFrameIndexCode
    ) {
        this.repo = repo;
        this.vectorEngines = vectorEngines;
        this.embeddingClients = embeddingClients;
        this.rerankerClient = rerankerClient;
        this.mediaStorage = mediaStorage;
        this.json = json;
        this.executor = Executors.newFixedThreadPool(Math.max(4, executorThreads));
        this.maxTopK = Math.max(10, maxTopK);
        this.defaultTopK = Math.max(1, defaultTopK);
        this.historyEnabled = historyEnabled;
        this.defaultClipIndexCode = defaultClipIndexCode == null ? "" : defaultClipIndexCode.trim();
        this.defaultFrameIndexCode = defaultFrameIndexCode == null ? "" : defaultFrameIndexCode.trim();
    }

    @Override
    public void destroy() {
        executor.shutdown();
    }

    // ==================== 文搜图 ====================

    public SearchResponse searchByText(TextSearchRequest req) {
        return searchByText(req, null);
    }

    /**
     * @param userId 门户 token 注入的检索用户；null 由仓储层兜底为 anonymous（本地调试台无鉴权）
     */
    public SearchResponse searchByText(TextSearchRequest req, String userId) {
        if (req.queryText() == null || req.queryText().isBlank()) {
            throw new DomainException("INVALID_QUERY", "请输入查询文本");
        }
        long totalStart = System.currentTimeMillis();
        ResolvedIndex resolved = resolveIndex(effectiveIndexCode(req.indexCode(), defaultFrameIndexCode));
        SearchStrategyConfig strategy = resolveStrategy(req.strategyCode(), req.strategyOverride());
        strategy.validate();

        int topK = clampTopK(req.topK());
        int recallTopK = Math.max(topK, strategy.recallTopK());
        ScalarFilter filter = effectiveFilter(req.filter(), resolved.index());
        List<String> warnings = new ArrayList<>();

        // 1. 决定查询向量（若图/文双路共用同模型同参数，只推理一次）
        boolean needImageVec = strategy.enableImageVec() && notBlank(resolved.mapping().imageVecField());
        boolean needTextVec = strategy.enableTextVec() && notBlank(resolved.mapping().textVecField());
        boolean needFulltext = strategy.enableFulltext();

        if (strategy.enableImageVec() && !needImageVec) {
            warnings.add("索引未映射 image_vec 列，已跳过图向量通道");
        }
        if (strategy.enableTextVec() && !needTextVec) {
            warnings.add("索引未映射 text_vec 列，已跳过文本向量通道");
        }

        String textInstr = notBlank(req.instruction())
                ? req.instruction().trim()
                : resolved.imageModel().defaultTextInstruction();

        long imageEmbedMs = 0;
        long textEmbedMs = 0;
        List<Float> imageQueryVec = null;
        List<Float> textQueryVec = null;

        boolean shareVec = needImageVec && needTextVec
                && Objects.equals(resolved.imageModel().id(), resolved.textModel().id());

        if (needImageVec) {
            EmbeddingResult res = embeddingClients.require(resolved.imageModel().providerType()).embed(
                    resolved.imageModel(),
                    new EmbeddingRequest(req.queryText().trim(), null, null, textInstr,
                            resolved.imageModel().dimension(), resolved.imageModel().normalize())
            );
            imageQueryVec = res.vector();
            imageEmbedMs = res.latencyMs();
            if (shareVec) {
                textQueryVec = imageQueryVec;
            }
        }
        if (needTextVec && !shareVec) {
            String txtModelInstr = notBlank(req.instruction())
                    ? req.instruction().trim()
                    : resolved.textModel().defaultTextInstruction();
            EmbeddingResult res = embeddingClients.require(resolved.textModel().providerType()).embed(
                    resolved.textModel(),
                    new EmbeddingRequest(req.queryText().trim(), null, null, txtModelInstr,
                            resolved.textModel().dimension(), resolved.textModel().normalize())
            );
            textQueryVec = res.vector();
            textEmbedMs = res.latencyMs();
        }

        // 2. 并行多路召回
        VectorEnginePort engine = vectorEngines.require(resolved.datasource().engineType());
        final List<Float> imgVecFinal = imageQueryVec;
        final List<Float> txtVecFinal = textQueryVec;

        CompletableFuture<TimedHits> fImg = needImageVec
                ? CompletableFuture.supplyAsync(() -> timed(() -> engine.searchDenseVector(
                        resolved.datasource(), resolved.index(), resolved.mapping(),
                        SearchChannel.IMAGE_VEC, resolved.mapping().imageVecField(),
                        imgVecFinal, filter, recallTopK)), executor)
                : CompletableFuture.completedFuture(new TimedHits(List.of(), 0));

        CompletableFuture<TimedHits> fTxt = needTextVec
                ? CompletableFuture.supplyAsync(() -> timed(() -> engine.searchDenseVector(
                        resolved.datasource(), resolved.index(), resolved.mapping(),
                        SearchChannel.TEXT_VEC, resolved.mapping().textVecField(),
                        txtVecFinal, filter, recallTopK)), executor)
                : CompletableFuture.completedFuture(new TimedHits(List.of(), 0));

        CompletableFuture<TimedHits> fBm25 = needFulltext
                ? CompletableFuture.supplyAsync(() -> timed(() -> engine.searchFulltext(
                        resolved.datasource(), resolved.index(), resolved.mapping(),
                        parseFulltextFields(strategy.fulltextFields()), req.queryText().trim(),
                        strategy.fulltextMatchMode(), filter, recallTopK)), executor)
                : CompletableFuture.completedFuture(new TimedHits(List.of(), 0));

        TimedHits imgHits = unwrap(fImg);
        TimedHits txtHits = unwrap(fTxt);
        TimedHits bm25Hits = unwrap(fBm25);

        // 3. 应用层融合（加权 RRF / Min-Max 归一化加权）
        long fusionStart = System.currentTimeMillis();
        Map<SearchChannel, List<ChannelHit>> channelMap = new EnumMap<>(SearchChannel.class);
        if (needImageVec) channelMap.put(SearchChannel.IMAGE_VEC, imgHits.hits());
        if (needTextVec) channelMap.put(SearchChannel.TEXT_VEC, txtHits.hits());
        if (needFulltext) channelMap.put(SearchChannel.FULLTEXT_BM25, bm25Hits.hits());

        Map<SearchChannel, Double> weights = new EnumMap<>(SearchChannel.class);
        weights.put(SearchChannel.IMAGE_VEC, strategy.weightImageVec());
        weights.put(SearchChannel.TEXT_VEC, strategy.weightTextVec());
        weights.put(SearchChannel.FULLTEXT_BM25, strategy.weightFulltext());

        int fusionLimit = strategy.rerankEnabled() ? Math.max(topK, strategy.rerankTopK()) : topK;
        List<FusedResultItem> items = FusionEngine.fuse(
                channelMap,
                new FusionParams(strategy.fusionMethod(), strategy.rrfK(), weights, fusionLimit)
        );
        long fusionMs = System.currentTimeMillis() - fusionStart;

        // 4. 可选模型精排（Reranker）
        long rerankMs = 0;
        if (strategy.rerankEnabled() && !items.isEmpty()) {
            if (strategy.rerankerModelId() == null) {
                warnings.add("策略开启了精排但未绑定 Reranker 模型，已返回粗排融合结果");
            } else {
                long rStart = System.currentTimeMillis();
                try {
                    RerankerModelConfig reranker = repo.findRerankerModelById(strategy.rerankerModelId())
                            .orElseThrow(() -> new DomainException("RERANKER_MODEL_NOT_FOUND", "精排模型不存在"));
                    items = applyRerank(reranker, resolved.storage(), req.queryText().trim(), items, topK);
                } catch (Exception ex) {
                    if (strategy.rerankFailOpen()) {
                        log.warn("Reranker failed (fail-open enabled): {}", ex.getMessage());
                        warnings.add("精排模型调用失败，已自动降级为融合排序：" + ex.getMessage());
                    } else {
                        throw ex instanceof DomainException de ? de : new DomainException("RERANKER_API_ERROR", ex.getMessage());
                    }
                }
                rerankMs = System.currentTimeMillis() - rStart;
            }
        }
        if (items.size() > topK) {
            items = items.subList(0, topK);
        }

        long totalMs = System.currentTimeMillis() - totalStart;
        SearchLatencyBreakdown latency = new SearchLatencyBreakdown(
                imageEmbedMs, textEmbedMs,
                imgHits.latencyMs(), txtHits.latencyMs(), bm25Hits.latencyMs(),
                fusionMs, rerankMs, totalMs
        );

        Map<SearchChannel, Integer> channelCounts = new EnumMap<>(SearchChannel.class);
        channelCounts.put(SearchChannel.IMAGE_VEC, imgHits.hits().size());
        channelCounts.put(SearchChannel.TEXT_VEC, txtHits.hits().size());
        channelCounts.put(SearchChannel.FULLTEXT_BM25, bm25Hits.hits().size());

        recordHistory("TEXT_TO_IMAGE", resolved.index().code(), strategy, req.queryText().trim(), "", filter, items.size(), latency, userId);

        return new SearchResponse(
                resolved.index().code(),
                resolved.index().name(),
                resolved.datasource().engineType().name(),
                resolved.imageModel().code(),
                resolved.storage() == null ? null : resolved.storage().code(),
                strategy,
                items,
                channelCounts,
                latency,
                warnings
        );
    }

    // ==================== 图搜图 ====================

    public SearchResponse searchByImage(ImageSearchRequest req) {
        return searchByImage(req, null);
    }

    public SearchResponse searchByImage(ImageSearchRequest req, String userId) {
        long totalStart = System.currentTimeMillis();
        ResolvedIndex resolved = resolveIndex(effectiveIndexCode(req.indexCode(), defaultFrameIndexCode));
        int topK = clampTopK(req.topK());
        ScalarFilter filter = effectiveFilter(req.filter(), resolved.index());

        String imageBase64 = req.imageBase64();
        String imageUrl = req.imageUrl();
        String imageHint = "";

        if (!notBlank(imageBase64) && notBlank(req.frameUri())) {
            // 已有帧以图搜图：通过存储代理直接取回图片字节并转 base64 编码
            MediaContent media = mediaStorage.readFrame(resolved.storage(), req.frameUri().trim(), 1024);
            imageBase64 = "data:image/jpeg;base64," + Base64.getEncoder().encodeToString(media.bytes());
            imageHint = req.frameUri().trim();
        } else if (notBlank(imageUrl)) {
            imageHint = imageUrl.trim();
        } else if (notBlank(imageBase64)) {
            imageHint = "[uploaded-image]";
        } else {
            throw new DomainException("INVALID_QUERY", "请上传图片、提供图片 URL 或选择已有帧进行图搜图");
        }

        String instruction = notBlank(req.instruction())
                ? req.instruction().trim()
                : resolved.imageModel().defaultImageInstruction();

        EmbeddingResult embedRes = embeddingClients.require(resolved.imageModel().providerType()).embed(
                resolved.imageModel(),
                new EmbeddingRequest(req.queryText(), imageBase64, imageUrl, instruction,
                        resolved.imageModel().dimension(), resolved.imageModel().normalize())
        );

        VectorEnginePort engine = vectorEngines.require(resolved.datasource().engineType());
        TimedHits hits = timed(() -> engine.searchDenseVector(
                resolved.datasource(), resolved.index(), resolved.mapping(),
                SearchChannel.IMAGE_VEC, resolved.mapping().imageVecField(),
                embedRes.vector(), filter, topK
        ));

        Map<SearchChannel, List<ChannelHit>> channelMap = new EnumMap<>(SearchChannel.class);
        channelMap.put(SearchChannel.IMAGE_VEC, hits.hits());
        List<FusedResultItem> items = FusionEngine.fuse(
                channelMap,
                new FusionParams(FusionMethod.WEIGHTED_RRF, 60, Map.of(SearchChannel.IMAGE_VEC, 1.0), topK)
        );
        // 单路图搜图直接将原始相似度作为展示主分值，更符合直觉
        List<FusedResultItem> normalizedItems = new ArrayList<>(items.size());
        for (int i = 0; i < items.size(); i++) {
            FusedResultItem item = items.get(i);
            ChannelScoreDetail detail = item.channelScores().get(SearchChannel.IMAGE_VEC);
            double raw = detail == null ? item.finalScore() : detail.rawScore();
            normalizedItems.add(new FusedResultItem(
                    item.docKey(), i + 1, raw, raw, null, null, item.document(), item.channelScores()
            ));
        }

        long totalMs = System.currentTimeMillis() - totalStart;
        SearchLatencyBreakdown latency = new SearchLatencyBreakdown(
                embedRes.latencyMs(), 0, hits.latencyMs(), 0, 0, 0, 0, totalMs
        );
        recordHistory("IMAGE_TO_IMAGE", resolved.index().code(), null, nonNull(req.queryText()), imageHint, filter, normalizedItems.size(), latency, userId);

        return new SearchResponse(
                resolved.index().code(),
                resolved.index().name(),
                resolved.datasource().engineType().name(),
                resolved.imageModel().code(),
                resolved.storage() == null ? null : resolved.storage().code(),
                null,
                normalizedItems,
                Map.of(SearchChannel.IMAGE_VEC, hits.hits().size()),
                latency,
                List.of()
        );
    }

    // ==================== 文搜 Clip（整段驾驶行为检索） ====================

    public ClipSearchResponse searchClips(ClipSearchRequest req) {
        if (req.queryText() == null || req.queryText().isBlank()) {
            throw new DomainException("INVALID_QUERY", "请输入整段驾驶行为查询描述");
        }
        long totalStart = System.currentTimeMillis();
        ResolvedIndex resolved = resolveIndex(effectiveIndexCode(req.indexCode(), defaultClipIndexCode));
        String frameIndexCode = notBlank(req.frameIndexCode()) ? req.frameIndexCode() : blankToNull(defaultFrameIndexCode);
        ResolvedIndex frameResolved = resolveFrameIndexForClips(frameIndexCode, resolved);

        SearchStrategyConfig strategy = resolveClipStrategy(req.strategyCode(), req.strategyOverride());
        strategy.validate();

        int topK = clampTopK(req.topK());
        int recallTopK = Math.max(topK, strategy.recallTopK());
        ScalarFilter filter = effectiveFilter(req.filter(), resolved.index());
        List<String> warnings = new ArrayList<>();

        boolean needTextVec = strategy.enableTextVec() && notBlank(resolved.mapping().textVecField());
        boolean needFulltext = strategy.enableFulltext();
        if (strategy.enableTextVec() && !needTextVec) {
            warnings.add("Clip 索引未映射 text_vec 列，已跳过文本向量通道");
        }
        if (!needTextVec && !needFulltext) {
            throw new DomainException("INVALID_STRATEGY", "文搜 Clip 至少需要启用文本向量或中文分词中的一路");
        }

        String textInstr = notBlank(req.instruction())
                ? req.instruction().trim()
                : "Retrieve driving clips matching this behavior and scene description.";

        long textEmbedMs = 0;
        List<Float> textQueryVec = null;
        if (needTextVec) {
            EmbeddingResult res = embeddingClients.require(resolved.textModel().providerType()).embed(
                    resolved.textModel(),
                    new EmbeddingRequest(req.queryText().trim(), null, null, textInstr,
                            resolved.textModel().dimension(), resolved.textModel().normalize())
            );
            textQueryVec = res.vector();
            textEmbedMs = res.latencyMs();
        }

        VectorEnginePort engine = vectorEngines.require(resolved.datasource().engineType());
        final List<Float> txtVecFinal = textQueryVec;

        CompletableFuture<TimedHits> fTxt = needTextVec
                ? CompletableFuture.supplyAsync(() -> timed(() -> engine.searchDenseVector(
                        resolved.datasource(), resolved.index(), resolved.mapping(),
                        SearchChannel.TEXT_VEC, resolved.mapping().textVecField(),
                        txtVecFinal, filter, recallTopK)), executor)
                : CompletableFuture.completedFuture(new TimedHits(List.of(), 0));

        CompletableFuture<TimedHits> fBm25 = needFulltext
                ? CompletableFuture.supplyAsync(() -> timed(() -> engine.searchFulltext(
                        resolved.datasource(), resolved.index(), resolved.mapping(),
                        parseFulltextFields(strategy.fulltextFields()), req.queryText().trim(),
                        strategy.fulltextMatchMode(), filter, recallTopK)), executor)
                : CompletableFuture.completedFuture(new TimedHits(List.of(), 0));

        TimedHits txtHits = unwrap(fTxt);
        TimedHits bm25Hits = unwrap(fBm25);

        long fusionStart = System.currentTimeMillis();
        Map<SearchChannel, List<ChannelHit>> channelMap = new EnumMap<>(SearchChannel.class);
        if (needTextVec) channelMap.put(SearchChannel.TEXT_VEC, txtHits.hits());
        if (needFulltext) channelMap.put(SearchChannel.FULLTEXT_BM25, bm25Hits.hits());

        Map<SearchChannel, Double> weights = new EnumMap<>(SearchChannel.class);
        weights.put(SearchChannel.TEXT_VEC, strategy.weightTextVec());
        weights.put(SearchChannel.FULLTEXT_BM25, strategy.weightFulltext());

        int fusionLimit = strategy.rerankEnabled() ? Math.max(topK, strategy.rerankTopK()) : topK;
        List<FusedResultItem> fused = FusionEngine.fuse(
                channelMap,
                new FusionParams(strategy.fusionMethod(), strategy.rrfK(), weights, fusionLimit)
        );
        long fusionMs = System.currentTimeMillis() - fusionStart;

        ObjectStorageConfig effectiveStorage = resolved.storage() != null
                ? resolved.storage()
                : (frameResolved != null ? frameResolved.storage() : null);

        long rerankMs = 0;
        if (strategy.rerankEnabled() && !fused.isEmpty()) {
            if (strategy.rerankerModelId() == null) {
                warnings.add("策略开启了精排但未绑定 Reranker 模型，已返回粗排融合结果");
            } else {
                long rStart = System.currentTimeMillis();
                try {
                    RerankerModelConfig reranker = repo.findRerankerModelById(strategy.rerankerModelId())
                            .orElseThrow(() -> new DomainException("RERANKER_MODEL_NOT_FOUND", "精排模型不存在"));
                    fused = applyRerank(reranker, effectiveStorage, req.queryText().trim(), fused, topK);
                } catch (Exception ex) {
                    if (strategy.rerankFailOpen()) {
                        log.warn("Clip reranker failed (fail-open enabled): {}", ex.getMessage());
                        warnings.add("精排模型调用失败，已自动降级为融合排序：" + ex.getMessage());
                    } else {
                        throw ex instanceof DomainException de ? de : new DomainException("RERANKER_API_ERROR", ex.getMessage());
                    }
                }
                rerankMs = System.currentTimeMillis() - rStart;
            }
        }
        if (fused.size() > topK) {
            fused = fused.subList(0, topK);
        }

        Map<String, List<FrameDocument>> framesByClip = Map.of();
        if (!fused.isEmpty() && frameResolved != null) {
            List<ClipCameraKey> keys = fused.stream()
                    .map(item -> new ClipCameraKey(item.document().clipId(), item.document().cameraView()))
                    .filter(k -> notBlank(k.clipId()))
                    .toList();
            if (!keys.isEmpty()) {
                try {
                    VectorEnginePort frameEngine = vectorEngines.require(frameResolved.datasource().engineType());
                    framesByClip = frameEngine.fetchFramesByClips(
                            frameResolved.datasource(),
                            frameResolved.index().collectionOrTable(),
                            frameResolved.mapping(),
                            keys
                    );
                } catch (Exception ex) {
                    log.warn("Failed to hydrate frames for clip search: {}", ex.getMessage());
                    warnings.add("部分 Clip 时序帧补齐失败，仅展示封面帧：" + ex.getMessage());
                }
            }
        }

        List<ClipSearchItem> clipItems = new ArrayList<>(fused.size());
        for (FusedResultItem item : fused) {
            ClipCameraKey key = new ClipCameraKey(item.document().clipId(), item.document().cameraView());
            List<FrameDocument> frames = framesByClip.getOrDefault(key.compositeKey(), List.of());
            clipItems.add(new ClipSearchItem(
                    item.docKey(),
                    item.finalRank(),
                    item.finalScore(),
                    item.fusedScore(),
                    item.rerankScore(),
                    item.rankDelta(),
                    item.document(),
                    item.channelScores(),
                    frames
            ));
        }

        long totalMs = System.currentTimeMillis() - totalStart;
        SearchLatencyBreakdown latency = new SearchLatencyBreakdown(
                0, textEmbedMs,
                0, txtHits.latencyMs(), bm25Hits.latencyMs(),
                fusionMs, rerankMs, totalMs
        );

        Map<SearchChannel, Integer> channelCounts = new EnumMap<>(SearchChannel.class);
        channelCounts.put(SearchChannel.IMAGE_VEC, 0);
        channelCounts.put(SearchChannel.TEXT_VEC, txtHits.hits().size());
        channelCounts.put(SearchChannel.FULLTEXT_BM25, bm25Hits.hits().size());

        recordHistory("TEXT_TO_CLIP", resolved.index().code(), strategy, req.queryText().trim(), "", filter, clipItems.size(), latency, req.userId());

        return new ClipSearchResponse(
                resolved.index().code(),
                resolved.index().name(),
                resolved.datasource().engineType().name(),
                resolved.textModel().code(),
                effectiveStorage == null ? null : effectiveStorage.code(),
                strategy,
                clipItems,
                channelCounts,
                latency,
                warnings
        );
    }

    // ==================== A/B 多模型/多策略对比 ====================

    public CompareResponse compare(CompareRequest req) {
        return compare(req, null);
    }

    public CompareResponse compare(CompareRequest req, String userId) {
        if (req.variants() == null || req.variants().size() < 2 || req.variants().size() > 3) {
            throw new DomainException("INVALID_ARGUMENT", "A/B 对比需配置 2 ~ 3 组对比方案");
        }
        boolean isImage = "IMAGE_TO_IMAGE".equalsIgnoreCase(req.mode());
        long start = System.currentTimeMillis();

        List<CompletableFuture<CompareVariantResult>> futures = req.variants().stream()
                .map(v -> CompletableFuture.supplyAsync(() -> {
                    SearchResponse resp = isImage
                            ? searchByImage(new ImageSearchRequest(
                                    v.indexCode(), req.imageBase64(), req.imageUrl(), req.frameUri(),
                                    req.queryText(), v.instruction(), req.filter(), req.topK()), userId)
                            : searchByText(new TextSearchRequest(
                                    v.indexCode(), v.strategyCode(), v.strategyOverride(),
                                    req.queryText(), v.instruction(), req.filter(), req.topK()), userId);
                    return new CompareVariantResult(v.label(), resp);
                }, executor))
                .toList();

        List<CompareVariantResult> results = futures.stream().map(this::unwrap).toList();

        // 计算两两之间的 Top-K 重合率与 Jaccard
        List<PairwiseOverlap> overlaps = new ArrayList<>();
        for (int i = 0; i < results.size(); i++) {
            for (int j = i + 1; j < results.size(); j++) {
                List<String> leftKeys = results.get(i).response().items().stream().map(FusedResultItem::docKey).toList();
                List<String> rightKeys = results.get(j).response().items().stream().map(FusedResultItem::docKey).toList();
                overlaps.add(new PairwiseOverlap(
                        results.get(i).label(),
                        results.get(j).label(),
                        FusionEngine.computeOverlap(leftKeys, rightKeys)
                ));
            }
        }

        return new CompareResponse(req.mode(), results, overlaps, System.currentTimeMillis() - start);
    }

    // ==================== 检索历史 ====================

    public PageResult<SearchHistoryRecord> listHistory(int page, int pageSize, String userId) {
        int p = ApiTypes.normalizePage(page);
        int ps = ApiTypes.normalizePageSize(pageSize);
        long total = repo.countHistory(userId);
        List<SearchHistoryRecord> records = repo.listHistory((p - 1) * ps, ps, userId);
        long totalPages = (total + ps - 1) / ps;
        return new PageResult<>(records, total, totalPages, p, ps);
    }

    public SearchHistoryRecord requireHistory(Long id) {
        return repo.findHistoryById(id)
                .orElseThrow(() -> new DomainException("HISTORY_NOT_FOUND", "检索历史不存在：" + id));
    }

    // ==================== 内部辅助 ====================

    private List<FusedResultItem> applyRerank(
            RerankerModelConfig reranker,
            ObjectStorageConfig storage,
            String queryText,
            List<FusedResultItem> fused,
            int topK
    ) {
        List<RerankCandidate> candidates = new ArrayList<>(fused.size());
        for (FusedResultItem item : fused) {
            String imgB64 = null;
            if (reranker.inputMode() == RerankerInputMode.IMAGE_TEXT && notBlank(item.document().frameUri())) {
                try {
                    MediaContent media = mediaStorage.readFrame(storage, item.document().frameUri(), 512);
                    imgB64 = "data:image/jpeg;base64," + Base64.getEncoder().encodeToString(media.bytes());
                } catch (Exception ex) {
                    log.debug("Failed to load thumbnail for rerank candidate {}: {}", item.docKey(), ex.getMessage());
                }
            }
            candidates.add(new RerankCandidate(item.docKey(), nonNull(item.document().captionZh()), imgB64));
        }

        List<RerankScore> scores = rerankerClient.rerank(reranker, queryText, candidates);
        Map<String, Double> scoreByKey = new HashMap<>();
        for (RerankScore s : scores) {
            scoreByKey.put(s.docKey(), s.score());
        }

        List<FusedResultItem> reordered = new ArrayList<>(fused);
        reordered.sort(Comparator
                .comparing((FusedResultItem item) -> scoreByKey.getOrDefault(item.docKey(), Double.NEGATIVE_INFINITY))
                .reversed()
                .thenComparingInt(FusedResultItem::finalRank));

        int limit = Math.min(topK, reordered.size());
        List<FusedResultItem> out = new ArrayList<>(limit);
        for (int i = 0; i < limit; i++) {
            FusedResultItem old = reordered.get(i);
            Double rs = scoreByKey.get(old.docKey());
            int newRank = i + 1;
            int delta = old.finalRank() - newRank; // 正数表示精排后名次上升
            out.add(new FusedResultItem(
                    old.docKey(),
                    newRank,
                    rs != null ? rs : old.fusedScore(),
                    old.fusedScore(),
                    rs,
                    delta,
                    old.document(),
                    old.channelScores()
            ));
        }
        return out;
    }

    /**
     * 门户直连不传 indexCode：缺省时回落到配置默认（机制照抄对内召回的固定索引编码），
     * 两边都没给就明确报错，不再让 null 走到 INDEX_NOT_FOUND 的误导文案。
     */
    private String effectiveIndexCode(String provided, String configuredDefault) {
        if (notBlank(provided)) {
            return provided.trim();
        }
        if (notBlank(configuredDefault)) {
            return configuredDefault.trim();
        }
        throw new DomainException("INVALID_QUERY", "indexCode 未指定，且服务端未配置默认检索索引");
    }

    private ResolvedIndex resolveIndex(String indexCode) {
        RetrievalIndexConfig idx = repo.findIndexByCode(indexCode)
                .orElseThrow(() -> new DomainException("INDEX_NOT_FOUND", "检索索引不存在：" + indexCode));
        if (!idx.enabled()) {
            throw new DomainException("INDEX_DISABLED", "检索索引已停用：" + indexCode);
        }
        VectorDatasourceConfig ds = repo.findDatasourceById(idx.datasourceId())
                .orElseThrow(() -> new DomainException("DATASOURCE_NOT_FOUND", "索引关联的数据源不存在"));
        if (!ds.enabled()) {
            throw new DomainException("DATASOURCE_DISABLED", "数据源已停用：" + ds.code());
        }
        EmbeddingModelConfig imgModel = repo.findEmbeddingModelById(idx.imageEmbeddingModelId())
                .orElseThrow(() -> new DomainException("EMBEDDING_MODEL_NOT_FOUND", "索引关联的图像 Embedding 模型不存在"));
        EmbeddingModelConfig txtModel = idx.textEmbeddingModelId() == null
                ? imgModel
                : repo.findEmbeddingModelById(idx.textEmbeddingModelId()).orElse(imgModel);
        ObjectStorageConfig storage = idx.storageId() == null
                ? null
                : repo.findStorageById(idx.storageId()).orElse(null);
        FieldMapping mapping = parseFieldMapping(idx.fieldMappingJson(), ds.engineType());
        return new ResolvedIndex(idx, ds, imgModel, txtModel, storage, mapping);
    }

    private FieldMapping parseFieldMapping(String rawJson, EngineType engineType) {
        FieldMapping defaults = FieldMapping.defaultsFor(engineType);
        if (!notBlank(rawJson) || "{}".equals(rawJson.trim())) {
            return defaults;
        }
        try {
            FieldMapping parsed = json.readValue(rawJson, FieldMapping.class);
            return new FieldMapping(
                    orDefault(parsed.idField(), defaults.idField()),
                    orDefault(parsed.frameTsField(), defaults.frameTsField()),
                    orDefault(parsed.clipIdField(), defaults.clipIdField()),
                    orDefault(parsed.cameraViewField(), defaults.cameraViewField()),
                    orDefault(parsed.frameIdField(), defaults.frameIdField()),
                    orDefault(parsed.frameOffsetMsField(), defaults.frameOffsetMsField()),
                    orDefault(parsed.storageTypeField(), defaults.storageTypeField()),
                    orDefault(parsed.frameUriField(), defaults.frameUriField()),
                    orDefault(parsed.vehicleIdField(), defaults.vehicleIdField()),
                    orDefault(parsed.cityField(), defaults.cityField()),
                    orDefault(parsed.clipUriField(), defaults.clipUriField()),
                    orDefault(parsed.egoSpeedField(), defaults.egoSpeedField()),
                    orDefault(parsed.hasTakeoverField(), defaults.hasTakeoverField()),
                    orDefault(parsed.labeledField(), defaults.labeledField()),
                    orDefault(parsed.embeddingVerField(), defaults.embeddingVerField()),
                    orDefault(parsed.tagsField(), defaults.tagsField()),
                    orDefault(parsed.tagsTextField(), defaults.tagsTextField()),
                    orDefault(parsed.captionZhField(), defaults.captionZhField()),
                    orDefault(parsed.sceneField(), defaults.sceneField()),
                    orDefault(parsed.imageVecField(), defaults.imageVecField()),
                    orDefault(parsed.textVecField(), defaults.textVecField()),
                    orDefault(parsed.bm25Field(), defaults.bm25Field()),
                    orDefault(parsed.clipStartTsField(), defaults.clipStartTsField()),
                    orDefault(parsed.clipEndTsField(), defaults.clipEndTsField())
            );
        } catch (Exception ex) {
            return defaults;
        }
    }

    private SearchStrategyConfig resolveStrategy(String strategyCode, StrategyOverride override) {
        SearchStrategyConfig base;
        if (notBlank(strategyCode)) {
            base = repo.findStrategyByCode(strategyCode.trim())
                    .orElseThrow(() -> new DomainException("STRATEGY_NOT_FOUND", "检索策略不存在：" + strategyCode));
        } else {
            base = repo.findDefaultStrategy().orElseGet(() -> new SearchStrategyConfig(
                    null, "inline-default", "默认策略",
                    true, true, true, "caption_zh", FulltextMatchMode.MATCH_ANY,
                    100, FusionMethod.WEIGHTED_RRF, 60, 0.5, 0.3, 0.2,
                    false, null, 30, true, true, "", null, null
            ));
        }
        if (override == null) {
            return base;
        }
        return new SearchStrategyConfig(
                base.id(), base.code(), base.name(),
                override.enableImageVec() != null ? override.enableImageVec() : base.enableImageVec(),
                override.enableTextVec() != null ? override.enableTextVec() : base.enableTextVec(),
                override.enableFulltext() != null ? override.enableFulltext() : base.enableFulltext(),
                notBlank(override.fulltextFields()) ? override.fulltextFields() : base.fulltextFields(),
                override.fulltextMatchMode() != null ? override.fulltextMatchMode() : base.fulltextMatchMode(),
                override.recallTopK() != null ? override.recallTopK() : base.recallTopK(),
                override.fusionMethod() != null ? override.fusionMethod() : base.fusionMethod(),
                override.rrfK() != null ? override.rrfK() : base.rrfK(),
                override.weightImageVec() != null ? override.weightImageVec() : base.weightImageVec(),
                override.weightTextVec() != null ? override.weightTextVec() : base.weightTextVec(),
                override.weightFulltext() != null ? override.weightFulltext() : base.weightFulltext(),
                override.rerankEnabled() != null ? override.rerankEnabled() : base.rerankEnabled(),
                override.rerankerModelId() != null ? override.rerankerModelId() : base.rerankerModelId(),
                override.rerankTopK() != null ? override.rerankTopK() : base.rerankTopK(),
                override.rerankFailOpen() != null ? override.rerankFailOpen() : base.rerankFailOpen(),
                base.isDefault(), base.description(), base.createdAt(), base.updatedAt()
        );
    }

    private SearchStrategyConfig resolveClipStrategy(String strategyCode, StrategyOverride override) {
        SearchStrategyConfig base;
        if (notBlank(strategyCode)) {
            base = repo.findStrategyByCode(strategyCode.trim())
                    .orElseThrow(() -> new DomainException("STRATEGY_NOT_FOUND", "检索策略不存在：" + strategyCode));
        } else {
            base = new SearchStrategyConfig(
                    null, "clip-behavior-default", "Clip 行为默认双路",
                    false, true, true, "caption_zh,tags_text", FulltextMatchMode.MATCH_ANY,
                    100, FusionMethod.WEIGHTED_RRF, 60, 0.0, 0.6, 0.4,
                    false, null, 30, true, false, "", null, null
            );
        }
        boolean enableText = override != null && override.enableTextVec() != null
                ? override.enableTextVec()
                : (notBlank(strategyCode) ? base.enableTextVec() : true);
        boolean enableFulltext = override != null && override.enableFulltext() != null
                ? override.enableFulltext()
                : (notBlank(strategyCode) ? base.enableFulltext() : true);
        boolean explicitBothOff = override != null
                && Boolean.FALSE.equals(override.enableTextVec())
                && Boolean.FALSE.equals(override.enableFulltext());
        if (!enableText && !enableFulltext && !explicitBothOff) {
            enableText = true;
            enableFulltext = true;
        }
        String ftFields = override != null && notBlank(override.fulltextFields())
                ? override.fulltextFields()
                : (notBlank(base.fulltextFields()) ? base.fulltextFields() : "caption_zh,tags_text");
        double wText = override != null && override.weightTextVec() != null
                ? override.weightTextVec()
                : (base.weightTextVec() > 0 ? base.weightTextVec() : 0.6);
        double wFulltext = override != null && override.weightFulltext() != null
                ? override.weightFulltext()
                : (base.weightFulltext() > 0 ? base.weightFulltext() : 0.4);
        return new SearchStrategyConfig(
                base.id(), base.code(), base.name(),
                false, enableText, enableFulltext,
                ftFields,
                override != null && override.fulltextMatchMode() != null ? override.fulltextMatchMode() : base.fulltextMatchMode(),
                override != null && override.recallTopK() != null ? override.recallTopK() : base.recallTopK(),
                override != null && override.fusionMethod() != null ? override.fusionMethod() : base.fusionMethod(),
                override != null && override.rrfK() != null ? override.rrfK() : base.rrfK(),
                0.0, wText, wFulltext,
                override != null && override.rerankEnabled() != null ? override.rerankEnabled() : base.rerankEnabled(),
                override != null && override.rerankerModelId() != null ? override.rerankerModelId() : base.rerankerModelId(),
                override != null && override.rerankTopK() != null ? override.rerankTopK() : base.rerankTopK(),
                override != null && override.rerankFailOpen() != null ? override.rerankFailOpen() : base.rerankFailOpen(),
                base.isDefault(), base.description(), base.createdAt(), base.updatedAt()
        );
    }

    private ResolvedIndex resolveFrameIndexForClips(String frameIndexCode, ResolvedIndex clipResolved) {
        if (notBlank(frameIndexCode)) {
            return resolveIndex(frameIndexCode);
        }
        Optional<RetrievalIndexConfig> preferred = repo.findIndexByCode("selectdb-front-wide-qwen3");
        if (preferred.isPresent() && preferred.get().enabled()
                && !preferred.get().code().equals(clipResolved.index().code())) {
            return resolveIndex(preferred.get().code());
        }
        return repo.listIndexes().stream()
                .filter(RetrievalIndexConfig::enabled)
                .filter(idx -> idx.datasourceId().equals(clipResolved.datasource().id()))
                .filter(idx -> !idx.collectionOrTable().equals(clipResolved.index().collectionOrTable()))
                .findFirst()
                .map(idx -> resolveIndex(idx.code()))
                .orElse(null);
    }

    private ScalarFilter effectiveFilter(ScalarFilter reqFilter, RetrievalIndexConfig idx) {
        ScalarFilter base = reqFilter == null ? ScalarFilter.empty() : reqFilter;
        return base.withEmbeddingVerIfBlank(idx.embeddingVerFilter());
    }

    private int clampTopK(Integer topK) {
        int val = topK == null || topK <= 0 ? defaultTopK : topK;
        return Math.min(val, maxTopK);
    }

    private List<String> parseFulltextFields(String raw) {
        if (!notBlank(raw)) return List.of("caption_zh");
        return Arrays.stream(raw.split(","))
                .map(String::trim)
                .filter(SearchApplicationService::notBlank)
                .toList();
    }

    private void recordHistory(
            String type, String indexCodes, SearchStrategyConfig strategy,
            String queryText, String imageHint, ScalarFilter filter,
            int count, SearchLatencyBreakdown latency, String userId
    ) {
        if (!historyEnabled) return;
        try {
            repo.insertHistory(new SearchHistoryRecord(
                    null, userId, type, indexCodes,
                    strategy == null ? "" : nonNull(strategy.code()),
                    strategy == null ? "{}" : json.writeValueAsString(strategy),
                    queryText, imageHint,
                    filter == null ? "{}" : json.writeValueAsString(filter),
                    count, latency.totalMs(), json.writeValueAsString(latency), null
            ));
        } catch (Exception ex) {
            // 历史写失败不影响本次检索返回，但必须能在日志里看见（列宽、库不可用都是静默丢数据）
            log.warn("检索历史落库失败 type={} userId={}: {}", type, userId, ex.getMessage());
        }
    }

    private TimedHits timed(java.util.function.Supplier<List<ChannelHit>> supplier) {
        long start = System.currentTimeMillis();
        List<ChannelHit> hits = supplier.get();
        return new TimedHits(hits, System.currentTimeMillis() - start);
    }

    private <T> T unwrap(CompletableFuture<T> future) {
        try {
            return future.join();
        } catch (CompletionException ex) {
            if (ex.getCause() instanceof DomainException de) {
                throw de;
            }
            throw new DomainException("SEARCH_EXECUTION_ERROR",
                    ex.getCause() == null ? ex.getMessage() : ex.getCause().getMessage());
        }
    }

    private record ResolvedIndex(
            RetrievalIndexConfig index,
            VectorDatasourceConfig datasource,
            EmbeddingModelConfig imageModel,
            EmbeddingModelConfig textModel,
            ObjectStorageConfig storage,
            FieldMapping mapping
    ) {}

    private record TimedHits(List<ChannelHit> hits, long latencyMs) {}

    // ==================== DTO Records ====================

    public record StrategyOverride(
            Boolean enableImageVec, Boolean enableTextVec, Boolean enableFulltext,
            String fulltextFields, FulltextMatchMode fulltextMatchMode, Integer recallTopK,
            FusionMethod fusionMethod, Integer rrfK,
            Double weightImageVec, Double weightTextVec, Double weightFulltext,
            Boolean rerankEnabled, Long rerankerModelId, Integer rerankTopK, Boolean rerankFailOpen
    ) {}

    public record TextSearchRequest(
            String indexCode,
            String strategyCode,
            StrategyOverride strategyOverride,
            String queryText,
            String instruction,
            ScalarFilter filter,
            Integer topK
    ) {}

    public record ImageSearchRequest(
            String indexCode,
            String imageBase64,
            String imageUrl,
            String frameUri,
            String queryText,
            String instruction,
            ScalarFilter filter,
            Integer topK
    ) {}

    public record SearchResponse(
            String indexCode,
            String indexName,
            String engineType,
            String embeddingModelCode,
            String storageCode,
            SearchStrategyConfig appliedStrategy,
            List<FusedResultItem> items,
            Map<SearchChannel, Integer> channelRecallCounts,
            SearchLatencyBreakdown latency,
            List<String> warnings
    ) {}

    public record ClipSearchRequest(
            String indexCode,
            String frameIndexCode,
            String strategyCode,
            StrategyOverride strategyOverride,
            String queryText,
            String instruction,
            ScalarFilter filter,
            Integer topK,
            String userId
    ) {}

    public record ClipSearchItem(
            String docKey,
            int finalRank,
            double finalScore,
            double fusedScore,
            Double rerankScore,
            Integer rankDelta,
            FrameDocument clip,
            Map<SearchChannel, ChannelScoreDetail> channelScores,
            List<FrameDocument> frames
    ) {}

    public record ClipSearchResponse(
            String indexCode,
            String indexName,
            String engineType,
            String embeddingModelCode,
            String storageCode,
            SearchStrategyConfig appliedStrategy,
            List<ClipSearchItem> items,
            Map<SearchChannel, Integer> channelRecallCounts,
            SearchLatencyBreakdown latency,
            List<String> warnings
    ) {}

    public record CompareVariant(
            String label,
            String indexCode,
            String strategyCode,
            StrategyOverride strategyOverride,
            String instruction
    ) {}

    public record CompareRequest(
            String mode, // TEXT_TO_IMAGE | IMAGE_TO_IMAGE
            String queryText,
            String imageBase64,
            String imageUrl,
            String frameUri,
            ScalarFilter filter,
            Integer topK,
            List<CompareVariant> variants
    ) {}

    public record CompareVariantResult(
            String label,
            SearchResponse response
    ) {}

    public record PairwiseOverlap(
            String leftLabel,
            String rightLabel,
            CompareOverlap overlap
    ) {}

    public record CompareResponse(
            String mode,
            List<CompareVariantResult> variants,
            List<PairwiseOverlap> overlaps,
            long totalMs
    ) {}

    private static boolean notBlank(String s) {
        return s != null && !s.isBlank();
    }

    private static String nonNull(String s) {
        return s == null ? "" : s;
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static String orDefault(String val, String def) {
        return val != null ? val : def;
    }
}
