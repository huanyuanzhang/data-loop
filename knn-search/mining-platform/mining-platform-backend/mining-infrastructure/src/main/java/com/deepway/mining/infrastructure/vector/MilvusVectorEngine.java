package com.deepway.mining.infrastructure.vector;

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
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Milvus 2.5+/2.6 向量引擎适配器（基于 RESTful API v2，零 gRPC 冲突）。
 * 支持稠密向量检索（image_vec / text_vec）与原生中文 BM25 稀疏检索（caption_bm25）。
 */
@Component
public class MilvusVectorEngine implements VectorEnginePort {
    private final SecretVault secretVault;
    private final ObjectMapper json;
    private final HttpClient httpClient;

    public MilvusVectorEngine(SecretVault secretVault, ObjectMapper json) {
        this.secretVault = secretVault;
        this.json = json;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .build();
    }

    @Override
    public EngineType engineType() {
        return EngineType.MILVUS;
    }

    @Override
    public ConnectionCheckResult testConnection(VectorDatasourceConfig datasource) {
        long start = System.currentTimeMillis();
        try {
            List<String> collections = listCollectionsOrTables(datasource);
            long elapsed = System.currentTimeMillis() - start;
            return new ConnectionCheckResult(true, "Milvus 连接成功，共 " + collections.size() + " 个集合", elapsed, collections);
        } catch (Exception ex) {
            long elapsed = System.currentTimeMillis() - start;
            return new ConnectionCheckResult(false, "Milvus 连接失败：" + ex.getMessage(), elapsed, List.of());
        }
    }

    @Override
    public List<String> listCollectionsOrTables(VectorDatasourceConfig datasource) {
        Map<String, Object> body = new LinkedHashMap<>();
        if (datasource.databaseName() != null && !datasource.databaseName().isBlank()) {
            body.put("dbName", datasource.databaseName());
        }
        JsonNode resp = postJson(datasource, "/v2/vectordb/collections/list", body);
        List<String> out = new ArrayList<>();
        for (JsonNode item : resp.path("data")) {
            out.add(item.asText());
        }
        return out;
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
        Map<String, Object> body = new LinkedHashMap<>();
        if (datasource.databaseName() != null && !datasource.databaseName().isBlank()) {
            body.put("dbName", datasource.databaseName());
        }
        body.put("collectionName", index.collectionOrTable());
        body.put("annsField", vectorField);
        body.put("data", List.of(queryVector));
        body.put("limit", Math.max(1, topK));
        body.put("outputFields", outputFields(mapping));
        String expr = MilvusExprBuilder.buildFilter(mapping, filter);
        if (!expr.isBlank()) {
            body.put("filter", expr);
        }
        JsonNode resp = postJson(datasource, "/v2/vectordb/entities/search", body);
        return parseHits(resp, channel, mapping);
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
        String bm25Field = mapping.bm25Field() != null && !mapping.bm25Field().isBlank()
                ? mapping.bm25Field()
                : "caption_bm25";
        Map<String, Object> body = new LinkedHashMap<>();
        if (datasource.databaseName() != null && !datasource.databaseName().isBlank()) {
            body.put("dbName", datasource.databaseName());
        }
        body.put("collectionName", index.collectionOrTable());
        body.put("annsField", bm25Field);
        body.put("data", List.of(queryText == null ? "" : queryText.trim()));
        body.put("limit", Math.max(1, topK));
        body.put("outputFields", outputFields(mapping));
        String expr = MilvusExprBuilder.buildFilter(mapping, filter);
        if (!expr.isBlank()) {
            body.put("filter", expr);
        }
        JsonNode resp = postJson(datasource, "/v2/vectordb/entities/search", body);
        return parseHits(resp, SearchChannel.FULLTEXT_BM25, mapping);
    }

    private JsonNode postJson(VectorDatasourceConfig ds, String path, Map<String, Object> payload) {
        try {
            String base = buildBaseUrl(ds);
            HttpRequest.Builder req = HttpRequest.newBuilder()
                    .uri(URI.create(base + path))
                    .timeout(Duration.ofSeconds(30))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(payload)));

            String token = buildAuthToken(ds);
            if (token != null && !token.isBlank()) {
                req.header("Authorization", "Bearer " + token);
            }
            HttpResponse<String> resp = httpClient.send(req.build(), HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
                throw new DomainException("VECTOR_ENGINE_ERROR", "Milvus HTTP " + resp.statusCode() + ": " + truncate(resp.body()));
            }
            JsonNode root = json.readTree(resp.body());
            int code = root.path("code").asInt(0);
            if (code != 0 && code != 200) {
                throw new DomainException("VECTOR_ENGINE_ERROR",
                        "Milvus 返回错误 code=" + code + ": " + root.path("message").asText(truncate(resp.body())));
            }
            return root;
        } catch (DomainException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new DomainException("VECTOR_ENGINE_ERROR", "Milvus 请求失败：" + ex.getMessage());
        }
    }

    private List<ChannelHit> parseHits(JsonNode resp, SearchChannel channel, FieldMapping m) {
        List<ChannelHit> out = new ArrayList<>();
        JsonNode data = resp.path("data");
        if (!data.isArray()) {
            return out;
        }
        int rank = 0;
        for (JsonNode item : data) {
            rank++;
            double score = item.path("distance").asDouble(item.path("score").asDouble(0.0));
            String id = textOrNull(item, m.idField(), "id");
            String clipId = textOrNull(item, m.clipIdField(), "clip_id");
            String cameraView = textOrNull(item, m.cameraViewField(), "camera_view");
            String frameId = textOrNull(item, m.frameIdField(), "frame_id");
            String frameTs = textOrNull(item, m.frameTsField(), "frame_ts");
            String frameUri = textOrNull(item, m.frameUriField(), "frame_uri");
            String storageType = textOrNull(item, m.storageTypeField(), "storage_type");
            String vehicleId = textOrNull(item, m.vehicleIdField(), "vehicle_id");
            String city = textOrNull(item, m.cityField(), "city");
            String clipUri = textOrNull(item, m.clipUriField(), "clip_uri");
            String captionZh = textOrNull(item, m.captionZhField(), "caption_zh");
            String embeddingVer = textOrNull(item, m.embeddingVerField(), "embedding_ver");
            Double egoSpeed = doubleOrNull(item, m.egoSpeedField(), "ego_speed");
            Boolean hasTakeover = boolOrNull(item, m.hasTakeoverField(), "has_takeover");
            Boolean labeled = boolOrNull(item, m.labeledField(), "labeled");

            Map<String, Object> scene = new LinkedHashMap<>();
            copySceneKey(item, scene, "weather");
            copySceneKey(item, scene, "lighting");
            copySceneKey(item, scene, "road_type");

            String docKey = (clipId != null && frameId != null)
                    ? clipId + "|" + (cameraView == null ? "" : cameraView) + "|" + frameId
                    : (id != null ? id : String.valueOf(rank));

            FrameDocument doc = new FrameDocument(
                    docKey, frameTs, clipId, cameraView, frameId, null,
                    storageType, frameUri, vehicleId, city, clipUri,
                    egoSpeed, hasTakeover, labeled, embeddingVer, List.of(), captionZh, scene,
                    null, null
            );
            out.add(new ChannelHit(channel, rank, score, doc));
        }
        return out;
    }

    private List<String> outputFields(FieldMapping m) {
        List<String> fields = new ArrayList<>();
        for (String f : List.of(
                m.clipIdField(), m.cameraViewField(), m.frameIdField(), m.frameTsField(),
                m.frameUriField(), m.storageTypeField(), m.vehicleIdField(), m.cityField(),
                m.egoSpeedField(), m.hasTakeoverField(), m.labeledField(), m.embeddingVerField(),
                m.captionZhField()
        )) {
            if (f != null && !f.isBlank() && !fields.contains(f)) {
                fields.add(f);
            }
        }
        // 同时请求常见顶层场景字段（enable_dynamic_field 下兼容）
        for (String extra : List.of("weather", "lighting", "road_type")) {
            if (!fields.contains(extra)) fields.add(extra);
        }
        return fields;
    }

    private String buildBaseUrl(VectorDatasourceConfig ds) {
        String host = ds.host().trim();
        if (host.startsWith("http://") || host.startsWith("https://")) {
            return host.endsWith("/") ? host.substring(0, host.length() - 1) : host;
        }
        return "http://" + host + ":" + ds.port();
    }

    private String buildAuthToken(VectorDatasourceConfig ds) {
        String password = secretVault.decrypt(ds.passwordCipher());
        if (ds.username() != null && !ds.username().isBlank() && password != null && !password.isBlank()) {
            return ds.username() + ":" + password;
        }
        return password;
    }

    private static String textOrNull(JsonNode node, String mapped, String fallback) {
        String key = (mapped != null && !mapped.isBlank()) ? mapped : fallback;
        JsonNode v = node.get(key);
        return v == null || v.isNull() ? null : v.asText();
    }

    private static Double doubleOrNull(JsonNode node, String mapped, String fallback) {
        String key = (mapped != null && !mapped.isBlank()) ? mapped : fallback;
        JsonNode v = node.get(key);
        return v == null || !v.isNumber() ? null : v.asDouble();
    }

    private static Boolean boolOrNull(JsonNode node, String mapped, String fallback) {
        String key = (mapped != null && !mapped.isBlank()) ? mapped : fallback;
        JsonNode v = node.get(key);
        return v == null || !v.isBoolean() ? null : v.asBoolean();
    }

    private static void copySceneKey(JsonNode node, Map<String, Object> scene, String key) {
        JsonNode v = node.get(key);
        if (v != null && !v.isNull() && !v.asText().isBlank()) {
            scene.put(key, v.asText());
        }
    }

    private static String truncate(String s) {
        if (s == null) return "";
        return s.length() <= 400 ? s : s.substring(0, 400) + "...";
    }
}
