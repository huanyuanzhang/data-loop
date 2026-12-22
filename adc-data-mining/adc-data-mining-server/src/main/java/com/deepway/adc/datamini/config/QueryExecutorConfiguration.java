package com.deepway.adc.datamini.config;

import org.slf4j.MDC;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.task.TaskDecorator;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.util.Map;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionHandler;
import java.util.concurrent.ThreadPoolExecutor;

/**
 * 查询线程池配置 — 独立于 Spring 默认线程池
 */
@Configuration
public class QueryExecutorConfiguration {

    @Bean("query-executor")
    public Executor queryExecutor(QueryEngineProperties properties) {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        int maxConcurrent = properties.getMaxConcurrentQueries();
        executor.setCorePoolSize(maxConcurrent);
        executor.setMaxPoolSize(maxConcurrent);
        executor.setQueueCapacity(maxConcurrent * 2);
        executor.setThreadNamePrefix("query-exec-");
        executor.setTaskDecorator(new MdcTaskDecorator());
        // 自定义拒绝策略：队列满时抛异常快速失败，由框架 GlobalExceptionHandler 兜底
        executor.setRejectedExecutionHandler(new QueryRejectedHandler());
        executor.initialize();
        return executor;
    }

    /**
     * MDC 透传：查询分支在 query-exec 线程执行，不透传就丢提交线程的 requestId / queryId
     * （生产 JSON 日志由 LogstashEncoder 直接输出 MDC 字段）；任务结束后清理，防线程复用串号
     */
    static class MdcTaskDecorator implements TaskDecorator {
        @Override
        public Runnable decorate(Runnable runnable) {
            Map<String, String> contextMap = MDC.getCopyOfContextMap();
            return () -> {
                if (contextMap != null) {
                    MDC.setContextMap(contextMap);
                }
                try {
                    runnable.run();
                } finally {
                    MDC.clear();
                }
            };
        }
    }

    /**
     * 自定义拒绝策略：队列满时不静默丢弃、不阻塞调用线程，直接抛出由上层统一处理
     */
    static class QueryRejectedHandler implements RejectedExecutionHandler {
        @Override
        public void rejectedExecution(Runnable r, ThreadPoolExecutor executor) {
            throw new IllegalStateException("too_many_requests: query executor queue is full");
        }
    }
}
