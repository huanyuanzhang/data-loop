package com.deepway.mining.infrastructure.persistence;

import com.deepway.mining.application.Ports.MetadataRepository;
import com.deepway.mining.domain.MiningDomain.*;
import com.deepway.mining.infrastructure.persistence.MiningRows.*;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

@Repository
public class MyBatisMetadataRepository implements MetadataRepository {
    private final MiningSqlMapper mapper;

    public MyBatisMetadataRepository(MiningSqlMapper mapper) {
        this.mapper = mapper;
    }

    // ==================== Storage ====================

    @Override
    public List<ObjectStorageConfig> listStorages() {
        return mapper.listStorages().stream().map(MyBatisMetadataRepository::toStorage).toList();
    }

    @Override
    public Optional<ObjectStorageConfig> findStorageById(Long id) {
        return Optional.ofNullable(mapper.findStorageById(id)).map(MyBatisMetadataRepository::toStorage);
    }

    @Override
    public Optional<ObjectStorageConfig> findStorageByCode(String code) {
        return Optional.ofNullable(mapper.findStorageByCode(code)).map(MyBatisMetadataRepository::toStorage);
    }

    @Override
    public ObjectStorageConfig insertStorage(ObjectStorageConfig config) {
        StorageRow row = fromStorage(config);
        mapper.insertStorage(row);
        return findStorageById(row.id).orElseThrow();
    }

    @Override
    public void updateStorage(ObjectStorageConfig config) {
        mapper.updateStorage(fromStorage(config));
    }

    @Override
    public void deleteStorage(Long id) {
        mapper.deleteStorage(id);
    }

    // ==================== Datasource ====================

    @Override
    public List<VectorDatasourceConfig> listDatasources() {
        return mapper.listDatasources().stream().map(MyBatisMetadataRepository::toDatasource).toList();
    }

    @Override
    public Optional<VectorDatasourceConfig> findDatasourceById(Long id) {
        return Optional.ofNullable(mapper.findDatasourceById(id)).map(MyBatisMetadataRepository::toDatasource);
    }

    @Override
    public Optional<VectorDatasourceConfig> findDatasourceByCode(String code) {
        return Optional.ofNullable(mapper.findDatasourceByCode(code)).map(MyBatisMetadataRepository::toDatasource);
    }

    @Override
    public VectorDatasourceConfig insertDatasource(VectorDatasourceConfig config) {
        DatasourceRow row = fromDatasource(config);
        mapper.insertDatasource(row);
        return findDatasourceById(row.id).orElseThrow();
    }

    @Override
    public void updateDatasource(VectorDatasourceConfig config) {
        mapper.updateDatasource(fromDatasource(config));
    }

    @Override
    public void updateDatasourceCheckStatus(Long id, String status, String message, Instant checkedAt) {
        mapper.updateDatasourceCheckStatus(id, status, message == null ? "" : message, checkedAt);
    }

    @Override
    public void deleteDatasource(Long id) {
        mapper.deleteDatasource(id);
    }

    // ==================== Embedding Model ====================

    @Override
    public List<EmbeddingModelConfig> listEmbeddingModels() {
        return mapper.listEmbeddingModels().stream().map(MyBatisMetadataRepository::toEmbeddingModel).toList();
    }

    @Override
    public Optional<EmbeddingModelConfig> findEmbeddingModelById(Long id) {
        return Optional.ofNullable(mapper.findEmbeddingModelById(id)).map(MyBatisMetadataRepository::toEmbeddingModel);
    }

    @Override
    public Optional<EmbeddingModelConfig> findEmbeddingModelByCode(String code) {
        return Optional.ofNullable(mapper.findEmbeddingModelByCode(code)).map(MyBatisMetadataRepository::toEmbeddingModel);
    }

    @Override
    public EmbeddingModelConfig insertEmbeddingModel(EmbeddingModelConfig config) {
        EmbeddingModelRow row = fromEmbeddingModel(config);
        mapper.insertEmbeddingModel(row);
        return findEmbeddingModelById(row.id).orElseThrow();
    }

    @Override
    public void updateEmbeddingModel(EmbeddingModelConfig config) {
        mapper.updateEmbeddingModel(fromEmbeddingModel(config));
    }

    @Override
    public void deleteEmbeddingModel(Long id) {
        mapper.deleteEmbeddingModel(id);
    }

    // ==================== Reranker Model ====================

    @Override
    public List<RerankerModelConfig> listRerankerModels() {
        return mapper.listRerankerModels().stream().map(MyBatisMetadataRepository::toRerankerModel).toList();
    }

    @Override
    public Optional<RerankerModelConfig> findRerankerModelById(Long id) {
        return Optional.ofNullable(mapper.findRerankerModelById(id)).map(MyBatisMetadataRepository::toRerankerModel);
    }

    @Override
    public Optional<RerankerModelConfig> findRerankerModelByCode(String code) {
        return Optional.ofNullable(mapper.findRerankerModelByCode(code)).map(MyBatisMetadataRepository::toRerankerModel);
    }

    @Override
    public RerankerModelConfig insertRerankerModel(RerankerModelConfig config) {
        RerankerModelRow row = fromRerankerModel(config);
        mapper.insertRerankerModel(row);
        return findRerankerModelById(row.id).orElseThrow();
    }

    @Override
    public void updateRerankerModel(RerankerModelConfig config) {
        mapper.updateRerankerModel(fromRerankerModel(config));
    }

    @Override
    public void deleteRerankerModel(Long id) {
        mapper.deleteRerankerModel(id);
    }

    // ==================== Retrieval Index ====================

    @Override
    public List<RetrievalIndexConfig> listIndexes() {
        return mapper.listIndexes().stream().map(MyBatisMetadataRepository::toIndex).toList();
    }

    @Override
    public Optional<RetrievalIndexConfig> findIndexById(Long id) {
        return Optional.ofNullable(mapper.findIndexById(id)).map(MyBatisMetadataRepository::toIndex);
    }

    @Override
    public Optional<RetrievalIndexConfig> findIndexByCode(String code) {
        return Optional.ofNullable(mapper.findIndexByCode(code)).map(MyBatisMetadataRepository::toIndex);
    }

    @Override
    public RetrievalIndexConfig insertIndex(RetrievalIndexConfig config) {
        RetrievalIndexRow row = fromIndex(config);
        mapper.insertIndex(row);
        return findIndexById(row.id).orElseThrow();
    }

    @Override
    public void updateIndex(RetrievalIndexConfig config) {
        mapper.updateIndex(fromIndex(config));
    }

    @Override
    public void deleteIndex(Long id) {
        mapper.deleteIndex(id);
    }

    // ==================== Search Strategy ====================

    @Override
    public List<SearchStrategyConfig> listStrategies() {
        return mapper.listStrategies().stream().map(MyBatisMetadataRepository::toStrategy).toList();
    }

    @Override
    public Optional<SearchStrategyConfig> findStrategyById(Long id) {
        return Optional.ofNullable(mapper.findStrategyById(id)).map(MyBatisMetadataRepository::toStrategy);
    }

    @Override
    public Optional<SearchStrategyConfig> findStrategyByCode(String code) {
        return Optional.ofNullable(mapper.findStrategyByCode(code)).map(MyBatisMetadataRepository::toStrategy);
    }

    @Override
    public Optional<SearchStrategyConfig> findDefaultStrategy() {
        return Optional.ofNullable(mapper.findDefaultStrategy()).map(MyBatisMetadataRepository::toStrategy);
    }

    @Override
    public SearchStrategyConfig insertStrategy(SearchStrategyConfig config) {
        SearchStrategyRow row = fromStrategy(config);
        mapper.insertStrategy(row);
        return findStrategyById(row.id).orElseThrow();
    }

    @Override
    public void updateStrategy(SearchStrategyConfig config) {
        mapper.updateStrategy(fromStrategy(config));
    }

    @Override
    public void clearDefaultStrategy() {
        mapper.clearDefaultStrategy();
    }

    @Override
    public void deleteStrategy(Long id) {
        mapper.deleteStrategy(id);
    }

    // ==================== Search History ====================

    @Override
    public void insertHistory(SearchHistoryRecord record) {
        SearchHistoryRow row = new SearchHistoryRow();
        // 显式传 NULL 会绕过列默认值并撞上 NOT NULL，这里统一兜底
        row.userId = blankTo(record.userId(), "anonymous");
        row.searchType = record.searchType();
        row.indexCodes = record.indexCodes();
        row.strategyCode = nonNull(record.strategyCode());
        row.strategySnapshotJson = nonNullJson(record.strategySnapshotJson());
        row.queryText = nonNull(record.queryText());
        row.queryImageHint = nonNull(record.queryImageHint());
        row.filterJson = nonNullJson(record.filterJson());
        row.resultCount = record.resultCount();
        row.totalLatencyMs = record.totalLatencyMs();
        row.latencyBreakdownJson = nonNullJson(record.latencyBreakdownJson());
        mapper.insertHistory(row);
    }

    @Override
    public List<SearchHistoryRecord> listHistory(int offset, int limit, String userId) {
        return mapper.listHistory(offset, limit, blankToNull(userId)).stream()
                .map(MyBatisMetadataRepository::toHistory).toList();
    }

    @Override
    public long countHistory(String userId) {
        return mapper.countHistory(blankToNull(userId));
    }

    @Override
    public Optional<SearchHistoryRecord> findHistoryById(Long id) {
        SearchHistoryRow row = mapper.findHistoryById(id);
        return row == null ? Optional.empty() : Optional.of(toHistory(row));
    }

    // ==================== Mappers ====================

    private static ObjectStorageConfig toStorage(StorageRow r) {
        return new ObjectStorageConfig(
                r.id, r.code, r.name, StorageType.valueOf(r.storageType),
                r.endpoint, nonNull(r.region), nonNull(r.defaultBucket),
                nonNull(r.accessKey), r.secretKeyCipher, nonNull(r.description),
                r.enabled, r.createdAt, r.updatedAt
        );
    }

    private static StorageRow fromStorage(ObjectStorageConfig c) {
        StorageRow r = new StorageRow();
        r.id = c.id();
        r.code = c.code();
        r.name = c.name();
        r.storageType = c.storageType().name();
        r.endpoint = c.endpoint();
        r.region = nonNull(c.region());
        r.defaultBucket = nonNull(c.defaultBucket());
        r.accessKey = nonNull(c.accessKey());
        r.secretKeyCipher = c.secretKeyCipher();
        r.description = nonNull(c.description());
        r.enabled = c.enabled();
        return r;
    }

    private static VectorDatasourceConfig toDatasource(DatasourceRow r) {
        return new VectorDatasourceConfig(
                r.id, r.code, r.name, EngineType.valueOf(r.engineType),
                r.host, r.port, nonNull(r.databaseName), nonNull(r.username),
                r.passwordCipher, nonNullJson(r.extraConfigJson), nonNull(r.description),
                r.enabled, nonNull(r.lastCheckStatus), nonNull(r.lastCheckMessage),
                r.lastCheckedAt, r.createdAt, r.updatedAt
        );
    }

    private static DatasourceRow fromDatasource(VectorDatasourceConfig c) {
        DatasourceRow r = new DatasourceRow();
        r.id = c.id();
        r.code = c.code();
        r.name = c.name();
        r.engineType = c.engineType().name();
        r.host = c.host();
        r.port = c.port();
        r.databaseName = nonNull(c.databaseName());
        r.username = nonNull(c.username());
        r.passwordCipher = c.passwordCipher();
        r.extraConfigJson = nonNullJson(c.extraConfigJson());
        r.description = nonNull(c.description());
        r.enabled = c.enabled();
        return r;
    }

    private static EmbeddingModelConfig toEmbeddingModel(EmbeddingModelRow r) {
        return new EmbeddingModelConfig(
                r.id, r.code, r.name, EmbeddingProviderType.valueOf(r.providerType),
                r.endpointUrl, nonNull(r.modelName), r.apiKeyCipher,
                nonNull(r.modalities), r.dimension, r.normalize,
                nonNull(r.defaultTextInstruction), nonNull(r.defaultImageInstruction),
                r.timeoutMs, nonNullJson(r.extraConfigJson), nonNull(r.description),
                r.enabled, r.createdAt, r.updatedAt
        );
    }

    private static EmbeddingModelRow fromEmbeddingModel(EmbeddingModelConfig c) {
        EmbeddingModelRow r = new EmbeddingModelRow();
        r.id = c.id();
        r.code = c.code();
        r.name = c.name();
        r.providerType = c.providerType().name();
        r.endpointUrl = c.endpointUrl();
        r.modelName = nonNull(c.modelName());
        r.apiKeyCipher = c.apiKeyCipher();
        r.modalities = nonNull(c.modalities());
        r.dimension = c.dimension();
        r.normalize = c.normalize();
        r.defaultTextInstruction = nonNull(c.defaultTextInstruction());
        r.defaultImageInstruction = nonNull(c.defaultImageInstruction());
        r.timeoutMs = c.timeoutMs();
        r.extraConfigJson = nonNullJson(c.extraConfigJson());
        r.description = nonNull(c.description());
        r.enabled = c.enabled();
        return r;
    }

    private static RerankerModelConfig toRerankerModel(RerankerModelRow r) {
        return new RerankerModelConfig(
                r.id, r.code, r.name, RerankerProviderType.valueOf(r.providerType),
                r.endpointUrl, nonNull(r.modelName), r.apiKeyCipher,
                RerankerInputMode.valueOf(r.inputMode), r.timeoutMs,
                nonNullJson(r.extraConfigJson), nonNull(r.description),
                r.enabled, r.createdAt, r.updatedAt
        );
    }

    private static RerankerModelRow fromRerankerModel(RerankerModelConfig c) {
        RerankerModelRow r = new RerankerModelRow();
        r.id = c.id();
        r.code = c.code();
        r.name = c.name();
        r.providerType = c.providerType().name();
        r.endpointUrl = c.endpointUrl();
        r.modelName = nonNull(c.modelName());
        r.apiKeyCipher = c.apiKeyCipher();
        r.inputMode = c.inputMode().name();
        r.timeoutMs = c.timeoutMs();
        r.extraConfigJson = nonNullJson(c.extraConfigJson());
        r.description = nonNull(c.description());
        r.enabled = c.enabled();
        return r;
    }

    private static RetrievalIndexConfig toIndex(RetrievalIndexRow r) {
        return new RetrievalIndexConfig(
                r.id, r.code, r.name, r.datasourceId, r.collectionOrTable,
                nonNull(r.embeddingVerFilter), r.imageEmbeddingModelId, r.textEmbeddingModelId,
                r.storageId, nonNullJson(r.fieldMappingJson), nonNull(r.description),
                r.enabled, r.createdAt, r.updatedAt
        );
    }

    private static RetrievalIndexRow fromIndex(RetrievalIndexConfig c) {
        RetrievalIndexRow r = new RetrievalIndexRow();
        r.id = c.id();
        r.code = c.code();
        r.name = c.name();
        r.datasourceId = c.datasourceId();
        r.collectionOrTable = c.collectionOrTable();
        r.embeddingVerFilter = nonNull(c.embeddingVerFilter());
        r.imageEmbeddingModelId = c.imageEmbeddingModelId();
        r.textEmbeddingModelId = c.textEmbeddingModelId();
        r.storageId = c.storageId();
        r.fieldMappingJson = nonNullJson(c.fieldMappingJson());
        r.description = nonNull(c.description());
        r.enabled = c.enabled();
        return r;
    }

    private static SearchStrategyConfig toStrategy(SearchStrategyRow r) {
        return new SearchStrategyConfig(
                r.id, r.code, r.name,
                r.enableImageVec, r.enableTextVec, r.enableFulltext,
                nonNull(r.fulltextFields), FulltextMatchMode.valueOf(r.fulltextMatchMode),
                r.recallTopK, FusionMethod.valueOf(r.fusionMethod), r.rrfK,
                r.weightImageVec, r.weightTextVec, r.weightFulltext,
                r.rerankEnabled, r.rerankerModelId, r.rerankTopK, r.rerankFailOpen,
                r.isDefault, nonNull(r.description), r.createdAt, r.updatedAt
        );
    }

    private static SearchStrategyRow fromStrategy(SearchStrategyConfig c) {
        SearchStrategyRow r = new SearchStrategyRow();
        r.id = c.id();
        r.code = c.code();
        r.name = c.name();
        r.enableImageVec = c.enableImageVec();
        r.enableTextVec = c.enableTextVec();
        r.enableFulltext = c.enableFulltext();
        r.fulltextFields = nonNull(c.fulltextFields());
        r.fulltextMatchMode = c.fulltextMatchMode().name();
        r.recallTopK = c.recallTopK();
        r.fusionMethod = c.fusionMethod().name();
        r.rrfK = c.rrfK();
        r.weightImageVec = c.weightImageVec();
        r.weightTextVec = c.weightTextVec();
        r.weightFulltext = c.weightFulltext();
        r.rerankEnabled = c.rerankEnabled();
        r.rerankerModelId = c.rerankerModelId();
        r.rerankTopK = c.rerankTopK();
        r.rerankFailOpen = c.rerankFailOpen();
        r.isDefault = c.isDefault();
        r.description = nonNull(c.description());
        return r;
    }

    private static SearchHistoryRecord toHistory(SearchHistoryRow r) {
        return new SearchHistoryRecord(
                r.id, blankTo(r.userId, "anonymous"), r.searchType, r.indexCodes, nonNull(r.strategyCode),
                nonNullJson(r.strategySnapshotJson), nonNull(r.queryText),
                nonNull(r.queryImageHint), nonNullJson(r.filterJson),
                r.resultCount, r.totalLatencyMs, nonNullJson(r.latencyBreakdownJson),
                r.createdAt
        );
    }

    private static String nonNull(String s) {
        return s == null ? "" : s;
    }

    private static String blankTo(String s, String fallback) {
        return s == null || s.isBlank() ? fallback : s.trim();
    }

    /** 空串与 null 一样表示「不按用户过滤」。 */
    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static String nonNullJson(String s) {
        return s == null || s.isBlank() ? "{}" : s;
    }
}
