package com.deepway.adc.system.migration;

import com.deepway.adc.framework.common.enums.RpcConstants;
import com.deepway.adc.framework.web.config.AdcWebAutoConfiguration;
import com.deepway.adc.framework.web.config.WebProperties;
import com.deepway.adc.system.api.config.ConfigApi;
import com.deepway.adc.system.api.config.ConfigApiImpl;
import com.deepway.adc.system.api.logger.ApiAccessLogApiImpl;
import com.deepway.adc.system.api.logger.ApiErrorLogApiImpl;
import com.deepway.adc.system.api.websocket.WebSocketSenderApi;
import com.deepway.adc.system.api.websocket.WebSocketSenderApiImpl;
import com.deepway.adc.system.controller.admin.auth.AuthController;
import com.deepway.adc.system.controller.admin.config.ConfigController;
import com.deepway.adc.system.controller.admin.logger.ApiAccessLogController;
import com.deepway.adc.system.controller.admin.logger.ApiErrorLogController;
import com.deepway.adc.system.controller.open.ServiceGroupController;
import com.deepway.adc.system.enums.ApiConstants;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.bind.Bindable;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.context.properties.source.ConfigurationPropertySources;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.core.io.ClassPathResource;
import org.springframework.mock.web.MockServletContext;
import org.springframework.web.context.support.StaticWebApplicationContext;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

import java.util.Set;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;

class InfraRouteMigrationTest {

    private StaticWebApplicationContext context;
    private RequestMappingHandlerMapping mapping;

    @BeforeEach
    void registerRealControllersWithFrameworkMapping() throws Exception {
        var sources = new YamlPropertySourceLoader().load("portal", new ClassPathResource("application.yaml"));
        WebProperties properties = new Binder(ConfigurationPropertySources.from(sources)).bind("adc.web", Bindable.of(WebProperties.class)).get();
        mapping = new AdcWebAutoConfiguration().webMvcRegistrations(properties).getRequestMappingHandlerMapping();
        context = new StaticWebApplicationContext();
        context.setServletContext(new MockServletContext());
        for (Object controller : new Object[]{new ConfigController(), new ApiAccessLogController(), new ApiErrorLogController(), new ConfigApiImpl(), new WebSocketSenderApiImpl(), new ApiAccessLogApiImpl(), new ApiErrorLogApiImpl(), new AuthController(), new ServiceGroupController()}) {
            context.getBeanFactory().registerSingleton(controller.getClass().getSimpleName(), controller);
        }
        context.refresh();
        mapping.setApplicationContext(context);
        mapping.afterPropertiesSet();
    }

    @AfterEach
    void closeContext() {
        if (context != null) {
            context.close();
        }
    }

    @Test
    void migratedAdminRoutesRetainExactlyOneInfraPrefix() {
        assertThat(paths(ConfigController.class)).containsExactlyInAnyOrder("/admin-api/infra/config/create", "/admin-api/infra/config/update", "/admin-api/infra/config/delete", "/admin-api/infra/config/delete-list", "/admin-api/infra/config/get", "/admin-api/infra/config/get-value-by-key", "/admin-api/infra/config/page", "/admin-api/infra/config/export-excel");
        assertThat(paths(ApiAccessLogController.class)).containsExactlyInAnyOrder("/admin-api/infra/api-access-log/get", "/admin-api/infra/api-access-log/page", "/admin-api/infra/api-access-log/export-excel");
        assertThat(paths(ApiErrorLogController.class)).containsExactlyInAnyOrder("/admin-api/infra/api-error-log/update-status", "/admin-api/infra/api-error-log/get", "/admin-api/infra/api-error-log/page", "/admin-api/infra/api-error-log/export-excel");
    }

    @Test
    void migratedRpcRoutesRemainInfraWithoutAdminOrDuplicatePrefix() {
        assertThat(paths(ConfigApiImpl.class)).containsExactly("/rpc-api/infra/config/get-value-by-key");
        assertThat(paths(WebSocketSenderApiImpl.class)).containsExactly("/rpc-api/infra/websocket/send");
        assertThat(paths(ApiAccessLogApiImpl.class)).containsExactly("/rpc-api/infra/api-access-log/create");
        assertThat(paths(ApiErrorLogApiImpl.class)).containsExactly("/rpc-api/infra/api-error-log/create");
        assertThat(ApiConstants.NAME).isEqualTo("adc-portal").isEqualTo(RpcConstants.SYSTEM_NAME);
        assertThat(ConfigApi.class.getAnnotation(FeignClient.class).name()).isEqualTo("adc-portal");
        assertThat(WebSocketSenderApi.class.getAnnotation(FeignClient.class).name()).isEqualTo("adc-portal");
    }

    @Test
    void existingAuthAndOpenControllersKeepTheirAdminPrefix() {
        assertThat(paths(AuthController.class)).contains("/admin-api/system/auth/login").allSatisfy(path -> assertThat(path).startsWith("/admin-api/system/auth/").doesNotContain("/admin-api/admin-api/"));
        assertThat(paths(ServiceGroupController.class)).containsExactlyInAnyOrder("/admin-api/open/service-group/create", "/admin-api/open/service-group/update", "/admin-api/open/service-group/update-status", "/admin-api/open/service-group/get", "/admin-api/open/service-group/page", "/admin-api/open/service-group/add-api", "/admin-api/open/service-group/remove-api", "/admin-api/open/service-group/api-list");
    }

    private Set<String> paths(Class<?> controller) {
        return mapping.getHandlerMethods().entrySet().stream().filter(entry -> entry.getValue().getBeanType().equals(controller)).flatMap(entry -> entry.getKey().getPatternValues().stream()).collect(Collectors.toSet());
    }
}
