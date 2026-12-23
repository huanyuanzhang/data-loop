package com.deepway.mining.infrastructure.model;

import com.deepway.mining.application.Ports.RerankCandidate;
import com.deepway.mining.application.Ports.RerankScore;
import com.deepway.mining.application.Ports.RerankerClientPort;
import com.deepway.mining.application.Ports.SecretVault;
import com.deepway.mining.domain.MiningDomain.DomainException;
import com.deepway.mining.domain.MiningDomain.RerankerInputMode;
import com.deepway.mining.domain.MiningDomain.RerankerModelConfig;
import com.deepway.mining.domain.MiningDomain.RerankerProviderType;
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
 * 可插拔 HTTP Reranker 模型客户端：
 * - QWEN3_VL_RERANKER：发送 query + documents([{id, text, image}])，解析 results/scores
 * - COHERE_COMPAT：发送 standard /rerank ({model, query, documents: [string]})，解析 results[{index, relevance_score}]
 * - CUSTOM_HTTP：发送通用 JSON ({query, candidates: [{id, text, image}]})，兼容 results / scores 两种常见返回
 */
@Component
public class HttpRerankerClient implements RerankerClientPort {
    private final SecretVault secretVault;
    private final ObjectMapper json;
    private final HttpClient httpClient;

    public HttpRerankerClient(SecretVault secretVault, ObjectMapper json) {
        this.secretVault = secretVault;
        this.json = json;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(15))
                .build();
    }

    @Override
    public List<RerankScore> rerank(
            RerankerModelConfig model,
            String queryText,
            List<RerankCandidate> candidates
    ) {
        if (candidates == null || candidates.isEmpty()) {
            return List.of();
        }
        Map<String, Object> payload = buildPayload(model, queryText, candidates);
        try {
            HttpRequest.Builder reqBuilder = HttpRequest.newBuilder()
                    .uri(URI.create(model.endpointUrl().trim()))
                    .timeout(Duration.ofMillis(Math.max(5000, model.timeoutMs())))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(payload)));
            String apiKey = secretVault.decrypt(model.apiKeyCipher());
            if (apiKey != null && !apiKey.isBlank()) {
                reqBuilder.header("Authorization", "Bearer " + apiKey);
            }

            HttpResponse<String> resp = httpClient.send(reqBuilder.build(), HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
                throw new DomainException("RERANKER_API_ERROR",
                        "Reranker 服务返回 HTTP " + resp.statusCode() + "：" + resp.body());
            }
            return parseScores(json.readTree(resp.body()), candidates);
        } catch (DomainException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new DomainException("RERANKER_API_ERROR", "调用 Reranker 服务失败：" + ex.getMessage());
        }
    }

    private Map<String, Object> buildPayload(
            RerankerModelConfig model,
            String queryText,
            List<RerankCandidate> candidates
    ) {
        Map<String, Object> payload = new LinkedHashMap<>();
        if (model.modelName() != null && !model.modelName().isBlank()) {
            payload.put("model", model.modelName());
        }
        payload.put("query", queryText == null ? "" : queryText);

        if (model.providerType() == RerankerProviderType.COHERE_COMPAT) {
            List<String> docs = candidates.stream()
                    .map(c -> c.text() == null ? "" : c.text())
                    .toList();
            payload.put("documents", docs);
            return payload;
        }

        List<Map<String, Object>> docs = new ArrayList<>(candidates.size());
        for (RerankCandidate c : candidates) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", c.docKey());
            if (c.text() != null && !c.text().isBlank()) {
                item.put("text", c.text());
            }
            if (model.inputMode() == RerankerInputMode.IMAGE_TEXT && c.imageBase64() != null && !c.imageBase64().isBlank()) {
                item.put("image", c.imageBase64());
            }
            docs.add(item);
        }
        payload.put(model.providerType() == RerankerProviderType.QWEN3_VL_RERANKER ? "documents" : "candidates", docs);
        return payload;
    }

    private List<RerankScore> parseScores(JsonNode root, List<RerankCandidate> candidates) {
        List<RerankScore> out = new ArrayList<>();
        JsonNode results = root.path("results");
        if (results.isArray()) {
            for (JsonNode item : results) {
                double score = item.path("relevance_score").asDouble(item.path("score").asDouble(0.0));
                if (item.has("id") && !item.get("id").isNull()) {
                    out.add(new RerankScore(item.get("id").asText(), score));
                } else if (item.has("index")) {
                    int idx = item.get("index").asInt(-1);
                    if (idx >= 0 && idx < candidates.size()) {
                        out.add(new RerankScore(candidates.get(idx).docKey(), score));
                    }
                }
            }
            return out;
        }
        JsonNode scores = root.path("scores");
        if (scores.isArray()) {
            for (int i = 0; i < Math.min(scores.size(), candidates.size()); i++) {
                out.add(new RerankScore(candidates.get(i).docKey(), scores.get(i).asDouble(0.0)));
            }
            return out;
        }
        throw new DomainException("RERANKER_API_ERROR", "无法解析 Reranker 响应（需包含 results 或 scores 数组）");
    }
}
