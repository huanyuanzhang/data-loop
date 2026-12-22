package com.deepway.adc.data.management.service.datajob.websocket;

import com.deepway.adc.data.management.service.datajob.config.DataJobProperties;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.stereotype.Component;
import org.springframework.util.CollectionUtils;
import org.springframework.util.StringUtils;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.server.HandshakeInterceptor;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Agent WebSocket 握手鉴权。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class AgentWebSocketAuthInterceptor implements HandshakeInterceptor {

    private static final String AUTH_TOKEN_HEADER = "X-Auth-Token";

    private final DataJobProperties dataJobProperties;

    @Override
    public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response,
                                   WebSocketHandler wsHandler, Map<String, Object> attributes) {
        List<String> configuredTokens = dataJobProperties.getWsAuthTokens();
        if (CollectionUtils.isEmpty(configuredTokens)) {
            log.warn("Agent WebSocket 鉴权失败，未配置 adc.datajob.ws-auth-tokens");
            response.setStatusCode(HttpStatus.UNAUTHORIZED);
            return false;
        }

        String requestToken = resolveToken(request);
        if (!StringUtils.hasText(requestToken)) {
            log.warn("Agent WebSocket 鉴权失败，缺少token，uri={}", request.getURI());
            response.setStatusCode(HttpStatus.UNAUTHORIZED);
            return false;
        }
        boolean matched = configuredTokens.stream()
                .filter(StringUtils::hasText)
                .anyMatch(configuredToken -> constantTimeEquals(configuredToken.trim(), requestToken.trim()));
        if (!matched) {
            log.warn("Agent WebSocket 鉴权失败，token无效，uri={}", request.getURI());
            response.setStatusCode(HttpStatus.UNAUTHORIZED);
        }
        return matched;
    }

    @Override
    public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response,
                               WebSocketHandler wsHandler, Exception exception) {
        // no-op
    }

    private String resolveToken(ServerHttpRequest request) {
        HttpHeaders headers = request.getHeaders();
        return headers.getFirst(AUTH_TOKEN_HEADER);
    }

    private boolean constantTimeEquals(String expected, String actual) {
        byte[] expectedBytes = Optional.ofNullable(expected).orElse("").getBytes(StandardCharsets.UTF_8);
        byte[] actualBytes = Optional.ofNullable(actual).orElse("").getBytes(StandardCharsets.UTF_8);
        return MessageDigest.isEqual(expectedBytes, actualBytes);
    }
}
