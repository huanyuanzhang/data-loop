package com.deepway.mining.interfaces.rest;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.servlet.config.annotation.InterceptorRegistration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ConfigApiGuardTest {

    private final ObjectMapper json = new ObjectMapper().findAndRegisterModules();

    @Test
    void keepsConfigApiUntouchedWhenEnabled() {
        InterceptorRegistry registry = mock(InterceptorRegistry.class);
        new ConfigApiGuard(true, json).addInterceptors(registry);
        verify(registry, never()).addInterceptor(any());
    }

    @Test
    void registersGuardOnConfigPathWhenDisabled() {
        InterceptorRegistry registry = mock(InterceptorRegistry.class);
        InterceptorRegistration registration = mock(InterceptorRegistration.class);
        when(registry.addInterceptor(any())).thenReturn(registration);

        new ConfigApiGuard(false, json).addInterceptors(registry);

        verify(registry).addInterceptor(any(ConfigApiGuard.DenyAll.class));
        verify(registration).addPathPatterns("/api/config/**");
    }

    @Test
    void deniedRequestGetsUnifiedForbiddenShell() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/config/indexes");
        request.addHeader("X-Request-Id", "req-42");
        MockHttpServletResponse response = new MockHttpServletResponse();

        boolean proceed = new ConfigApiGuard.DenyAll(json)
                .preHandle(request, response, new Object());

        assertThat(proceed).isFalse();
        assertThat(response.getStatus()).isEqualTo(403);
        assertThat(response.getContentAsString())
                .contains("\"success\":false")
                .contains("CONFIG_API_DISABLED")
                .contains("req-42");
    }

    @Test
    void generatesRequestIdWhenCallerOmitsIt() throws Exception {
        HttpServletRequest request = new MockHttpServletRequest("GET", "/api/config/storages");
        MockHttpServletResponse response = new MockHttpServletResponse();

        new ConfigApiGuard.DenyAll(json).preHandle(request, response, new Object());

        assertThat(response.getContentAsString()).doesNotContain("\"requestId\":null");
    }
}
