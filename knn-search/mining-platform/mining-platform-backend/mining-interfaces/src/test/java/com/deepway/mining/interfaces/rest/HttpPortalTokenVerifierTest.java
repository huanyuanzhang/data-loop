package com.deepway.mining.interfaces.rest;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * 对真实 HTTP 回环验证门户 CommonResult 外壳的解析与故障分类，不起 Spring 上下文。
 */
class HttpPortalTokenVerifierTest {

    private static HttpServer server;
    private static String baseUrl;
    private static final AtomicInteger status = new AtomicInteger(200);
    private static final AtomicReference<String> body = new AtomicReference<>();
    private static final AtomicReference<String> lastQuery = new AtomicReference<>();

    @BeforeAll
    static void startServer() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/rpc-api/system/oauth2/token/check", exchange -> {
            lastQuery.set(exchange.getRequestURI().getRawQuery());
            byte[] payload = body.get().getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status.get(), payload.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(payload);
            }
        });
        server.start();
        baseUrl = "http://127.0.0.1:" + server.getAddress().getPort();
    }

    @AfterAll
    static void stopServer() {
        server.stop(0);
    }

    @BeforeEach
    void reset() {
        status.set(200);
        body.set("{\"code\":0,\"msg\":\"\",\"data\":{\"userId\":1001,\"userType\":2,\"expiresTime\":[2026,12,17,12,0,0]}}");
    }

    private HttpPortalTokenVerifier verifier() {
        return new HttpPortalTokenVerifier(baseUrl, "/rpc-api/system/oauth2/token/check", new ObjectMapper(), 5);
    }

    @Test
    void returnsUserIdOnCommonResultSuccess() {
        assertThat(verifier().verify("token-abc")).isEqualTo("1001");
    }

    @Test
    void trailingSlashInBaseUrlDoesNotDoubleUp() {
        HttpPortalTokenVerifier v = new HttpPortalTokenVerifier(
                baseUrl + "/", "/rpc-api/system/oauth2/token/check", new ObjectMapper(), 5);
        assertThat(v.verify("token-abc")).isEqualTo("1001");
    }

    @Test
    void rejectsTokenWhenBusinessCodeIsNotZero() {
        body.set("{\"code\":401,\"msg\":\"token已过期\",\"data\":null}");
        assertThat(verifier().verify("expired")).isNull();
    }

    @Test
    void treatsSuccessWithoutUserIdAsInvalid() {
        body.set("{\"code\":0,\"data\":{\"userType\":2}}");
        assertThat(verifier().verify("odd")).isNull();
    }

    @Test
    void httpErrorIsUnavailableNotInvalid() {
        status.set(500);
        body.set("boom");
        assertThatThrownBy(() -> verifier().verify("t"))
                .isInstanceOf(PortalTokenVerifier.Unavailable.class)
                .hasMessageContaining("HTTP 500");
    }

    @Test
    void nonJsonBodyIsUnavailable() {
        body.set("<html>login required</html>");
        assertThatThrownBy(() -> verifier().verify("t"))
                .isInstanceOf(PortalTokenVerifier.Unavailable.class)
                .hasMessageContaining("不是 JSON");
    }

    @Test
    void accessTokenIsUrlEncodedInQuery() {
        verifier().verify("a b+c/d=");
        assertThat(URLDecoder.decode(lastQuery.get(), StandardCharsets.UTF_8))
                .isEqualTo("accessToken=a b+c/d=");
    }

    @Test
    void unreachablePortalIsUnavailable() throws IOException {
        HttpServer ephemeral = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        ephemeral.start();
        int port = ephemeral.getAddress().getPort();
        ephemeral.stop(0);
        HttpPortalTokenVerifier dead = new HttpPortalTokenVerifier(
                "http://127.0.0.1:" + port, "/rpc-api/system/oauth2/token/check", new ObjectMapper(), 2);
        assertThatThrownBy(() -> dead.verify("t")).isInstanceOf(PortalTokenVerifier.Unavailable.class);
    }
}
