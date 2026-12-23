package com.deepway.mining.application;

import com.deepway.mining.application.Ports.*;
import com.deepway.mining.domain.MiningDomain.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;

/**
 * 基建配置中心应用服务：管理对象存储、向量数据源、Embedding/Reranker 模型、检索索引绑定与检索策略。
 */
@Service
public class ConfigApplicationService {
    private final MetadataRepository repo;
    private final SecretVault secretVault;
    private final VectorEngineRegistry vectorEngines;
    private final EmbeddingClientRegistry embeddingClients;
    private final RerankerClientPort rerankerClient;
    private final MediaStoragePort mediaStorage;
    private final ObjectMapper json;

    public ConfigApplicationService(
            MetadataRepository repo,
            SecretVault secretVault,
            VectorEngineRegistry vectorEngines,
            EmbeddingClientRegistry embeddingClients,
            RerankerClientPort rerankerClient,
            MediaStoragePort mediaStorage,
            ObjectMapper json
    ) {
        this.repo = repo;
        this.secretVault = secretVault;
        this.vectorEngines = vectorEngines;
        this.embeddingClients = embeddingClients;
        this.rerankerClient = rerankerClient;
        this.mediaStorage = mediaStorage;
        this.json = json;
    }

    // ==================== Object Storage ====================

    public List<ObjectStorageConfig> listStorages() {
        return repo.listStorages();
    }

    public ObjectStorageConfig requireStorage(Long id) {
        return repo.findStorageById(id)
                .orElseThrow(() -> new DomainException("STORAGE_NOT_FOUND", "对象存储配置不存在：" + id));
    }

    public ObjectStorageConfig createStorage(StorageCommand cmd) {
        requireCode(cmd.code(), "存储编码");
        if (repo.findStorageByCode(cmd.code().trim()).isPresent()) {
            throw new DomainException("STORAGE_CODE_EXISTS", "对象存储编码已存在：" + cmd.code());
        }
        String cipher = encryptIfPresent(cmd.secretKey());
        return repo.insertStorage(new ObjectStorageConfig(
                null, cmd.code().trim(), cmd.name().trim(), cmd.storageType(),
                cmd.endpoint().trim(), nonNull(cmd.region()), nonNull(cmd.defaultBucket()),
                nonNull(cmd.accessKey()), cipher, nonNull(cmd.description()),
                cmd.enabled() == null || cmd.enabled(), null, null
        ));
    }

    public ObjectStorageConfig updateStorage(Long id, StorageCommand cmd) {
        ObjectStorageConfig existing = requireStorage(id);
        String cipher = notBlank(cmd.secretKey()) ? secretVault.encrypt(cmd.secretKey().trim()) : existing.secretKeyCipher();
        repo.updateStorage(new ObjectStorageConfig(
                id, existing.code(), cmd.name().trim(), cmd.storageType(),
                cmd.endpoint().trim(), nonNull(cmd.region()), nonNull(cmd.defaultBucket()),
                nonNull(cmd.accessKey()), cipher, nonNull(cmd.description()),
                cmd.enabled() == null ? existing.enabled() : cmd.enabled(), existing.createdAt(), null
        ));
        return requireStorage(id);
    }

    public void deleteStorage(Long id) {
        requireStorage(id);
        repo.deleteStorage(id);
    }

    public ConnectionCheckResult testStorage(Long id) {
        return mediaStorage.testConnection(requireStorage(id));
    }

    // ==================== Vector Datasource ====================

    public List<VectorDatasourceConfig> listDatasources() {
        return repo.listDatasources();
    }

    public VectorDatasourceConfig requireDatasource(Long id) {
        return repo.findDatasourceById(id)
                .orElseThrow(() -> new DomainException("DATASOURCE_NOT_FOUND", "向量数据源不存在：" + id));
    }

    public VectorDatasourceConfig createDatasource(DatasourceCommand cmd) {
        requireCode(cmd.code(), "数据源编码");
        if (repo.findDatasourceByCode(cmd.code().trim()).isPresent()) {
            throw new DomainException("DATASOURCE_CODE_EXISTS", "向量数据源编码已存在：" + cmd.code());
        }
        String cipher = encryptIfPresent(cmd.password());
        return repo.insertDatasource(new VectorDatasourceConfig(
                null, cmd.code().trim(), cmd.name().trim(), cmd.engineType(),
                cmd.host().trim(), cmd.port(), nonNull(cmd.databaseName()),
                nonNull(cmd.username()), cipher, normalizeJson(cmd.extraConfigJson()),
                nonNull(cmd.description()), cmd.enabled() == null || cmd.enabled(),
                "UNKNOWN", "", null, null, null
        ));
    }

    public VectorDatasourceConfig updateDatasource(Long id, DatasourceCommand cmd) {
        VectorDatasourceConfig existing = requireDatasource(id);
        String cipher = notBlank(cmd.password()) ? secretVault.encrypt(cmd.password().trim()) : existing.passwordCipher();
        repo.updateDatasource(new VectorDatasourceConfig(
                id, existing.code(), cmd.name().trim(), cmd.engineType(),
                cmd.host().trim(), cmd.port(), nonNull(cmd.databaseName()),
                nonNull(cmd.username()), cipher, normalizeJson(cmd.extraConfigJson()),
                nonNull(cmd.description()), cmd.enabled() == null ? existing.enabled() : cmd.enabled(),
                existing.lastCheckStatus(), existing.lastCheckMessage(), existing.lastCheckedAt(),
                existing.createdAt(), null
        ));
        return requireDatasource(id);
    }

    public void deleteDatasource(Long id) {
        requireDatasource(id);
        repo.deleteDatasource(id);
    }

    public ConnectionCheckResult testDatasource(Long id) {
        VectorDatasourceConfig ds = requireDatasource(id);
        ConnectionCheckResult result = vectorEngines.require(ds.engineType()).testConnection(ds);
        repo.updateDatasourceCheckStatus(id, result.ok() ? "HEALTHY" : "UNHEALTHY", result.message(), Instant.now());
        return result;
    }

    public List<String> listDatasourceCollections(Long id) {
        VectorDatasourceConfig ds = requireDatasource(id);
        return vectorEngines.require(ds.engineType()).listCollectionsOrTables(ds);
    }

    // ==================== Embedding Model ====================

    public List<EmbeddingModelConfig> listEmbeddingModels() {
        return repo.listEmbeddingModels();
    }

    public EmbeddingModelConfig requireEmbeddingModel(Long id) {
        return repo.findEmbeddingModelById(id)
                .orElseThrow(() -> new DomainException("EMBEDDING_MODEL_NOT_FOUND", "Embedding 模型配置不存在：" + id));
    }

    public EmbeddingModelConfig createEmbeddingModel(EmbeddingModelCommand cmd) {
        requireCode(cmd.code(), "模型编码");
        if (repo.findEmbeddingModelByCode(cmd.code().trim()).isPresent()) {
            throw new DomainException("EMBEDDING_MODEL_CODE_EXISTS", "Embedding 模型编码已存在：" + cmd.code());
        }
        if (cmd.dimension() < 16 || cmd.dimension() > 8192) {
            throw new DomainException("INVALID_ARGUMENT", "向量维度需在 16 ~ 8192 之间");
        }
        String cipher = encryptIfPresent(cmd.apiKey());
        return repo.insertEmbeddingModel(new EmbeddingModelConfig(
                null, cmd.code().trim(), cmd.name().trim(), cmd.providerType(),
                cmd.endpointUrl().trim(), nonNull(cmd.modelName()), cipher,
                notBlank(cmd.modalities()) ? cmd.modalities().trim() : "MULTIMODAL",
                cmd.dimension(), cmd.normalize() == null || cmd.normalize(),
                nonNull(cmd.defaultTextInstruction()), nonNull(cmd.defaultImageInstruction()),
                cmd.timeoutMs() == null ? 60000 : cmd.timeoutMs(),
                normalizeJson(cmd.extraConfigJson()), nonNull(cmd.description()),
                cmd.enabled() == null || cmd.enabled(), null, null
        ));
    }

    public EmbeddingModelConfig updateEmbeddingModel(Long id, EmbeddingModelCommand cmd) {
        EmbeddingModelConfig existing = requireEmbeddingModel(id);
        String cipher = notBlank(cmd.apiKey()) ? secretVault.encrypt(cmd.apiKey().trim()) : existing.apiKeyCipher();
        repo.updateEmbeddingModel(new EmbeddingModelConfig(
                id, existing.code(), cmd.name().trim(), cmd.providerType(),
                cmd.endpointUrl().trim(), nonNull(cmd.modelName()), cipher,
                notBlank(cmd.modalities()) ? cmd.modalities().trim() : existing.modalities(),
                cmd.dimension(), cmd.normalize() == null ? existing.normalize() : cmd.normalize(),
                nonNull(cmd.defaultTextInstruction()), nonNull(cmd.defaultImageInstruction()),
                cmd.timeoutMs() == null ? existing.timeoutMs() : cmd.timeoutMs(),
                normalizeJson(cmd.extraConfigJson()), nonNull(cmd.description()),
                cmd.enabled() == null ? existing.enabled() : cmd.enabled(), existing.createdAt(), null
        ));
        return requireEmbeddingModel(id);
    }

    public void deleteEmbeddingModel(Long id) {
        requireEmbeddingModel(id);
        repo.deleteEmbeddingModel(id);
    }

    public ConnectionCheckResult testEmbeddingModel(Long id, String sampleText) {
        EmbeddingModelConfig model = requireEmbeddingModel(id);
        String text = notBlank(sampleText) ? sampleText.trim() : "夜间雨天高速施工反光锥桶占道";
        long start = System.currentTimeMillis();
        try {
            EmbeddingResult res = embeddingClients.require(model.providerType()).embed(
                    model,
                    new EmbeddingRequest(text, null, null, model.defaultTextInstruction(), model.dimension(), model.normalize())
            );
            return new ConnectionCheckResult(
                    true,
                    "推理成功，返回 " + res.dimension() + " 维向量",
                    res.latencyMs(),
                    List.of("dimension=" + res.dimension(), "sampleHead=" + res.vector().subList(0, Math.min(4, res.vector().size())))
            );
        } catch (Exception ex) {
            return new ConnectionCheckResult(false, "模型调用失败：" + ex.getMessage(), System.currentTimeMillis() - start, List.of());
        }
    }

    // ==================== Reranker Model ====================

    public List<RerankerModelConfig> listRerankerModels() {
        return repo.listRerankerModels();
    }

    public RerankerModelConfig requireRerankerModel(Long id) {
        return repo.findRerankerModelById(id)
                .orElseThrow(() -> new DomainException("RERANKER_MODEL_NOT_FOUND", "Reranker 模型配置不存在：" + id));
    }

    public RerankerModelConfig createRerankerModel(RerankerModelCommand cmd) {
        requireCode(cmd.code(), "模型编码");
        if (repo.findRerankerModelByCode(cmd.code().trim()).isPresent()) {
            throw new DomainException("RERANKER_MODEL_CODE_EXISTS", "Reranker 模型编码已存在：" + cmd.code());
        }
        String cipher = encryptIfPresent(cmd.apiKey());
        return repo.insertRerankerModel(new RerankerModelConfig(
                null, cmd.code().trim(), cmd.name().trim(), cmd.providerType(),
                cmd.endpointUrl().trim(), nonNull(cmd.modelName()), cipher,
                cmd.inputMode() == null ? RerankerInputMode.IMAGE_TEXT : cmd.inputMode(),
                cmd.timeoutMs() == null ? 60000 : cmd.timeoutMs(),
                normalizeJson(cmd.extraConfigJson()), nonNull(cmd.description()),
                cmd.enabled() == null || cmd.enabled(), null, null
        ));
    }

    public RerankerModelConfig updateRerankerModel(Long id, RerankerModelCommand cmd) {
        RerankerModelConfig existing = requireRerankerModel(id);
        String cipher = notBlank(cmd.apiKey()) ? secretVault.encrypt(cmd.apiKey().trim()) : existing.apiKeyCipher();
        repo.updateRerankerModel(new RerankerModelConfig(
                id, existing.code(), cmd.name().trim(), cmd.providerType(),
                cmd.endpointUrl().trim(), nonNull(cmd.modelName()), cipher,
                cmd.inputMode() == null ? existing.inputMode() : cmd.inputMode(),
                cmd.timeoutMs() == null ? existing.timeoutMs() : cmd.timeoutMs(),
                normalizeJson(cmd.extraConfigJson()), nonNull(cmd.description()),
                cmd.enabled() == null ? existing.enabled() : cmd.enabled(), existing.createdAt(), null
        ));
        return requireRerankerModel(id);
    }

    public void deleteRerankerModel(Long id) {
        requireRerankerModel(id);
        repo.deleteRerankerModel(id);
    }

    public ConnectionCheckResult testRerankerModel(Long id) {
        RerankerModelConfig model = requireRerankerModel(id);
        long start = System.currentTimeMillis();
        try {
            List<RerankScore> scores = rerankerClient.rerank(
                    model,
                    "夜间施工锥桶占道",
                    List.of(
                            new RerankCandidate("doc-1", "夜间雨天最右侧车道摆放反光锥桶施工封闭", null),
                            new RerankCandidate("doc-2", "白天晴朗城市主干道正常通行的轿车", null)
                    )
            );
            return new ConnectionCheckResult(true, "精排服务连通成功，返回 " + scores.size() + " 条打分",
                    System.currentTimeMillis() - start,
                    scores.stream().map(s -> s.docKey() + "=" + s.score()).toList());
        } catch (Exception ex) {
            return new ConnectionCheckResult(false, "精排服务调用失败：" + ex.getMessage(), System.currentTimeMillis() - start, List.of());
        }
    }

    // ==================== Retrieval Index ====================

    public List<RetrievalIndexConfig> listIndexes() {
        return repo.listIndexes();
    }

    public RetrievalIndexConfig requireIndex(Long id) {
        return repo.findIndexById(id)
                .orElseThrow(() -> new DomainException("INDEX_NOT_FOUND", "检索索引不存在：" + id));
    }

    public RetrievalIndexConfig requireIndexByCode(String code) {
        return repo.findIndexByCode(code)
                .orElseThrow(() -> new DomainException("INDEX_NOT_FOUND", "检索索引不存在：" + code));
    }

    public RetrievalIndexConfig createIndex(IndexCommand cmd) {
        requireCode(cmd.code(), "索引编码");
        if (repo.findIndexByCode(cmd.code().trim()).isPresent()) {
            throw new DomainException("INDEX_CODE_EXISTS", "检索索引编码已存在：" + cmd.code());
        }
        VectorDatasourceConfig ds = requireDatasource(cmd.datasourceId());
        requireEmbeddingModel(cmd.imageEmbeddingModelId());
        if (cmd.textEmbeddingModelId() != null) {
            requireEmbeddingModel(cmd.textEmbeddingModelId());
        }
        if (cmd.storageId() != null) {
            requireStorage(cmd.storageId());
        }
        String mappingJson = notBlank(cmd.fieldMappingJson())
                ? normalizeJson(cmd.fieldMappingJson())
                : toJsonQuietly(FieldMapping.defaultsFor(ds.engineType()));
        return repo.insertIndex(new RetrievalIndexConfig(
                null, cmd.code().trim(), cmd.name().trim(), cmd.datasourceId(),
                cmd.collectionOrTable().trim(), nonNull(cmd.embeddingVerFilter()),
                cmd.imageEmbeddingModelId(), cmd.textEmbeddingModelId(), cmd.storageId(),
                mappingJson, nonNull(cmd.description()), cmd.enabled() == null || cmd.enabled(),
                null, null
        ));
    }

    public RetrievalIndexConfig updateIndex(Long id, IndexCommand cmd) {
        RetrievalIndexConfig existing = requireIndex(id);
        requireDatasource(cmd.datasourceId());
        requireEmbeddingModel(cmd.imageEmbeddingModelId());
        if (cmd.textEmbeddingModelId() != null) {
            requireEmbeddingModel(cmd.textEmbeddingModelId());
        }
        if (cmd.storageId() != null) {
            requireStorage(cmd.storageId());
        }
        String mappingJson = notBlank(cmd.fieldMappingJson())
                ? normalizeJson(cmd.fieldMappingJson())
                : existing.fieldMappingJson();
        repo.updateIndex(new RetrievalIndexConfig(
                id, existing.code(), cmd.name().trim(), cmd.datasourceId(),
                cmd.collectionOrTable().trim(), nonNull(cmd.embeddingVerFilter()),
                cmd.imageEmbeddingModelId(), cmd.textEmbeddingModelId(), cmd.storageId(),
                mappingJson, nonNull(cmd.description()),
                cmd.enabled() == null ? existing.enabled() : cmd.enabled(), existing.createdAt(), null
        ));
        return requireIndex(id);
    }

    public void deleteIndex(Long id) {
        requireIndex(id);
        repo.deleteIndex(id);
    }

    // ==================== Search Strategy ====================

    public List<SearchStrategyConfig> listStrategies() {
        return repo.listStrategies();
    }

    public SearchStrategyConfig requireStrategy(Long id) {
        return repo.findStrategyById(id)
                .orElseThrow(() -> new DomainException("STRATEGY_NOT_FOUND", "检索策略不存在：" + id));
    }

    @Transactional
    public SearchStrategyConfig createStrategy(StrategyCommand cmd) {
        requireCode(cmd.code(), "策略编码");
        if (repo.findStrategyByCode(cmd.code().trim()).isPresent()) {
            throw new DomainException("STRATEGY_CODE_EXISTS", "检索策略编码已存在：" + cmd.code());
        }
        SearchStrategyConfig cfg = buildStrategy(null, cmd.code().trim(), cmd);
        cfg.validate();
        if (cfg.isDefault()) {
            repo.clearDefaultStrategy();
        }
        return repo.insertStrategy(cfg);
    }

    @Transactional
    public SearchStrategyConfig updateStrategy(Long id, StrategyCommand cmd) {
        SearchStrategyConfig existing = requireStrategy(id);
        SearchStrategyConfig cfg = buildStrategy(id, existing.code(), cmd);
        cfg.validate();
        if (cfg.isDefault()) {
            repo.clearDefaultStrategy();
        }
        repo.updateStrategy(cfg);
        return requireStrategy(id);
    }

    public void deleteStrategy(Long id) {
        requireStrategy(id);
        repo.deleteStrategy(id);
    }

    private SearchStrategyConfig buildStrategy(Long id, String code, StrategyCommand cmd) {
        if (Boolean.TRUE.equals(cmd.rerankEnabled()) && cmd.rerankerModelId() != null) {
            requireRerankerModel(cmd.rerankerModelId());
        }
        return new SearchStrategyConfig(
                id, code, cmd.name().trim(),
                Boolean.TRUE.equals(cmd.enableImageVec()),
                Boolean.TRUE.equals(cmd.enableTextVec()),
                Boolean.TRUE.equals(cmd.enableFulltext()),
                notBlank(cmd.fulltextFields()) ? cmd.fulltextFields().trim() : "caption_zh",
                cmd.fulltextMatchMode() == null ? FulltextMatchMode.MATCH_ANY : cmd.fulltextMatchMode(),
                cmd.recallTopK() == null ? 100 : cmd.recallTopK(),
                cmd.fusionMethod() == null ? FusionMethod.WEIGHTED_RRF : cmd.fusionMethod(),
                cmd.rrfK() == null ? 60 : cmd.rrfK(),
                cmd.weightImageVec() == null ? 0.5 : cmd.weightImageVec(),
                cmd.weightTextVec() == null ? 0.3 : cmd.weightTextVec(),
                cmd.weightFulltext() == null ? 0.2 : cmd.weightFulltext(),
                Boolean.TRUE.equals(cmd.rerankEnabled()),
                cmd.rerankerModelId(),
                cmd.rerankTopK() == null ? 30 : cmd.rerankTopK(),
                cmd.rerankFailOpen() == null || cmd.rerankFailOpen(),
                Boolean.TRUE.equals(cmd.isDefault()),
                nonNull(cmd.description()),
                null, null
        );
    }

    // ==================== Commands & Helpers ====================

    public record StorageCommand(
            String code, String name, StorageType storageType, String endpoint,
            String region, String defaultBucket, String accessKey, String secretKey,
            String description, Boolean enabled
    ) {}

    public record DatasourceCommand(
            String code, String name, EngineType engineType, String host, int port,
            String databaseName, String username, String password, String extraConfigJson,
            String description, Boolean enabled
    ) {}

    public record EmbeddingModelCommand(
            String code, String name, EmbeddingProviderType providerType, String endpointUrl,
            String modelName, String apiKey, String modalities, int dimension, Boolean normalize,
            String defaultTextInstruction, String defaultImageInstruction, Integer timeoutMs,
            String extraConfigJson, String description, Boolean enabled
    ) {}

    public record RerankerModelCommand(
            String code, String name, RerankerProviderType providerType, String endpointUrl,
            String modelName, String apiKey, RerankerInputMode inputMode, Integer timeoutMs,
            String extraConfigJson, String description, Boolean enabled
    ) {}

    public record IndexCommand(
            String code, String name, Long datasourceId, String collectionOrTable,
            String embeddingVerFilter, Long imageEmbeddingModelId, Long textEmbeddingModelId,
            Long storageId, String fieldMappingJson, String description, Boolean enabled
    ) {}

    public record StrategyCommand(
            String code, String name,
            Boolean enableImageVec, Boolean enableTextVec, Boolean enableFulltext,
            String fulltextFields, FulltextMatchMode fulltextMatchMode, Integer recallTopK,
            FusionMethod fusionMethod, Integer rrfK,
            Double weightImageVec, Double weightTextVec, Double weightFulltext,
            Boolean rerankEnabled, Long rerankerModelId, Integer rerankTopK, Boolean rerankFailOpen,
            Boolean isDefault, String description
    ) {}

    private String encryptIfPresent(String raw) {
        return notBlank(raw) ? secretVault.encrypt(raw.trim()) : null;
    }

    private void requireCode(String code, String label) {
        if (!notBlank(code) || !code.trim().matches("^[a-zA-Z0-9][a-zA-Z0-9_-]{1,63}$")) {
            throw new DomainException("INVALID_ARGUMENT", label + " 须为 2~64 位字母/数字/下划线/短横线");
        }
    }

    private String normalizeJson(String raw) {
        if (!notBlank(raw)) return "{}";
        try {
            json.readTree(raw);
            return raw.trim();
        } catch (Exception ex) {
            throw new DomainException("INVALID_ARGUMENT", "JSON 配置格式不合法：" + ex.getMessage());
        }
    }

    private String toJsonQuietly(Object o) {
        try {
            return json.writeValueAsString(o);
        } catch (Exception ex) {
            return "{}";
        }
    }

    private static boolean notBlank(String s) {
        return s != null && !s.isBlank();
    }

    private static String nonNull(String s) {
        return s == null ? "" : s.trim();
    }
}
