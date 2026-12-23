package com.deepway.mining.infrastructure.vector;

import com.deepway.mining.application.Ports.ClipCameraKey;
import com.deepway.mining.application.Ports.ConnectionCheckResult;
import com.deepway.mining.application.Ports.SecretVault;
import com.deepway.mining.application.Ports.VectorEnginePort;
import com.deepway.mining.domain.MiningDomain.ChannelHit;
import com.deepway.mining.domain.MiningDomain.DomainException;
import com.deepway.mining.domain.MiningDomain.EngineType;
import com.deepway.mining.domain.MiningDomain.FieldMapping;
import com.deepway.mining.domain.MiningDomain.FrameDocument;
import com.deepway.mining.domain.MiningDomain.FulltextMatchMode;
import com.deepway.mining.domain.MiningDomain.RetrievalIndexConfig;
import com.deepway.mining.domain.MiningDomain.ScalarFilter;
import com.deepway.mining.domain.MiningDomain.SearchChannel;
import com.deepway.mining.domain.MiningDomain.VectorDatasourceConfig;
import com.deepway.mining.infrastructure.vector.SelectDbQueryBuilder.SqlWithParams;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.stereotype.Component;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * SelectDB / Apache Doris 4.x 向量引擎适配器（MySQL 协议 JDBC）。
 */
@Component
public class SelectDbVectorEngine implements VectorEnginePort, DisposableBean {
    private static final Logger log = LoggerFactory.getLogger(SelectDbVectorEngine.class);

    private final SecretVault secretVault;
    private final ObjectMapper json;
    private final ConcurrentHashMap<String, HikariDataSource> pools = new ConcurrentHashMap<>();

    public SelectDbVectorEngine(SecretVault secretVault, ObjectMapper json) {
        this.secretVault = secretVault;
        this.json = json;
    }

    @Override
    public EngineType engineType() {
        return EngineType.SELECTDB;
    }

    @Override
    public ConnectionCheckResult testConnection(VectorDatasourceConfig datasource) {
        long start = System.currentTimeMillis();
        try (Connection conn = poolFor(datasource).getConnection();
             PreparedStatement ps = conn.prepareStatement("SELECT VERSION()");
             ResultSet rs = ps.executeQuery()) {
            String version = rs.next() ? rs.getString(1) : "unknown";
            long elapsed = System.currentTimeMillis() - start;
            return new ConnectionCheckResult(true, "连接成功：" + version, elapsed, List.of("version=" + version));
        } catch (Exception ex) {
            long elapsed = System.currentTimeMillis() - start;
            return new ConnectionCheckResult(false, "SelectDB 连接失败：" + ex.getMessage(), elapsed, List.of());
        }
    }

    @Override
    public List<String> listCollectionsOrTables(VectorDatasourceConfig datasource) {
        List<String> tables = new ArrayList<>();
        try (Connection conn = poolFor(datasource).getConnection();
             PreparedStatement ps = conn.prepareStatement("SHOW TABLES");
             ResultSet rs = ps.executeQuery()) {
            while (rs.next()) {
                tables.add(rs.getString(1));
            }
            return tables;
        } catch (Exception ex) {
            throw new DomainException("VECTOR_ENGINE_ERROR", "查询 SelectDB 表列表失败：" + ex.getMessage());
        }
    }

    @Override
    public List<ChannelHit> searchDenseVector(
            VectorDatasourceConfig datasource,
            RetrievalIndexConfig index,
            FieldMapping mapping,
            SearchChannel channel,
            String vectorField,
            List<Float> queryVector,
            ScalarFilter filter,
            int topK
    ) {
        SqlWithParams query = SelectDbQueryBuilder.buildDenseSearch(
                index.collectionOrTable(), mapping, vectorField, queryVector, filter, topK
        );
        return executeQuery(datasource, channel, query);
    }

    @Override
    public List<ChannelHit> searchFulltext(
            VectorDatasourceConfig datasource,
            RetrievalIndexConfig index,
            FieldMapping mapping,
            List<String> textFields,
            String queryText,
            FulltextMatchMode matchMode,
            ScalarFilter filter,
            int topK
    ) {
        SqlWithParams withBm25 = SelectDbQueryBuilder.buildFulltextSearch(
                index.collectionOrTable(), mapping, textFields, queryText, matchMode, filter, topK, true
        );
        try {
            return executeQuery(datasource, SearchChannel.FULLTEXT_BM25, withBm25);
        } catch (DomainException ex) {
            // 兼容低版本 SelectDB / Doris 不支持 score() 函数时的平滑回退
            if (ex.getMessage() != null && ex.getMessage().toLowerCase().contains("score")) {
                log.warn("SelectDB score() unavailable, fallback to MATCH without BM25: {}", ex.getMessage());
                SqlWithParams fallback = SelectDbQueryBuilder.buildFulltextSearch(
                        index.collectionOrTable(), mapping, textFields, queryText, matchMode, filter, topK, false
                );
                return executeQuery(datasource, SearchChannel.FULLTEXT_BM25, fallback);
            }
            throw ex;
        }
    }

    @Override
    public Map<String, List<FrameDocument>> fetchFramesByClips(
            VectorDatasourceConfig datasource,
            String frameTable,
            FieldMapping frameMapping,
            List<ClipCameraKey> keys
    ) {
        if (keys == null || keys.isEmpty()) {
            return Map.of();
        }
        Set<String> wantedPairs = new LinkedHashSet<>();
        Set<String> clipIds = new LinkedHashSet<>();
        Set<String> cameraViews = new LinkedHashSet<>();
        for (ClipCameraKey key : keys) {
            if (key == null || key.clipId() == null || key.clipId().isBlank()) continue;
            wantedPairs.add(key.compositeKey());
            clipIds.add(key.clipId().trim());
            if (key.cameraView() != null && !key.cameraView().isBlank()) {
                cameraViews.add(key.cameraView().trim());
            }
        }
        if (clipIds.isEmpty()) {
            return Map.of();
        }
        SqlWithParams query = SelectDbQueryBuilder.buildFetchFramesByClips(
                frameTable, frameMapping, new ArrayList<>(clipIds), new ArrayList<>(cameraViews)
        );
        Map<String, List<FrameDocument>> grouped = new LinkedHashMap<>();
        try (Connection conn = poolFor(datasource).getConnection();
             PreparedStatement ps = conn.prepareStatement(query.sql())) {
            ps.setQueryTimeout(30);
            List<Object> params = query.params();
            for (int i = 0; i < params.size(); i++) {
                ps.setObject(i + 1, params.get(i));
            }
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    FrameDocument doc = mapRow(rs);
                    String composite = new ClipCameraKey(doc.clipId(), doc.cameraView()).compositeKey();
                    if (!wantedPairs.contains(composite)) {
                        continue;
                    }
                    grouped.computeIfAbsent(composite, k -> new ArrayList<>()).add(doc);
                }
            }
            return grouped;
        } catch (SQLException ex) {
            throw new DomainException("VECTOR_ENGINE_ERROR", "SelectDB 批量补帧查询失败：" + ex.getMessage());
        }
    }

    private List<ChannelHit> executeQuery(
            VectorDatasourceConfig datasource,
            SearchChannel channel,
            SqlWithParams query
    ) {
        List<ChannelHit> hits = new ArrayList<>();
        try (Connection conn = poolFor(datasource).getConnection();
             PreparedStatement ps = conn.prepareStatement(query.sql())) {
            ps.setQueryTimeout(30);
            List<Object> params = query.params();
            for (int i = 0; i < params.size(); i++) {
                ps.setObject(i + 1, params.get(i));
            }
            try (ResultSet rs = ps.executeQuery()) {
                int rank = 0;
                while (rs.next()) {
                    rank++;
                    FrameDocument doc = mapRow(rs);
                    double score = rs.getDouble("_score");
                    if (rs.wasNull() || !Double.isFinite(score)) {
                        score = 0.0;
                    }
                    hits.add(new ChannelHit(channel, rank, score, doc));
                }
            }
            return hits;
        } catch (SQLException ex) {
            throw new DomainException("VECTOR_ENGINE_ERROR", "SelectDB 检索失败：" + ex.getMessage());
        }
    }

    private FrameDocument mapRow(ResultSet rs) throws SQLException {
        String id = rs.getString("_id");
        String frameTs = rs.getString("_frame_ts");
        String clipId = rs.getString("_clip_id");
        String clipStartTs = rs.getString("_clip_start_ts");
        String clipEndTs = rs.getString("_clip_end_ts");
        String cameraView = rs.getString("_camera_view");
        String frameId = rs.getString("_frame_id");
        Integer offsetMs = getNullableInt(rs, "_frame_offset_ms");
        String storageType = rs.getString("_storage_type");
        String frameUri = rs.getString("_frame_uri");
        String vehicleId = rs.getString("_vehicle_id");
        String city = rs.getString("_city");
        String clipUri = rs.getString("_clip_uri");
        Double egoSpeed = getNullableDouble(rs, "_ego_speed");
        Boolean hasTakeover = getNullableBoolean(rs, "_has_takeover");
        Boolean labeled = getNullableBoolean(rs, "_labeled");
        String embeddingVer = rs.getString("_embedding_ver");
        List<String> tags = parseStringList(rs.getString("_tags"));
        String captionZh = rs.getString("_caption_zh");
        Map<String, Object> scene = parseJsonMap(rs.getString("_scene"));

        String docKey = buildDocKey(id, clipId, cameraView, frameId, frameUri);
        return new FrameDocument(
                docKey, frameTs, clipId, cameraView, frameId, offsetMs,
                storageType, frameUri, vehicleId, city, clipUri,
                egoSpeed, hasTakeover, labeled, embeddingVer, tags, captionZh, scene,
                clipStartTs, clipEndTs
        );
    }

    private String buildDocKey(String id, String clipId, String cameraView, String frameId, String frameUri) {
        if (clipId != null && !clipId.isBlank() && frameId != null && !frameId.isBlank()) {
            return clipId + "|" + (cameraView == null ? "" : cameraView) + "|" + frameId;
        }
        if (clipId != null && !clipId.isBlank()) {
            return clipId + "|" + (cameraView == null ? "" : cameraView);
        }
        if (id != null && !id.isBlank()) {
            return id;
        }
        return Objects.requireNonNullElse(frameUri, "");
    }

    private Integer getNullableInt(ResultSet rs, String col) throws SQLException {
        int val = rs.getInt(col);
        return rs.wasNull() ? null : val;
    }

    private Double getNullableDouble(ResultSet rs, String col) throws SQLException {
        double val = rs.getDouble(col);
        return rs.wasNull() ? null : val;
    }

    private Boolean getNullableBoolean(ResultSet rs, String col) throws SQLException {
        boolean val = rs.getBoolean(col);
        return rs.wasNull() ? null : val;
    }

    private List<String> parseStringList(String raw) {
        if (raw == null || raw.isBlank() || "[]".equals(raw.trim())) {
            return List.of();
        }
        try {
            return json.readValue(raw, new TypeReference<List<String>>() {});
        } catch (Exception ex) {
            // Doris/MySQL 文本协议偶发返回 ["a", "b"] 或逗号分隔，容错解析
            String trimmed = raw.trim();
            if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
                trimmed = trimmed.substring(1, trimmed.length() - 1);
            }
            List<String> out = new ArrayList<>();
            for (String part : trimmed.split(",")) {
                String s = part.trim().replaceAll("^\"|\"$|^'|'$", "");
                if (!s.isEmpty()) out.add(s);
            }
            return out;
        }
    }

    private Map<String, Object> parseJsonMap(String raw) {
        if (raw == null || raw.isBlank() || "{}".equals(raw.trim())) {
            return Map.of();
        }
        try {
            return json.readValue(raw, new TypeReference<Map<String, Object>>() {});
        } catch (Exception ex) {
            return Map.of();
        }
    }

    private HikariDataSource poolFor(VectorDatasourceConfig ds) {
        String key = ds.id() + ":" + ds.host() + ":" + ds.port() + ":" + ds.databaseName()
                + ":" + ds.username() + ":" + Objects.hashCode(ds.passwordCipher());
        return pools.computeIfAbsent(key, k -> {
            HikariConfig cfg = new HikariConfig();
            String db = ds.databaseName() == null || ds.databaseName().isBlank() ? "" : ("/" + ds.databaseName());
            cfg.setJdbcUrl("jdbc:mysql://" + ds.host() + ":" + ds.port() + db
                    + "?useUnicode=true&characterEncoding=utf8&useSSL=false&allowPublicKeyRetrieval=true&connectTimeout=10000&socketTimeout=30000");
            cfg.setUsername(ds.username());
            String password = secretVault.decrypt(ds.passwordCipher());
            cfg.setPassword(password == null ? "" : password);
            cfg.setMaximumPoolSize(6);
            cfg.setMinimumIdle(1);
            cfg.setIdleTimeout(180_000);
            cfg.setConnectionTimeout(15_000);
            cfg.setPoolName("selectdb-" + ds.code());
            return new HikariDataSource(cfg);
        });
    }

    @Override
    public void destroy() {
        for (HikariDataSource ds : pools.values()) {
            try {
                ds.close();
            } catch (Exception ignored) {}
        }
        pools.clear();
    }
}
