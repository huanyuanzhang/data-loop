package com.deepway.mining.application;

import com.deepway.mining.domain.MiningDomain.ChannelHit;
import com.deepway.mining.domain.MiningDomain.EmbeddingModelConfig;
import com.deepway.mining.domain.MiningDomain.EmbeddingProviderType;
import com.deepway.mining.domain.MiningDomain.EngineType;
import com.deepway.mining.domain.MiningDomain.FieldMapping;
import com.deepway.mining.domain.MiningDomain.FrameDocument;
import com.deepway.mining.domain.MiningDomain.FulltextMatchMode;
import com.deepway.mining.domain.MiningDomain.ObjectStorageConfig;
import com.deepway.mining.domain.MiningDomain.RerankerModelConfig;
import com.deepway.mining.domain.MiningDomain.RetrievalIndexConfig;
import com.deepway.mining.domain.MiningDomain.ScalarFilter;
import com.deepway.mining.domain.MiningDomain.SearchChannel;
import com.deepway.mining.domain.MiningDomain.SearchHistoryRecord;
import com.deepway.mining.domain.MiningDomain.SearchStrategyConfig;
import com.deepway.mining.domain.MiningDomain.VectorDatasourceConfig;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * 应用层对外端口定义（Hexagonal / DDD Ports），实现均位于 mining-infrastructure。
 */
public final class Ports {
    private Ports() {}

    public interface SecretVault {
        String encrypt(String plaintext);
        String decrypt(String ciphertext);
    }

    public record ConnectionCheckResult(boolean ok, String message, long latencyMs, List<String> details) {}

    public record ClipCameraKey(String clipId, String cameraView) {
        public String compositeKey() {
            return (clipId == null ? "" : clipId) + "|" + (cameraView == null ? "" : cameraView);
        }
    }

    public interface VectorEnginePort {
        EngineType engineType();

        ConnectionCheckResult testConnection(VectorDatasourceConfig datasource);

        List<String> listCollectionsOrTables(VectorDatasourceConfig datasource);

        List<ChannelHit> searchDenseVector(
                VectorDatasourceConfig datasource,
                RetrievalIndexConfig index,
                FieldMapping mapping,
                SearchChannel channel,
                String vectorField,
                List<Float> queryVector,
                ScalarFilter filter,
                int topK
        );

        List<ChannelHit> searchFulltext(
                VectorDatasourceConfig datasource,
                RetrievalIndexConfig index,
                FieldMapping mapping,
                List<String> textFields,
                String queryText,
                FulltextMatchMode matchMode,
                ScalarFilter filter,
                int topK
        );

        default Map<String, List<FrameDocument>> fetchFramesByClips(
                VectorDatasourceConfig datasource,
                String frameTable,
                FieldMapping frameMapping,
                List<ClipCameraKey> keys
        ) {
            return Map.of();
        }
    }

    public record EmbeddingRequest(
            String text,
            String imageBase64,
            String imageUrl,
            String instruction,
            int dimension,
            boolean normalize
    ) {}

    public record EmbeddingResult(
            List<Float> vector,
            int dimension,
            long latencyMs
    ) {}

    public interface EmbeddingClientPort {
        EmbeddingProviderType providerType();

        EmbeddingResult embed(EmbeddingModelConfig model, EmbeddingRequest request);
    }

    public record RerankCandidate(
            String docKey,
            String text,
            String imageBase64
    ) {}

    public record RerankScore(
            String docKey,
            double score
    ) {}

    public interface RerankerClientPort {
        List<RerankScore> rerank(RerankerModelConfig model, String queryText, List<RerankCandidate> candidates);
    }

    public record MediaContent(byte[] bytes, String contentType) {}

    public interface MediaStoragePort {
        MediaContent readFrame(ObjectStorageConfig storage, String uri, Integer targetWidth);

        ConnectionCheckResult testConnection(ObjectStorageConfig storage);
    }

    public interface MetadataRepository {
        // Object Storage
        List<ObjectStorageConfig> listStorages();
        Optional<ObjectStorageConfig> findStorageById(Long id);
        Optional<ObjectStorageConfig> findStorageByCode(String code);
        ObjectStorageConfig insertStorage(ObjectStorageConfig config);
        void updateStorage(ObjectStorageConfig config);
        void deleteStorage(Long id);

        // Vector Datasource
        List<VectorDatasourceConfig> listDatasources();
        Optional<VectorDatasourceConfig> findDatasourceById(Long id);
        Optional<VectorDatasourceConfig> findDatasourceByCode(String code);
        VectorDatasourceConfig insertDatasource(VectorDatasourceConfig config);
        void updateDatasource(VectorDatasourceConfig config);
        void updateDatasourceCheckStatus(Long id, String status, String message, Instant checkedAt);
        void deleteDatasource(Long id);

        // Embedding Model
        List<EmbeddingModelConfig> listEmbeddingModels();
        Optional<EmbeddingModelConfig> findEmbeddingModelById(Long id);
        Optional<EmbeddingModelConfig> findEmbeddingModelByCode(String code);
        EmbeddingModelConfig insertEmbeddingModel(EmbeddingModelConfig config);
        void updateEmbeddingModel(EmbeddingModelConfig config);
        void deleteEmbeddingModel(Long id);

        // Reranker Model
        List<RerankerModelConfig> listRerankerModels();
        Optional<RerankerModelConfig> findRerankerModelById(Long id);
        Optional<RerankerModelConfig> findRerankerModelByCode(String code);
        RerankerModelConfig insertRerankerModel(RerankerModelConfig config);
        void updateRerankerModel(RerankerModelConfig config);
        void deleteRerankerModel(Long id);

        // Retrieval Index
        List<RetrievalIndexConfig> listIndexes();
        Optional<RetrievalIndexConfig> findIndexById(Long id);
        Optional<RetrievalIndexConfig> findIndexByCode(String code);
        RetrievalIndexConfig insertIndex(RetrievalIndexConfig config);
        void updateIndex(RetrievalIndexConfig config);
        void deleteIndex(Long id);

        // Search Strategy
        List<SearchStrategyConfig> listStrategies();
        Optional<SearchStrategyConfig> findStrategyById(Long id);
        Optional<SearchStrategyConfig> findStrategyByCode(String code);
        Optional<SearchStrategyConfig> findDefaultStrategy();
        SearchStrategyConfig insertStrategy(SearchStrategyConfig config);
        void updateStrategy(SearchStrategyConfig config);
        void clearDefaultStrategy();
        void deleteStrategy(Long id);

        // Search History
        void insertHistory(SearchHistoryRecord record);

        /** userId 为 null / 空串时不按用户过滤（本地调试看全部）。 */
        List<SearchHistoryRecord> listHistory(int offset, int limit, String userId);

        long countHistory(String userId);

        Optional<SearchHistoryRecord> findHistoryById(Long id);
    }
}
