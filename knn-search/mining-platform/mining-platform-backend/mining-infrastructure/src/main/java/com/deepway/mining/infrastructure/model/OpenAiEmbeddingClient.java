package com.deepway.mining.infrastructure.model;

import com.deepway.mining.application.Ports.EmbeddingClientPort;
import com.deepway.mining.application.Ports.EmbeddingRequest;
import com.deepway.mining.application.Ports.EmbeddingResult;
import com.deepway.mining.application.Ports.SecretVault;
import com.deepway.mining.domain.MiningDomain.DomainException;
import com.deepway.mining.domain.MiningDomain.EmbeddingModelConfig;
import com.deepway.mining.domain.MiningDomain.EmbeddingProviderType;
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
 * OpenAI 兼容 /v1/embeddings 客户端（可接入 Qwen3-Embedding、BGE-M3、vLLM/SGLang 封装服务）。
 */
@Component
public class OpenAiEmbeddingClient implements EmbeddingClientPort {
    private final SecretVault secretVault;
    private final ObjectMapper json;
    private final HttpClient httpClient;

    public OpenAiEmbeddingClient(SecretVault secretVault, ObjectMapper json) {
        this.secretVault = secretVault;
        this.json = json;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(15))
                .build();
    }

    @Override
    public EmbeddingProviderType providerType() {
        return EmbeddingProviderType.OPENAI_COMPAT;
    }

    @Override
    public EmbeddingResult embed(EmbeddingModelConfig model, EmbeddingRequest request) {
        if (request.text() == null || request.text().isBlank()) {
            throw new DomainException("INVALID_EMBEDDING_REQUEST", "OpenAI 兼容协议需要非空文本 input");
        }
        String url = model.endpointUrl().trim();
        if (!url.endsWith("/embeddings")) {
            url = url.endsWith("/") ? url + "v1/embeddings" : url + "/v1/embeddings";
        }
        Map<String, Object> payload = new LinkedHashMap<>();
        if (model.modelName() != null && !model.modelName().isBlank()) {
            payload.put("model", model.modelName());
        }
        String inputText = request.text().trim();
        if (request.instruction() != null && !request.instruction().isBlank()) {
            inputText = "Instruct: " + request.instruction().trim() + "\nQuery: " + inputText;
        }
        payload.put("input", inputText);
        if (request.dimension() > 0) {
            payload.put("dimensions", request.dimension());
        }

        long start = System.currentTimeMillis();
        try {
            HttpRequest.Builder reqBuilder = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofMillis(Math.max(5000, model.timeoutMs())))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(payload)));
            String apiKey = secretVault.decrypt(model.apiKeyCipher());
            if (apiKey != null && !apiKey.isBlank()) {
                reqBuilder.header("Authorization", "Bearer " + apiKey);
            }
            HttpResponse<String> resp = httpClient.send(reqBuilder.build(), HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
                throw new DomainException("EMBEDDING_API_ERROR",
                        "OpenAI 兼容 Embedding 服务返回 HTTP " + resp.statusCode() + "：" + resp.body());
            }
            JsonNode root = json.readTree(resp.body());
            JsonNode vecNode = root.path("data").path(0).path("embedding");
            if (!vecNode.isArray() || vecNode.isEmpty()) {
                throw new DomainException("EMBEDDING_API_ERROR", "响应缺少 data[0].embedding");
            }
            List<Float> vec = new ArrayList<>(vecNode.size());
            double normSq = 0.0;
            for (JsonNode v : vecNode) {
                float f = (float) v.asDouble();
                vec.add(f);
                normSq += (double) f * f;
            }
            if (request.normalize() && normSq > 1e-12) {
                double norm = Math.sqrt(normSq);
                for (int i = 0; i < vec.size(); i++) {
                    vec.set(i, (float) (vec.get(i) / norm));
                }
            }
            return new EmbeddingResult(vec, vec.size(), System.currentTimeMillis() - start);
        } catch (DomainException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new DomainException("EMBEDDING_API_ERROR", "调用 OpenAI 兼容 Embedding 服务失败：" + ex.getMessage());
        }
    }
}
