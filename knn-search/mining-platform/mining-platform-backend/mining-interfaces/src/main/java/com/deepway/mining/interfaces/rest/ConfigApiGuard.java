package com.deepway.mining.interfaces.rest;

import com.deepway.mining.common.ApiTypes.ApiResponse;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.nio.charset.StandardCharsets;
import java.util.UUID;

/**
 * 基建配置中心接口开关。线上只跑对内检索，配置接口全部关闭；本地调试保持可用。
 */
@Configuration
public class ConfigApiGuard implements WebMvcConfigurer {
    private final boolean enabled;
    private final ObjectMapper json;

    public ConfigApiGuard(@Value("${mining.config-api.enabled:true}") boolean enabled, ObjectMapper json) {
        this.enabled = enabled;
        this.json = json;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        if (enabled) {
            return;
        }
        registry.addInterceptor(new DenyAll(json)).addPathPatterns("/api/config/**");
    }

    /** 关闭时对 /api/config/** 一律 403，返回体沿用统一 ApiResponse 外壳。 */
    static class DenyAll implements org.springframework.web.servlet.HandlerInterceptor {
        private final ObjectMapper json;

        DenyAll(ObjectMapper json) {
            this.json = json;
        }

        @Override
        public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler)
                throws Exception {
            String requestId = request.getHeader("X-Request-Id");
            if (requestId == null || requestId.isBlank()) {
                requestId = UUID.randomUUID().toString();
            }
            response.setStatus(HttpStatus.FORBIDDEN.value());
            response.setContentType("application/json");
            response.setCharacterEncoding(StandardCharsets.UTF_8.name());
            response.getWriter().write(json.writeValueAsString(
                    ApiResponse.error("CONFIG_API_DISABLED", "基建配置接口已关闭（MINING_CONFIG_API_ENABLED=false）", requestId)));
            return false;
        }
    }
}
