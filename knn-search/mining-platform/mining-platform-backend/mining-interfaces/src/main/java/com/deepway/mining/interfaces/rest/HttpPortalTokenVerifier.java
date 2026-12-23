package com.deepway.mining.interfaces.rest;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;

/**
 * 调门户（adc-portal，ruoyi-vue-pro 体系）的 OAuth2 token 核验 RPC 端点：
 * GET {portalBaseUrl}{checkPath}?accessToken=... 响应 CommonResult 外壳，code==0 时取 data.userId。
 * 与公司 adc-spring-boot-starter-security 的 TokenAuthenticationFilter 同一核验口径，
 * 但不引入该 starter 的整套 Feign/web/tenant 依赖（会与本仓统一 ApiResponse/RestAdvice 契约冲突）。
 */
public class HttpPortalTokenVerifier implements PortalTokenVerifier {
    private final HttpClient client;
    private final URI checkUri;
    private final ObjectMapper json;
    private final Duration timeout;

    public HttpPortalTokenVerifier(String portalBaseUrl, String checkPath, ObjectMapper json, int timeoutSeconds) {
        this.checkUri = URI.create(trimTrailingSlash(portalBaseUrl) + checkPath);
        this.json = json;
        this.timeout = Duration.ofSeconds(Math.max(1, timeoutSeconds));
        this.client = HttpClient.newBuilder()
                .connectTimeout(this.timeout)
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
    }

    @Override
    public String verify(String accessToken) {
        URI uri = URI.create(checkUri + "?accessToken=" + URLEncoder.encode(accessToken, StandardCharsets.UTF_8));
        HttpRequest request = HttpRequest.newBuilder(uri).GET().timeout(timeout).build();
        HttpResponse<String> response;
        try {
            response = client.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        } catch (IOException ex) {
            throw new Unavailable("门户 token 核验请求失败：" + ex.getMessage(), ex);
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new Unavailable("门户 token 核验被中断", ex);
        }
        // 非 200 说明门户侧路由/服务异常（有效凭证的判定应落在 200 + code 字段），不能替门户宣布 token 无效
        if (response.statusCode() != 200) {
            throw new Unavailable("门户 token 核验返回 HTTP " + response.statusCode());
        }
        JsonNode root;
        try {
            root = json.readTree(response.body());
        } catch (IOException ex) {
            throw new Unavailable("门户 token 核验响应不是 JSON", ex);
        }
        if (root.path("code").asInt(Integer.MIN_VALUE) != 0) {
            return null;
        }
        JsonNode userId = root.path("data").path("userId");
        return userId.isMissingNode() || userId.isNull() ? null : userId.asText();
    }

    private static String trimTrailingSlash(String url) {
        return url.endsWith("/") ? url.substring(0, url.length() - 1) : url;
    }
}
