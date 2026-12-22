package com.deepway.adc.system.migration;

import com.deepway.adc.framework.common.enums.UserTypeEnum;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.framework.common.util.json.JsonUtils;
import com.deepway.adc.framework.websocket.core.sender.WebSocketMessageSender;
import com.deepway.adc.system.api.config.ConfigApiImpl;
import com.deepway.adc.system.api.websocket.WebSocketSenderApiImpl;
import com.deepway.adc.system.api.websocket.dto.WebSocketSendReqDTO;
import com.deepway.adc.system.controller.admin.config.ConfigController;
import com.deepway.adc.system.controller.admin.notice.NoticeController;
import com.deepway.adc.system.dal.dataobject.config.ConfigDO;
import com.deepway.adc.system.dal.dataobject.notice.NoticeDO;
import com.deepway.adc.system.dal.mysql.config.ConfigMapper;
import com.deepway.adc.system.dal.mysql.notice.NoticeMapper;
import com.deepway.adc.system.enums.config.ConfigTypeEnum;
import com.deepway.adc.system.service.config.ConfigServiceImpl;
import com.deepway.adc.system.service.notice.NoticeServiceImpl;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class ConfigAndWebSocketMigrationTest {

    private ConfigMapper configMapper;
    private ConfigServiceImpl configService;
    private ConfigApiImpl configApi;
    private ConfigController configController;
    private WebSocketMessageSender sender;
    private WebSocketSenderApiImpl socketApi;

    @BeforeEach
    void wireRealServicesAndLocalApis() {
        configMapper = mock(ConfigMapper.class);
        configService = new ConfigServiceImpl();
        ReflectionTestUtils.setField(configService, "configMapper", configMapper);
        configApi = new ConfigApiImpl();
        ReflectionTestUtils.setField(configApi, "configService", configService);
        configController = new ConfigController();
        ReflectionTestUtils.setField(configController, "configService", configService);
        sender = mock(WebSocketMessageSender.class);
        socketApi = new WebSocketSenderApiImpl();
        ReflectionTestUtils.setField(socketApi, "webSocketMessageSender", sender);
    }

    @Test
    void missingConfigReturnsSuccessfulNullThroughRpcAndAdmin() {
        var rpc = configApi.getConfigValueByKey("missing");
        var admin = configController.getConfigKey("missing");
        assertThat(rpc.getCode()).isZero();
        assertThat(rpc.getData()).isNull();
        assertThat(admin.getCode()).isZero();
        assertThat(admin.getData()).isNull();
        verify(configMapper, times(2)).selectByKey("missing");
    }

    @ParameterizedTest
    @CsvSource({"false, false", "false, true", "true, false", "true, true"})
    void rpcReturnsConfigRegardlessOfVisibilityButAdminRejectsHiddenValue(boolean visible, String value) {
        ConfigDO config = new ConfigDO();
        config.setConfigKey("feature.enabled");
        config.setValue(value);
        config.setVisible(visible);
        when(configMapper.selectByKey("feature.enabled")).thenReturn(config);

        var result = configApi.getConfigValueByKey("feature.enabled");
        assertThat(result.getCode()).isZero();
        assertThat(result.getData()).isEqualTo(value);
        if (visible) {
            assertThat(configController.getConfigKey("feature.enabled").getData()).isEqualTo(value);
        } else {
            ServiceException error = assertThrows(ServiceException.class, () -> configController.getConfigKey("feature.enabled"));
            assertThat(error.getCode()).isEqualTo(1_001_000_004);
        }
        verify(configMapper, times(2)).selectByKey("feature.enabled");
    }

    @Test
    void configGuardsKeepOriginalErrorCodesAndNeverDeleteSystemConfig() {
        assertThat(assertThrows(ServiceException.class, () -> configService.validateConfigExists(1L)).getCode()).isEqualTo(1_001_000_001);
        ConfigDO config = new ConfigDO();
        config.setId(2L);
        config.setType(ConfigTypeEnum.SYSTEM.getType());
        when(configMapper.selectByKey("reserved")).thenReturn(config);
        when(configMapper.selectById(2L)).thenReturn(config);
        assertThat(assertThrows(ServiceException.class, () -> configService.validateConfigKeyUnique(null, "reserved")).getCode()).isEqualTo(1_001_000_002);
        assertThat(assertThrows(ServiceException.class, () -> configService.deleteConfig(2L)).getCode()).isEqualTo(1_001_000_003);
        verify(configMapper, never()).deleteById(2L);
    }

    @Test
    void websocketSessionTakesPrecedenceOverUserAndBroadcast() {
        var request = message().setSessionId("session-7").setUserType(2).setUserId(7L);
        assertThat(socketApi.send(request).getData()).isTrue();
        verify(sender).send("session-7", "migration-event", "{\"id\":7}");
        verifyNoMoreInteractions(sender);
    }

    @Test
    void websocketEmptySessionFallsBackToSpecificUser() {
        var request = message().setSessionId("").setUserType(2).setUserId(7L);
        assertThat(socketApi.send(request).getData()).isTrue();
        verify(sender).send(2, 7L, "migration-event", "{\"id\":7}");
        verifyNoMoreInteractions(sender);
    }

    @Test
    void websocketUserTypeAloneBroadcastsToThatType() {
        assertThat(socketApi.send(message().setUserType(2)).getData()).isTrue();
        verify(sender).send(2, "migration-event", "{\"id\":7}");
        verifyNoMoreInteractions(sender);
    }

    @Test
    void websocketMissingTargetRemainsSuccessfulNoOp() {
        assertThat(socketApi.send(message().setUserId(7L)).getData()).isTrue();
        verifyNoInteractions(sender);
    }

    @Test
    void noticePushTraversesLocalApiAndBroadcastsOriginalNoticePushPayload() {
        NoticeMapper mapper = mock(NoticeMapper.class);
        NoticeServiceImpl service = new NoticeServiceImpl();
        ReflectionTestUtils.setField(service, "noticeMapper", mapper);
        NoticeController controller = new NoticeController();
        ReflectionTestUtils.setField(controller, "noticeService", service);
        ReflectionTestUtils.setField(controller, "webSocketSenderApi", socketApi);
        NoticeDO notice = new NoticeDO();
        notice.setId(7L);
        notice.setTitle("迁移通知");
        notice.setContent("原消息内容");
        notice.setType(1);
        notice.setStatus(0);
        when(mapper.selectById(7L)).thenReturn(notice);

        assertThat(controller.push(7L).getData()).isTrue();
        ArgumentCaptor<String> payload = ArgumentCaptor.forClass(String.class);
        verify(sender).send(eq(UserTypeEnum.ADMIN.getValue()), eq("notice-push"), payload.capture());
        assertThat(JsonUtils.parseObject(payload.getValue(), NoticeDO.class)).usingRecursiveComparison().isEqualTo(notice);
        verify(mapper).selectById(7L);
        verifyNoMoreInteractions(sender);
    }

    private WebSocketSendReqDTO message() {
        return new WebSocketSendReqDTO().setMessageType("migration-event").setMessageContent("{\"id\":7}");
    }
}
