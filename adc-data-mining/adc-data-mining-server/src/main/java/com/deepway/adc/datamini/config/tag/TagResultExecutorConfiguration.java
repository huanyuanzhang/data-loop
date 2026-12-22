package com.deepway.adc.datamini.config.tag;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.util.concurrent.Executor;
import java.util.concurrent.ThreadPoolExecutor;

import static com.deepway.adc.datamini.service.support.TagResultConcurrencyConstants.PERSISTENCE_EXECUTOR_BEAN_NAME;
import static com.deepway.adc.datamini.service.support.TagResultConcurrencyConstants.PERSISTENCE_QUEUE_CAPACITY;
import static com.deepway.adc.datamini.service.support.TagResultConcurrencyConstants.PERSISTENCE_THREADS;
import static com.deepway.adc.datamini.service.support.TagResultConcurrencyConstants.PREPARE_EXECUTOR_BEAN_NAME;
import static com.deepway.adc.datamini.service.support.TagResultConcurrencyConstants.PREPARE_MAX_THREADS;
import static com.deepway.adc.datamini.service.support.TagResultConcurrencyConstants.PREPARE_QUEUE_CAPACITY;

/** 标签结果批量创建专用线程池。 */
@Configuration(proxyBeanMethods = false)
public class TagResultExecutorConfiguration {

    @Bean(name = PREPARE_EXECUTOR_BEAN_NAME)
    public Executor tagResultPrepareExecutor() {
        // 准备阶段是 CPU 计算，线程数随 CPU 核数变化但最多不超过 8。
        int threadCount = Math.max(1, Math.min(
                Runtime.getRuntime().availableProcessors(), PREPARE_MAX_THREADS));
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(threadCount);
        executor.setMaxPoolSize(threadCount);
        executor.setQueueCapacity(PREPARE_QUEUE_CAPACITY);
        executor.setThreadNamePrefix("tag-result-prepare-");
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.CallerRunsPolicy());
        executor.setWaitForTasksToCompleteOnShutdown(true);
        executor.setAwaitTerminationSeconds(60);
        return executor;
    }

    @Bean(name = PERSISTENCE_EXECUTOR_BEAN_NAME)
    public Executor tagResultPersistenceExecutor() {
        // 持久化阶段固定两个线程，给 Druid 连接池和其他接口预留连接。
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(PERSISTENCE_THREADS);
        executor.setMaxPoolSize(PERSISTENCE_THREADS);
        executor.setQueueCapacity(PERSISTENCE_QUEUE_CAPACITY);
        executor.setThreadNamePrefix("tag-result-persistence-");
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.AbortPolicy());
        executor.setWaitForTasksToCompleteOnShutdown(true);
        executor.setAwaitTerminationSeconds(60);
        return executor;
    }
}
