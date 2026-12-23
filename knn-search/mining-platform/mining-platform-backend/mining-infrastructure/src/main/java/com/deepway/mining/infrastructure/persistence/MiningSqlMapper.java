package com.deepway.mining.infrastructure.persistence;

import com.deepway.mining.infrastructure.persistence.MiningRows.*;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.Instant;
import java.util.List;

@Mapper
public interface MiningSqlMapper {
    // Storage
    List<StorageRow> listStorages();
    StorageRow findStorageById(@Param("id") Long id);
    StorageRow findStorageByCode(@Param("code") String code);
    void insertStorage(StorageRow row);
    void updateStorage(StorageRow row);
    void deleteStorage(@Param("id") Long id);

    // Datasource
    List<DatasourceRow> listDatasources();
    DatasourceRow findDatasourceById(@Param("id") Long id);
    DatasourceRow findDatasourceByCode(@Param("code") String code);
    void insertDatasource(DatasourceRow row);
    void updateDatasource(DatasourceRow row);
    void updateDatasourceCheckStatus(@Param("id") Long id,
                                     @Param("status") String status,
                                     @Param("message") String message,
                                     @Param("checkedAt") Instant checkedAt);
    void deleteDatasource(@Param("id") Long id);

    // Embedding Model
    List<EmbeddingModelRow> listEmbeddingModels();
    EmbeddingModelRow findEmbeddingModelById(@Param("id") Long id);
    EmbeddingModelRow findEmbeddingModelByCode(@Param("code") String code);
    void insertEmbeddingModel(EmbeddingModelRow row);
    void updateEmbeddingModel(EmbeddingModelRow row);
    void deleteEmbeddingModel(@Param("id") Long id);

    // Reranker Model
    List<RerankerModelRow> listRerankerModels();
    RerankerModelRow findRerankerModelById(@Param("id") Long id);
    RerankerModelRow findRerankerModelByCode(@Param("code") String code);
    void insertRerankerModel(RerankerModelRow row);
    void updateRerankerModel(RerankerModelRow row);
    void deleteRerankerModel(@Param("id") Long id);

    // Retrieval Index
    List<RetrievalIndexRow> listIndexes();
    RetrievalIndexRow findIndexById(@Param("id") Long id);
    RetrievalIndexRow findIndexByCode(@Param("code") String code);
    void insertIndex(RetrievalIndexRow row);
    void updateIndex(RetrievalIndexRow row);
    void deleteIndex(@Param("id") Long id);

    // Search Strategy
    List<SearchStrategyRow> listStrategies();
    SearchStrategyRow findStrategyById(@Param("id") Long id);
    SearchStrategyRow findStrategyByCode(@Param("code") String code);
    SearchStrategyRow findDefaultStrategy();
    void insertStrategy(SearchStrategyRow row);
    void updateStrategy(SearchStrategyRow row);
    void clearDefaultStrategy();
    void deleteStrategy(@Param("id") Long id);

    // Search History
    void insertHistory(SearchHistoryRow row);
    List<SearchHistoryRow> listHistory(@Param("offset") int offset,
                                       @Param("limit") int limit,
                                       @Param("userId") String userId);
    long countHistory(@Param("userId") String userId);
    SearchHistoryRow findHistoryById(@Param("id") Long id);
}
