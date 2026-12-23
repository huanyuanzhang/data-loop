package com.deepway.mining.interfaces.rest;

import com.deepway.mining.application.ConfigApplicationService;
import com.deepway.mining.application.ConfigApplicationService.*;
import com.deepway.mining.application.Ports.ConnectionCheckResult;
import com.deepway.mining.common.ApiTypes.ApiResponse;
import com.deepway.mining.domain.MiningDomain.*;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.List;
import java.util.Map;

/**
 * 基建配置中心 REST Controller（查询 GET，变更 POST，敏感凭据脱敏不回传明文/密文）。
 */
@RestController
@RequestMapping("/api/config")
public class ConfigController {
    private final ConfigApplicationService config;

    public ConfigController(ConfigApplicationService config) {
        this.config = config;
    }

    // ==================== Object Storage ====================

    @GetMapping("/storages")
    public ApiResponse<List<StorageView>> listStorages() {
        return ApiResponse.ok(config.listStorages().stream().map(StorageView::from).toList());
    }

    @PostMapping("/storages")
    public ApiResponse<StorageView> createStorage(@RequestBody StorageCommand cmd) {
        return ApiResponse.ok(StorageView.from(config.createStorage(cmd)));
    }

    @PostMapping("/storages/{id}/update")
    public ApiResponse<StorageView> updateStorage(@PathVariable Long id, @RequestBody StorageCommand cmd) {
        return ApiResponse.ok(StorageView.from(config.updateStorage(id, cmd)));
    }

    @PostMapping("/storages/{id}/delete")
    public ApiResponse<Void> deleteStorage(@PathVariable Long id) {
        config.deleteStorage(id);
        return ApiResponse.ok(null);
    }

    @PostMapping("/storages/{id}/test")
    public ApiResponse<ConnectionCheckResult> testStorage(@PathVariable Long id) {
        return ApiResponse.ok(config.testStorage(id));
    }

    // ==================== Vector Datasource ====================

    @GetMapping("/datasources")
    public ApiResponse<List<DatasourceView>> listDatasources() {
        return ApiResponse.ok(config.listDatasources().stream().map(DatasourceView::from).toList());
    }

    @PostMapping("/datasources")
    public ApiResponse<DatasourceView> createDatasource(@RequestBody DatasourceCommand cmd) {
        return ApiResponse.ok(DatasourceView.from(config.createDatasource(cmd)));
    }

    @PostMapping("/datasources/{id}/update")
    public ApiResponse<DatasourceView> updateDatasource(@PathVariable Long id, @RequestBody DatasourceCommand cmd) {
        return ApiResponse.ok(DatasourceView.from(config.updateDatasource(id, cmd)));
    }

    @PostMapping("/datasources/{id}/delete")
    public ApiResponse<Void> deleteDatasource(@PathVariable Long id) {
        config.deleteDatasource(id);
        return ApiResponse.ok(null);
    }

    @PostMapping("/datasources/{id}/test")
    public ApiResponse<ConnectionCheckResult> testDatasource(@PathVariable Long id) {
        return ApiResponse.ok(config.testDatasource(id));
    }

    @GetMapping("/datasources/{id}/collections")
    public ApiResponse<List<String>> listCollections(@PathVariable Long id) {
        return ApiResponse.ok(config.listDatasourceCollections(id));
    }

    // ==================== Embedding Model ====================

    @GetMapping("/embedding-models")
    public ApiResponse<List<EmbeddingModelView>> listEmbeddingModels() {
        return ApiResponse.ok(config.listEmbeddingModels().stream().map(EmbeddingModelView::from).toList());
    }

    @PostMapping("/embedding-models")
    public ApiResponse<EmbeddingModelView> createEmbeddingModel(@RequestBody EmbeddingModelCommand cmd) {
        return ApiResponse.ok(EmbeddingModelView.from(config.createEmbeddingModel(cmd)));
    }

    @PostMapping("/embedding-models/{id}/update")
    public ApiResponse<EmbeddingModelView> updateEmbeddingModel(@PathVariable Long id, @RequestBody EmbeddingModelCommand cmd) {
        return ApiResponse.ok(EmbeddingModelView.from(config.updateEmbeddingModel(id, cmd)));
    }

    @PostMapping("/embedding-models/{id}/delete")
    public ApiResponse<Void> deleteEmbeddingModel(@PathVariable Long id) {
        config.deleteEmbeddingModel(id);
        return ApiResponse.ok(null);
    }

    @PostMapping("/embedding-models/{id}/test")
    public ApiResponse<ConnectionCheckResult> testEmbeddingModel(
            @PathVariable Long id,
            @RequestBody(required = false) Map<String, String> body
    ) {
        String sampleText = body == null ? null : body.get("sampleText");
        return ApiResponse.ok(config.testEmbeddingModel(id, sampleText));
    }

    // ==================== Reranker Model ====================

    @GetMapping("/reranker-models")
    public ApiResponse<List<RerankerModelView>> listRerankerModels() {
        return ApiResponse.ok(config.listRerankerModels().stream().map(RerankerModelView::from).toList());
    }

    @PostMapping("/reranker-models")
    public ApiResponse<RerankerModelView> createRerankerModel(@RequestBody RerankerModelCommand cmd) {
        return ApiResponse.ok(RerankerModelView.from(config.createRerankerModel(cmd)));
    }

    @PostMapping("/reranker-models/{id}/update")
    public ApiResponse<RerankerModelView> updateRerankerModel(@PathVariable Long id, @RequestBody RerankerModelCommand cmd) {
        return ApiResponse.ok(RerankerModelView.from(config.updateRerankerModel(id, cmd)));
    }

    @PostMapping("/reranker-models/{id}/delete")
    public ApiResponse<Void> deleteRerankerModel(@PathVariable Long id) {
        config.deleteRerankerModel(id);
        return ApiResponse.ok(null);
    }

    @PostMapping("/reranker-models/{id}/test")
    public ApiResponse<ConnectionCheckResult> testRerankerModel(@PathVariable Long id) {
        return ApiResponse.ok(config.testRerankerModel(id));
    }

    // ==================== Retrieval Index ====================

    @GetMapping("/indexes")
    public ApiResponse<List<RetrievalIndexConfig>> listIndexes() {
        return ApiResponse.ok(config.listIndexes());
    }

    @PostMapping("/indexes")
    public ApiResponse<RetrievalIndexConfig> createIndex(@RequestBody IndexCommand cmd) {
        return ApiResponse.ok(config.createIndex(cmd));
    }

    @PostMapping("/indexes/{id}/update")
    public ApiResponse<RetrievalIndexConfig> updateIndex(@PathVariable Long id, @RequestBody IndexCommand cmd) {
        return ApiResponse.ok(config.updateIndex(id, cmd));
    }

    @PostMapping("/indexes/{id}/delete")
    public ApiResponse<Void> deleteIndex(@PathVariable Long id) {
        config.deleteIndex(id);
        return ApiResponse.ok(null);
    }

    // ==================== Search Strategy ====================

    @GetMapping("/strategies")
    public ApiResponse<List<SearchStrategyConfig>> listStrategies() {
        return ApiResponse.ok(config.listStrategies());
    }

    @PostMapping("/strategies")
    public ApiResponse<SearchStrategyConfig> createStrategy(@RequestBody StrategyCommand cmd) {
        return ApiResponse.ok(config.createStrategy(cmd));
    }

    @PostMapping("/strategies/{id}/update")
    public ApiResponse<SearchStrategyConfig> updateStrategy(@PathVariable Long id, @RequestBody StrategyCommand cmd) {
        return ApiResponse.ok(config.updateStrategy(id, cmd));
    }

    @PostMapping("/strategies/{id}/delete")
    public ApiResponse<Void> deleteStrategy(@PathVariable Long id) {
        config.deleteStrategy(id);
        return ApiResponse.ok(null);
    }

    // ==================== Masked View DTOs ====================

    public record StorageView(
            Long id, String code, String name, StorageType storageType,
            String endpoint, String region, String defaultBucket,
            String accessKey, boolean hasSecretKey, String description,
            boolean enabled, Instant createdAt, Instant updatedAt
    ) {
        static StorageView from(ObjectStorageConfig c) {
            return new StorageView(
                    c.id(), c.code(), c.name(), c.storageType(),
                    c.endpoint(), c.region(), c.defaultBucket(),
                    c.accessKey(), c.hasSecretKey(), c.description(),
                    c.enabled(), c.createdAt(), c.updatedAt()
            );
        }
    }

    public record DatasourceView(
            Long id, String code, String name, EngineType engineType,
            String host, int port, String databaseName, String username,
            boolean hasPassword, String extraConfigJson, String description,
            boolean enabled, String lastCheckStatus, String lastCheckMessage,
            Instant lastCheckedAt, Instant createdAt, Instant updatedAt
    ) {
        static DatasourceView from(VectorDatasourceConfig c) {
            return new DatasourceView(
                    c.id(), c.code(), c.name(), c.engineType(),
                    c.host(), c.port(), c.databaseName(), c.username(),
                    c.hasPassword(), c.extraConfigJson(), c.description(),
                    c.enabled(), c.lastCheckStatus(), c.lastCheckMessage(),
                    c.lastCheckedAt(), c.createdAt(), c.updatedAt()
            );
        }
    }

    public record EmbeddingModelView(
            Long id, String code, String name, EmbeddingProviderType providerType,
            String endpointUrl, String modelName, boolean hasApiKey,
            String modalities, int dimension, boolean normalize,
            String defaultTextInstruction, String defaultImageInstruction,
            int timeoutMs, String extraConfigJson, String description,
            boolean enabled, Instant createdAt, Instant updatedAt
    ) {
        static EmbeddingModelView from(EmbeddingModelConfig c) {
            return new EmbeddingModelView(
                    c.id(), c.code(), c.name(), c.providerType(),
                    c.endpointUrl(), c.modelName(), c.hasApiKey(),
                    c.modalities(), c.dimension(), c.normalize(),
                    c.defaultTextInstruction(), c.defaultImageInstruction(),
                    c.timeoutMs(), c.extraConfigJson(), c.description(),
                    c.enabled(), c.createdAt(), c.updatedAt()
            );
        }
    }

    public record RerankerModelView(
            Long id, String code, String name, RerankerProviderType providerType,
            String endpointUrl, String modelName, boolean hasApiKey,
            RerankerInputMode inputMode, int timeoutMs, String extraConfigJson,
            String description, boolean enabled, Instant createdAt, Instant updatedAt
    ) {
        static RerankerModelView from(RerankerModelConfig c) {
            return new RerankerModelView(
                    c.id(), c.code(), c.name(), c.providerType(),
                    c.endpointUrl(), c.modelName(), c.hasApiKey(),
                    c.inputMode(), c.timeoutMs(), c.extraConfigJson(),
                    c.description(), c.enabled(), c.createdAt(), c.updatedAt()
            );
        }
    }
}
