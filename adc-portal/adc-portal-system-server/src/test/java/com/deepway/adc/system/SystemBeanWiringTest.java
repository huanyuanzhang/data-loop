package com.deepway.adc.system;

import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.framework.websocket.core.sender.WebSocketMessageSender;
import com.deepway.adc.system.controller.admin.auth.vo.AuthRegisterReqVO;
import com.deepway.adc.system.controller.admin.user.vo.user.UserImportExcelVO;
import com.deepway.adc.system.dal.dataobject.config.ConfigDO;
import com.deepway.adc.system.dal.mysql.config.ConfigMapper;
import com.deepway.adc.system.service.config.ConfigServiceImpl;
import com.deepway.adc.system.service.user.AdminUserServiceImpl;
import jakarta.annotation.Resource;
import java.lang.reflect.Field;
import java.util.List;
import com.deepway.adc.system.api.config.ConfigApi;
import com.deepway.adc.system.api.config.ConfigApiImpl;
import com.deepway.adc.system.api.websocket.WebSocketSenderApi;
import com.deepway.adc.system.api.websocket.WebSocketSenderApiImpl;
import com.deepway.adc.system.controller.admin.notice.NoticeController;
import com.deepway.adc.system.service.config.ConfigService;
import com.deepway.adc.system.service.notice.NoticeService;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class SystemBeanWiringTest {

    @Test
    void userRegistrationAndImportReadConfigurationThroughLocalBeans() {
        try (AnnotationConfigApplicationContext context = new AnnotationConfigApplicationContext()) {
            for (Field field : AdminUserServiceImpl.class.getDeclaredFields()) {
                if (field.isAnnotationPresent(Resource.class) && field.getType() != ConfigApi.class) {
                    context.getBeanFactory().registerSingleton(field.getName(), mock(field.getType()));
                }
            }
            ConfigMapper mapper = mock(ConfigMapper.class);
            context.getBeanFactory().registerSingleton("configMapper", mapper);
            context.register(ConfigServiceImpl.class, ConfigApiImpl.class, AdminUserServiceImpl.class);
            context.refresh();

            AdminUserServiceImpl users = context.getBean(AdminUserServiceImpl.class);
            assertSame(context.getBean(ConfigApi.class), ReflectionTestUtils.getField(users, "configApi"));
            ConfigDO disabled = new ConfigDO();
            disabled.setValue("false");
            when(mapper.selectByKey("system.user.register-enabled")).thenReturn(disabled);
            assertEquals(1_002_003_011, assertThrows(ServiceException.class, () -> users.registerUser(new AuthRegisterReqVO())).getCode());
            assertEquals(1_002_003_009, assertThrows(ServiceException.class, () -> users.importUserList(List.of(new UserImportExcelVO()), false)).getCode());
            verify(mapper).selectByKey("system.user.register-enabled");
            verify(mapper).selectByKey("system.user.init-password");
        }
    }

    @Test
    void wiresLocalImplementationsWithoutFeignClients() {
        try (AnnotationConfigApplicationContext context = new AnnotationConfigApplicationContext()) {
            context.registerBean(ConfigService.class, () -> mock(ConfigService.class));
            context.registerBean(NoticeService.class, () -> mock(NoticeService.class));
            context.registerBean(WebSocketMessageSender.class, () -> mock(WebSocketMessageSender.class));
            context.register(ConfigApiImpl.class, WebSocketSenderApiImpl.class, NoticeController.class);
            context.refresh();

            ConfigApi configApi = context.getBean(ConfigApi.class);
            WebSocketSenderApi senderApi = context.getBean(WebSocketSenderApi.class);
            assertEquals(1, context.getBeansOfType(ConfigApi.class).size());
            assertEquals(1, context.getBeansOfType(WebSocketSenderApi.class).size());
            assertInstanceOf(ConfigApiImpl.class, configApi);
            assertInstanceOf(WebSocketSenderApiImpl.class, senderApi);
            assertSame(senderApi, ReflectionTestUtils.getField(context.getBean(NoticeController.class), "webSocketSenderApi"));
            assertSame(context.getBean(ConfigService.class), ReflectionTestUtils.getField(configApi, "configService"));
            assertSame(context.getBean(WebSocketMessageSender.class), ReflectionTestUtils.getField(senderApi, "webSocketMessageSender"));
        }
    }
}
