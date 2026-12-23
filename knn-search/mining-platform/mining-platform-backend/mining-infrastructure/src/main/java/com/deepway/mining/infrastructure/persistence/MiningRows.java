package com.deepway.mining.infrastructure.persistence;

import java.time.Instant;

/**
 * MyBatis 映射行对象（严格对照 V1~V3 迁移脚本后的表结构）。
 */
public final class MiningRows {
    private MiningRows() {}

    public static class StorageRow {
        public Long id;
        public String code;
        public String name;
        public String storageType;
        public String endpoint;
        public String region;
        public String defaultBucket;
        public String accessKey;
        public String secretKeyCipher;
        public String description;
        public boolean enabled;
        public Instant createdAt;
        public Instant updatedAt;
    }

    public static class DatasourceRow {
        public Long id;
        public String code;
        public String name;
        public String engineType;
        public String host;
        public int port;
        public String databaseName;
        public String username;
        public String passwordCipher;
        public String extraConfigJson;
        public String description;
        public boolean enabled;
        public String lastCheckStatus;
        public String lastCheckMessage;
        public Instant lastCheckedAt;
        public Instant createdAt;
        public Instant updatedAt;
    }

    public static class EmbeddingModelRow {
        public Long id;
        public String code;
        public String name;
        public String providerType;
        public String endpointUrl;
        public String modelName;
        public String apiKeyCipher;
        public String modalities;
        public int dimension;
        public boolean normalize;
        public String defaultTextInstruction;
        public String defaultImageInstruction;
        public int timeoutMs;
        public String extraConfigJson;
        public String description;
        public boolean enabled;
        public Instant createdAt;
        public Instant updatedAt;
    }

    public static class RerankerModelRow {
        public Long id;
        public String code;
        public String name;
        public String providerType;
        public String endpointUrl;
        public String modelName;
        public String apiKeyCipher;
        public String inputMode;
        public int timeoutMs;
        public String extraConfigJson;
        public String description;
        public boolean enabled;
        public Instant createdAt;
        public Instant updatedAt;
    }

    public static class RetrievalIndexRow {
        public Long id;
        public String code;
        public String name;
        public Long datasourceId;
        public String collectionOrTable;
        public String embeddingVerFilter;
        public Long imageEmbeddingModelId;
        public Long textEmbeddingModelId;
        public Long storageId;
        public String fieldMappingJson;
        public String description;
        public boolean enabled;
        public Instant createdAt;
        public Instant updatedAt;
    }

    public static class SearchStrategyRow {
        public Long id;
        public String code;
        public String name;
        public boolean enableImageVec;
        public boolean enableTextVec;
        public boolean enableFulltext;
        public String fulltextFields;
        public String fulltextMatchMode;
        public int recallTopK;
        public String fusionMethod;
        public int rrfK;
        public double weightImageVec;
        public double weightTextVec;
        public double weightFulltext;
        public boolean rerankEnabled;
        public Long rerankerModelId;
        public int rerankTopK;
        public boolean rerankFailOpen;
        public boolean isDefault;
        public String description;
        public Instant createdAt;
        public Instant updatedAt;
    }

    public static class SearchHistoryRow {
        public Long id;
        public String userId;
        public String searchType;
        public String indexCodes;
        public String strategyCode;
        public String strategySnapshotJson;
        public String queryText;
        public String queryImageHint;
        public String filterJson;
        public int resultCount;
        public long totalLatencyMs;
        public String latencyBreakdownJson;
        public Instant createdAt;
    }
}
