package com.deepway.mining.domain;

import java.time.Instant;
import java.util.List;
import java.util.Map;

/**
 * 挖掘平台核心领域模型（零外部框架依赖，参照 ml-workspace-domain 风格）。
 */
public final class MiningDomain {
    private MiningDomain() {}

    public enum EngineType {
        SELECTDB,
        MILVUS
    }

    public enum StorageType {
        BOS,
        OSS
    }

    public enum EmbeddingProviderType {
        QWEN3_VL_HTTP,
        OPENAI_COMPAT
    }

    public enum RerankerProviderType {
        QWEN3_VL_RERANKER,
        COHERE_COMPAT,
        CUSTOM_HTTP
    }

    public enum RerankerInputMode {
        IMAGE_TEXT,
        TEXT_ONLY
    }

    public enum FusionMethod {
        WEIGHTED_RRF,
        MINMAX_WEIGHTED
    }

    public enum FulltextMatchMode {
        MATCH_ANY,
        MATCH_ALL,
        MATCH_PHRASE
    }

    public enum SearchChannel {
        IMAGE_VEC,
        TEXT_VEC,
        FULLTEXT_BM25
    }

    public static class DomainException extends RuntimeException {
        private final String code;
        private final Object details;

        public DomainException(String code, String message) {
            this(code, message, null);
        }

        public DomainException(String code, String message, Object details) {
            super(message);
            this.code = code;
            this.details = details;
        }

        public String code() {
            return code;
        }

        public Object details() {
            return details;
        }
    }

    public record ObjectStorageConfig(
            Long id,
            String code,
            String name,
            StorageType storageType,
            String endpoint,
            String region,
            String defaultBucket,
            String accessKey,
            String secretKeyCipher,
            String description,
            boolean enabled,
            Instant createdAt,
            Instant updatedAt
    ) {
        public boolean hasSecretKey() {
            return secretKeyCipher != null && !secretKeyCipher.isBlank();
        }
    }

    public record VectorDatasourceConfig(
            Long id,
            String code,
            String name,
            EngineType engineType,
            String host,
            int port,
            String databaseName,
            String username,
            String passwordCipher,
            String extraConfigJson,
            String description,
            boolean enabled,
            String lastCheckStatus,
            String lastCheckMessage,
            Instant lastCheckedAt,
            Instant createdAt,
            Instant updatedAt
    ) {
        public boolean hasPassword() {
            return passwordCipher != null && !passwordCipher.isBlank();
        }
    }

    public record EmbeddingModelConfig(
            Long id,
            String code,
            String name,
            EmbeddingProviderType providerType,
            String endpointUrl,
            String modelName,
            String apiKeyCipher,
            String modalities,
            int dimension,
            boolean normalize,
            String defaultTextInstruction,
            String defaultImageInstruction,
            int timeoutMs,
            String extraConfigJson,
            String description,
            boolean enabled,
            Instant createdAt,
            Instant updatedAt
    ) {
        public boolean hasApiKey() {
            return apiKeyCipher != null && !apiKeyCipher.isBlank();
        }
    }

    public record RerankerModelConfig(
            Long id,
            String code,
            String name,
            RerankerProviderType providerType,
            String endpointUrl,
            String modelName,
            String apiKeyCipher,
            RerankerInputMode inputMode,
            int timeoutMs,
            String extraConfigJson,
            String description,
            boolean enabled,
            Instant createdAt,
            Instant updatedAt
    ) {
        public boolean hasApiKey() {
            return apiKeyCipher != null && !apiKeyCipher.isBlank();
        }
    }

    /**
     * 物理字段映射（默认对齐 selectdb_ad_mining_frame.sql / dwd_mining_clip_frame_di 与 milvus_ad_poc.py）。
     */
    public record FieldMapping(
            String idField,
            String frameTsField,
            String clipIdField,
            String cameraViewField,
            String frameIdField,
            String frameOffsetMsField,
            String storageTypeField,
            String frameUriField,
            String vehicleIdField,
            String cityField,
            String clipUriField,
            String egoSpeedField,
            String hasTakeoverField,
            String labeledField,
            String embeddingVerField,
            String tagsField,
            String tagsTextField,
            String captionZhField,
            String sceneField,
            String imageVecField,
            String textVecField,
            String bm25Field,
            String clipStartTsField,
            String clipEndTsField
    ) {
        public static FieldMapping defaultsFor(EngineType engineType) {
            if (engineType == EngineType.MILVUS) {
                return new FieldMapping(
                        "id", "", "clip_id", "camera_view", "frame_id",
                        "", "", "frame_uri", "vehicle_id", "city", "",
                        "ego_speed", "has_takeover", "labeled", "embedding_ver",
                        "", "", "caption_zh", "",
                        "image_vec", "text_vec", "caption_bm25",
                        "", ""
                );
            }
            return new FieldMapping(
                    "", "frame_ts", "clip_id", "camera_view", "frame_id",
                    "frame_offset_ms", "storage_type", "frame_uri", "vehicle_id", "city", "clip_uri",
                    "ego_speed", "has_takeover", "labeled", "embedding_ver",
                    "tags", "tags_text", "caption_zh", "scene",
                    "image_vec", "text_vec", "caption_zh",
                    "clip_start_ts", "clip_end_ts"
            );
        }
    }

    public record RetrievalIndexConfig(
            Long id,
            String code,
            String name,
            Long datasourceId,
            String collectionOrTable,
            String embeddingVerFilter,
            Long imageEmbeddingModelId,
            Long textEmbeddingModelId,
            Long storageId,
            String fieldMappingJson,
            String description,
            boolean enabled,
            Instant createdAt,
            Instant updatedAt
    ) {}

    public record SearchStrategyConfig(
            Long id,
            String code,
            String name,
            boolean enableImageVec,
            boolean enableTextVec,
            boolean enableFulltext,
            String fulltextFields,
            FulltextMatchMode fulltextMatchMode,
            int recallTopK,
            FusionMethod fusionMethod,
            int rrfK,
            double weightImageVec,
            double weightTextVec,
            double weightFulltext,
            boolean rerankEnabled,
            Long rerankerModelId,
            int rerankTopK,
            boolean rerankFailOpen,
            boolean isDefault,
            String description,
            Instant createdAt,
            Instant updatedAt
    ) {
        public void validate() {
            if (!enableImageVec && !enableTextVec && !enableFulltext) {
                throw new DomainException("INVALID_STRATEGY", "至少启用一路检索通道（图向量 / 文本向量 / 中文分词）");
            }
            if (recallTopK < 1 || recallTopK > 2000) {
                throw new DomainException("INVALID_STRATEGY", "单路召回 recallTopK 需在 1 ~ 2000 之间");
            }
            if (rrfK < 1 || rrfK > 1000) {
                throw new DomainException("INVALID_STRATEGY", "RRF 常数 k 需在 1 ~ 1000 之间");
            }
            if (weightImageVec < 0 || weightTextVec < 0 || weightFulltext < 0) {
                throw new DomainException("INVALID_STRATEGY", "通道权重不能为负数");
            }
            double activeWeight = (enableImageVec ? weightImageVec : 0.0)
                    + (enableTextVec ? weightTextVec : 0.0)
                    + (enableFulltext ? weightFulltext : 0.0);
            if (activeWeight <= 0.0) {
                throw new DomainException("INVALID_STRATEGY", "已启用通道的权重之和必须大于 0");
            }
        }
    }

    /**
     * startTime/endTime 过滤帧采集时间（frame_ts），clipStartTime/clipEndTime 过滤片段起始时间
     * （clip_start_ts，Clip 表按天分区，靠它做分区裁剪）——两者语义不同，不可合并。
     */
    public record ScalarFilter(
            String startTime,
            String endTime,
            String clipId,
            List<String> cameraViews,
            List<String> cities,
            String vehicleId,
            Double minSpeed,
            Double maxSpeed,
            Boolean hasTakeover,
            Boolean labeled,
            String embeddingVer,
            List<String> tags,
            String weather,
            String lighting,
            String roadType,
            Map<String, String> extraScene,
            String clipStartTime,
            String clipEndTime
    ) {
        public static ScalarFilter empty() {
            return new ScalarFilter(null, null, null, null, null, null, null, null,
                    null, null, null, null, null, null, null, null, null, null);
        }

        public ScalarFilter withEmbeddingVerIfBlank(String ver) {
            if ((embeddingVer != null && !embeddingVer.isBlank()) || ver == null || ver.isBlank()) {
                return this;
            }
            return new ScalarFilter(
                    startTime, endTime, clipId, cameraViews, cities, vehicleId,
                    minSpeed, maxSpeed, hasTakeover, labeled, ver,
                    tags, weather, lighting, roadType, extraScene,
                    clipStartTime, clipEndTime
            );
        }
    }

    public record FrameDocument(
            String docKey,
            String frameTs,
            String clipId,
            String cameraView,
            String frameId,
            Integer frameOffsetMs,
            String storageType,
            String frameUri,
            String vehicleId,
            String city,
            String clipUri,
            Double egoSpeed,
            Boolean hasTakeover,
            Boolean labeled,
            String embeddingVer,
            List<String> tags,
            String captionZh,
            Map<String, Object> scene,
            String clipStartTs,
            String clipEndTs
    ) {}

    public record ChannelHit(
            SearchChannel channel,
            int rank,
            double rawScore,
            FrameDocument document
    ) {}

    public record ChannelScoreDetail(
            SearchChannel channel,
            int rank,
            double rawScore,
            double normalizedScore,
            double contribution
    ) {}

    public record FusedResultItem(
            String docKey,
            int finalRank,
            double finalScore,
            double fusedScore,
            Double rerankScore,
            Integer rankDelta,
            FrameDocument document,
            Map<SearchChannel, ChannelScoreDetail> channelScores
    ) {}

    public record SearchLatencyBreakdown(
            long imageEmbedMs,
            long textEmbedMs,
            long imageVecRecallMs,
            long textVecRecallMs,
            long fulltextRecallMs,
            long fusionMs,
            long rerankMs,
            long totalMs
    ) {}

    public record SearchHistoryRecord(
            Long id,
            String userId,
            String searchType,
            String indexCodes,
            String strategyCode,
            String strategySnapshotJson,
            String queryText,
            String queryImageHint,
            String filterJson,
            int resultCount,
            long totalLatencyMs,
            String latencyBreakdownJson,
            Instant createdAt
    ) {}
}
