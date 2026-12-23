package com.deepway.mining.interfaces.rest;

import com.deepway.mining.common.ApiTypes.ApiResponse;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Enumeration;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * 门户直连锁：验门户 Bearer token，通过后把门户用户身份覆写进 X-Mining-User-Id 头再放行，
 * 下游控制器（公开检索/对内接口）沿用同一个头取身份，无需各自感知 token。
 *
 * 路径策略（由 FilterRegistrationBean 限定在 /api/search/*、/api/media/*、/api/internal/*、/api/config/*）：
 * - /api/search/**、/api/media/**：无 token 或 token 无效一律 401；核验服务不可达回 503。
 * - /api/internal/**：挖掘后端是服务端调用、现阶段不带 Authorization（转发线休眠但仍可用），
 *   因此不带 Authorization 时维持 X-Mining-User-Id 自律头原样放行；一旦带了 Authorization
 *   就必须有效，且身份以 token 为准覆写自律头，防止伪造他人身份。
 * - /api/config/**：本批起纳入挂载范围（门户全页面嵌入，配置页对管理员开放），
 *   与 search/media 同口径强制核验；ConfigApiGuard 开关仍是配置 API 的总闸（执行顺序：本过滤器是 Servlet Filter，先于作为 HandlerInterceptor 的 ConfigApiGuard 执行，即先过锁再过 guard），
 *   mining.auth.enabled=false 时本过滤器整体不装配，本地调试台不受影响。actuator 健康检查不在挂载范围。
 */
public class PortalTokenAuthFilter extends OncePerRequestFilter {
    /** 与对内接口既有自律头同名：过滤器覆写后控制器代码零改动。 */
    public static final String USER_ID_HEADER = "X-Mining-User-Id";
    static final String INTERNAL_PREFIX = "/api/internal/";

    private static final Logger log = LoggerFactory.getLogger(PortalTokenAuthFilter.class);

    private final PortalTokenVerifier verifier;
    private final ObjectMapper json;

    public PortalTokenAuthFilter(PortalTokenVerifier verifier, ObjectMapper json) {
        this.verifier = verifier;
        this.json = json;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String token = extractBearerToken(request.getHeader("Authorization"));
        if (token == null && request.getRequestURI().startsWith(INTERNAL_PREFIX)) {
            chain.doFilter(request, response);
            return;
        }
        if (token == null) {
            deny(response, HttpStatus.UNAUTHORIZED, "UNAUTHORIZED",
                    "缺少门户登录凭证（Authorization: Bearer <token>）", request);
            return;
        }
        String userId;
        try {
            userId = verifier.verify(token);
        } catch (PortalTokenVerifier.Unavailable ex) {
            log.warn("门户 token 核验不可用: {}", ex.getMessage());
            deny(response, HttpStatus.SERVICE_UNAVAILABLE, "AUTH_SERVICE_UNAVAILABLE",
                    "门户登录核验服务暂不可达，请稍后重试", request);
            return;
        }
        if (userId == null || userId.isBlank()) {
            deny(response, HttpStatus.UNAUTHORIZED, "UNAUTHORIZED",
                    "门户登录凭证无效或已过期，请重新登录门户", request);
            return;
        }
        chain.doFilter(new AuthenticatedRequest(request, userId.trim()), response);
    }

    /** 允许 "Bearer xxx" 与裸 token 两种写法；只有 Bearer 前缀没有内容视为未带凭证。 */
    static String extractBearerToken(String headerValue) {
        if (headerValue == null) {
            return null;
        }
        String value = headerValue.trim();
        if (value.regionMatches(true, 0, "Bearer", 0, 6)) {
            value = value.substring(6).trim();
        }
        return value.isEmpty() ? null : value;
    }

    /** 拒绝响应沿用统一 ApiResponse 外壳（同 ConfigApiGuard.DenyAll），前端按既有契约解析。 */
    private void deny(HttpServletResponse response, HttpStatus status, String code, String message,
                      HttpServletRequest request) throws IOException {
        String requestId = request.getHeader("X-Request-Id");
        if (requestId == null || requestId.isBlank()) {
            requestId = UUID.randomUUID().toString();
        }
        response.setStatus(status.value());
        response.setContentType("application/json");
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.getWriter().write(json.writeValueAsString(ApiResponse.error(code, message, requestId)));
    }

    static class AuthenticatedRequest extends HttpServletRequestWrapper {
        private final String userId;

        AuthenticatedRequest(HttpServletRequest request, String userId) {
            super(request);
            this.userId = userId;
        }

        @Override
        public String getHeader(String name) {
            return USER_ID_HEADER.equalsIgnoreCase(name) ? userId : super.getHeader(name);
        }

        @Override
        public Enumeration<String> getHeaders(String name) {
            if (USER_ID_HEADER.equalsIgnoreCase(name)) {
                return Collections.enumeration(List.of(userId));
            }
            return super.getHeaders(name);
        }

        @Override
        public Enumeration<String> getHeaderNames() {
            Set<String> names = new LinkedHashSet<>();
            Enumeration<String> original = super.getHeaderNames();
            while (original != null && original.hasMoreElements()) {
                names.add(original.nextElement());
            }
            names.add(USER_ID_HEADER);
            return Collections.enumeration(names);
        }
    }
}
