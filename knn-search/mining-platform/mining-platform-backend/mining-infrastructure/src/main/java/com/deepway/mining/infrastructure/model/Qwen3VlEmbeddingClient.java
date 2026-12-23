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
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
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
 * Qwen3-VL-Embedding 在线服务客户端（严格对齐 docs/qwen3-vl-embedding-8b-api.md）。
 * 支持纯文本、base64 图片、URL 图片以及图文混合编码，支持 MRL dimension 截断与 503 冷启动重试。
 */
@Component
public class Qwen3VlEmbeddingClient implements EmbeddingClientPort {
    private static final Logger log = LoggerFactory.getLogger(Qwen3VlEmbeddingClient.class);

    private final SecretVault secretVault;
    private final ObjectMapper json;
    private final HttpClient httpClient;

    public Qwen3VlEmbeddingClient(SecretVault secretVault, ObjectMapper json) {
        this.secretVault = secretVault;
        this.json = json;
        this.httpClient = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(15))
                .build();
    }

    @Override
    public EmbeddingProviderType providerType() {
        return EmbeddingProviderType.QWEN3_VL_HTTP;
    }

    @Override
    public EmbeddingResult embed(EmbeddingModelConfig model, EmbeddingRequest request) {
        boolean hasImageBase64 = notBlank(request.imageBase64());
        boolean hasImageUrl = notBlank(request.imageUrl());
        boolean hasText = notBlank(request.text());
        if (!hasImageBase64 && !hasImageUrl && !hasText) {
            throw new DomainException("INVALID_EMBEDDING_REQUEST", "文本或图片输入不能同时为空");
        }

        String targetUrl = resolveEndpoint(model.endpointUrl(), hasImageBase64, hasImageUrl);
        Map<String, Object> item = new LinkedHashMap<>();
        if (hasImageBase64) {
            item.put("image", request.imageBase64().trim());
        } else if (hasImageUrl) {
            item.put("image", request.imageUrl().trim());
        }
        if (hasText) {
            item.put("text", request.text().trim());
        }
        if (notBlank(request.instruction())) {
            item.put("instruction", request.instruction().trim());
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("inputs", List.of(item));
        payload.put("normalize", request.normalize());
        if (request.dimension() > 0) {
            payload.put("dimension", request.dimension());
        }

        int timeoutMs = Math.max(5000, model.timeoutMs());
        String apiKey = secretVault.decrypt(model.apiKeyCipher());

        long start = System.currentTimeMillis();
        String lastError = null;
        for (int attempt = 1; attempt <= 4; attempt++) {
            try {
                HttpRequest.Builder reqBuilder = HttpRequest.newBuilder()
                        .uri(URI.create(targetUrl))
                        .timeout(Duration.ofMillis(timeoutMs))
                        .header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(payload)));
                if (notBlank(apiKey)) {
                    reqBuilder.header("Authorization", "Bearer " + apiKey);
                }

                HttpResponse<String> resp = httpClient.send(reqBuilder.build(), HttpResponse.BodyHandlers.ofString());
                if (resp.statusCode() == 503 && attempt < 4) {
                    lastError = "模型冷启动加载中（HTTP 503）：" + truncate(resp.body());
                    log.warn("Qwen3-VL embedding 503 (attempt {}/4), retrying after backoff...", attempt);
                    Thread.sleep(attempt * 3000L);
                    continue;
                }
                if (resp.statusCode() == 503) {
                    throw new DomainException("EMBEDDING_MODEL_LOADING", "Embedding 模型正在唤醒加载，请稍后重试：" + truncate(resp.body()));
                }
                if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
                    throw new DomainException("EMBEDDING_API_ERROR",
                            "Embedding 服务返回 HTTP " + resp.statusCode() + "：" + truncate(resp.body()));
                }

                JsonNode root = json.readTree(resp.body());
                JsonNode embeddings = root.path("embeddings");
                if (!embeddings.isArray() || embeddings.isEmpty() || !embeddings.get(0).isArray()) {
                    throw new DomainException("EMBEDDING_API_ERROR", "Embedding 响应缺少 embeddings 数组");
                }
                JsonNode first = embeddings.get(0);
                List<Float> vec = new ArrayList<>(first.size());
                for (JsonNode v : first) {
                    vec.add((float) v.asDouble());
                }
                int dim = root.path("dimension").asInt(vec.size());
                if (request.dimension() > 0 && vec.size() != request.dimension()) {
                    throw new DomainException("EMBEDDING_DIM_MISMATCH",
                            "期望向量维度 " + request.dimension() + "，但模型返回 " + vec.size());
                }
                return new EmbeddingResult(vec, dim, System.currentTimeMillis() - start);
            } catch (DomainException ex) {
                throw ex;
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                throw new DomainException("EMBEDDING_API_ERROR", "Embedding 请求被中断");
            } catch (Exception ex) {
                lastError = ex.getMessage();
                if (attempt == 4) {
                    throw new DomainException("EMBEDDING_API_ERROR", "调用 Qwen3-VL Embedding 服务失败：" + lastError);
                }
                try {
                    Thread.sleep(attempt * 1000L);
                } catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                    throw new DomainException("EMBEDDING_API_ERROR", "Embedding 请求被中断");
                }
            }
        }
        throw new DomainException("EMBEDDING_API_ERROR", "调用 Qwen3-VL Embedding 服务失败：" + lastError);
    }

    /**
     * 纯文本走 {@code /embed}。{@code /embed/base64} 和 {@code /embed/url} 都要求带图片，
     * 文本检索打到这两个地址会被服务拒绝。
     */
    static String resolveEndpoint(String baseUrl, boolean hasImageBase64, boolean hasImageUrl) {
        String trimmed = baseUrl.trim();
        while (trimmed.endsWith("/")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        if (trimmed.endsWith("/embed/base64") || trimmed.endsWith("/embed/url") || trimmed.endsWith("/embed")) {
            return trimmed;
        }
        if (hasImageBase64) {
            return trimmed + "/embed/base64";
        }
        if (hasImageUrl) {
            return trimmed + "/embed/url";
        }
        return trimmed + "/embed";
    }

    private static boolean notBlank(String s) {
        return s != null && !s.isBlank();
    }

    private static String truncate(String s) {
        if (s == null) return "";
        return s.length() <= 400 ? s : s.substring(0, 400) + "...";
    }
}
