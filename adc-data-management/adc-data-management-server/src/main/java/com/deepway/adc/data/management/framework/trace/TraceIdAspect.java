package com.deepway.adc.data.management.framework.trace;

import lombok.extern.slf4j.Slf4j;
import org.aspectj.lang.ProceedingJoinPoint;
import org.aspectj.lang.annotation.Around;
import org.aspectj.lang.annotation.Aspect;
import org.slf4j.MDC;
import org.springframework.stereotype.Component;

import java.util.UUID;

/**
 * 非HTTP入口的链路追踪切面：统一为 MQ 消费者和 WebSocket 消息注入 tid
 * <p>
 * 覆盖范围：
 * - RocketMQListener.consume() — MQ 消费
 * - TextWebSocketHandler.handleTextMessage() — WebSocket 消息
 * <p>
 * 定时任务由 ScheduledTaskLockAspect 处理，HTTP 由 TraceIdFilter 处理
 */
@Aspect
@Component
@Slf4j
public class TraceIdAspect {

    @Around("(execution(* org.apache.rocketmq.client.core.RocketMQListener+.consume(..)) "
          + "|| execution(* org.springframework.web.socket.handler.TextWebSocketHandler+.handleTextMessage(..))) "
          + "&& within(com.deepway.adc.data.management..*)")
    public Object aroundWithTraceId(ProceedingJoinPoint joinPoint) throws Throwable {
        MDC.put("tid", UUID.randomUUID().toString().replace("-", ""));
        try {
            return joinPoint.proceed();
        } finally {
            MDC.clear();
        }
    }
}
