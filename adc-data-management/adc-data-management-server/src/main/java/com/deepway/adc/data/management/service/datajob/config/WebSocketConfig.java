package com.deepway.adc.data.management.service.datajob.config;

import com.deepway.adc.data.management.service.datajob.websocket.AgentWebSocketHandler;
import com.deepway.adc.data.management.service.datajob.websocket.AgentWebSocketAuthInterceptor;
import jakarta.annotation.Resource;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;

/**
 * WebSocket 配置
 */
@Configuration
@EnableWebSocket
public class WebSocketConfig implements WebSocketConfigurer {

    @Resource
    private AgentWebSocketHandler agentWebSocketHandler;

    @Resource
    private AgentWebSocketAuthInterceptor agentWebSocketAuthInterceptor;

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(agentWebSocketHandler, "/ws/v1/data-slice-agent")
                .addInterceptors(agentWebSocketAuthInterceptor)
                .setAllowedOrigins("*");
    }
}
