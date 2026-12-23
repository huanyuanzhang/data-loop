package com.deepway.mining.interfaces.rest;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class PortalTokenAuthFilterTest {

    private final ObjectMapper json = new ObjectMapper().findAndRegisterModules();

    /** 命中返回用户 ID，未命中返回 null；置 unavailable 模拟核验服务不可达；顺带计调用次数。 */
    private static class StubVerifier implements PortalTokenVerifier {
        final Map<String, String> users = new HashMap<>();
        boolean unavailable;
        int calls;

        @Override
        public String verify(String accessToken) {
            calls++;
            if (unavailable) {
                throw new Unavailable("portal down");
            }
            return users.get(accessToken);
        }
    }

    private static class CapturingChain implements FilterChain {
        ServletRequest request;
        boolean called;

        @Override
        public void doFilter(ServletRequest request, ServletResponse response) {
            this.request = request;
            this.called = true;
        }
    }

    private StubVerifier verifier;
    private PortalTokenAuthFilter filter;
    private CapturingChain chain;

    @BeforeEach
    void setUp() {
        verifier = new StubVerifier();
        verifier.users.put("good", "1001");
        filter = new PortalTokenAuthFilter(verifier, json);
        chain = new CapturingChain();
    }

    private MockHttpServletResponse doFilter(MockHttpServletRequest request) throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilter(request, response, chain);
        return response;
    }

    @Test
    void searchPathWithoutTokenGets401UnifiedShell() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/search/text");
        request.addHeader("X-Request-Id", "req-9");

        MockHttpServletResponse response = doFilter(request);

        assertThat(chain.called).isFalse();
        assertThat(response.getStatus()).isEqualTo(401);
        assertThat(response.getContentAsString())
                .contains("\"success\":false")
                .contains("UNAUTHORIZED")
                .contains("req-9");
    }

    @Test
    void mediaPathWithInvalidTokenGets401() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/media/frame");
        request.addHeader("Authorization", "Bearer bogus");

        MockHttpServletResponse response = doFilter(request);

        assertThat(chain.called).isFalse();
        assertThat(response.getStatus()).isEqualTo(401);
        assertThat(response.getContentAsString()).contains("门户登录凭证无效或已过期");
    }

    @Test
    void validTokenOverridesSelfDeclaredUserIdHeader() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/internal/semantic/recall");
        request.addHeader("Authorization", "Bearer good");
        request.addHeader(PortalTokenAuthFilter.USER_ID_HEADER, "mallory");

        doFilter(request);

        assertThat(chain.called).isTrue();
        HttpServletRequest wrapped = (HttpServletRequest) chain.request;
        assertThat(wrapped.getHeader(PortalTokenAuthFilter.USER_ID_HEADER)).isEqualTo("1001");
        assertThat(Collections.list(wrapped.getHeaders(PortalTokenAuthFilter.USER_ID_HEADER))).containsExactly("1001");
        assertThat(Collections.list(wrapped.getHeaderNames())).contains(PortalTokenAuthFilter.USER_ID_HEADER);
    }

    @Test
    void bareTokenWithoutBearerPrefixIsAccepted() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/search/clip");
        request.addHeader("Authorization", "good");

        doFilter(request);

        assertThat(chain.called).isTrue();
        assertThat(verifier.calls).isEqualTo(1);
    }

    @Test
    void internalWithoutAuthorizationKeepsLegacySelfDeclaration() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/internal/semantic/history");
        request.addHeader(PortalTokenAuthFilter.USER_ID_HEADER, "wyang");

        MockHttpServletResponse response = doFilter(request);

        assertThat(response.getStatus()).isEqualTo(200);
        assertThat(chain.called).isTrue();
        // 挖掘后端服务端调用原样透传：请求对象没有被包装，自律头仍是调用方自己声明的
        assertThat(chain.request).isSameAs(request);
        assertThat(request.getHeader(PortalTokenAuthFilter.USER_ID_HEADER)).isEqualTo("wyang");
        assertThat(verifier.calls).isZero();
    }

    @Test
    void internalWithPresentedTokenMustBeValid() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/internal/semantic/recall");
        request.addHeader("Authorization", "Bearer bogus");

        MockHttpServletResponse response = doFilter(request);

        assertThat(chain.called).isFalse();
        assertThat(response.getStatus()).isEqualTo(401);
    }

    @Test
    void verifierUnavailableYields503InsteadOfBlamingTheUser() throws Exception {
        verifier.unavailable = true;
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/search/history");
        request.addHeader("Authorization", "Bearer good");

        MockHttpServletResponse response = doFilter(request);

        assertThat(chain.called).isFalse();
        assertThat(response.getStatus()).isEqualTo(503);
        assertThat(response.getContentAsString()).contains("AUTH_SERVICE_UNAVAILABLE");
    }

    @Test
    void blankBearerValueCountsAsMissingToken() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/search/image");
        request.addHeader("Authorization", "Bearer    ");

        MockHttpServletResponse response = doFilter(request);

        assertThat(chain.called).isFalse();
        assertThat(response.getStatus()).isEqualTo(401);
        assertThat(response.getContentAsString()).contains("缺少门户登录凭证");
    }
}
