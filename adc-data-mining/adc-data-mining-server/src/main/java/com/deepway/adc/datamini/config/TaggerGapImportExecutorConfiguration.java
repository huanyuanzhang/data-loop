package com.deepway.adc.datamini.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.util.concurrent.Executor;
import java.util.concurrent.ThreadPoolExecutor;

/**
 * Tagger 缺口条件导入专用线程池：并行页任务逐页查库 + 写入，线程数由
 * dataclip.tagger-management.gap-import.parallelism 控制，为 PG 连接池预留余量。
 */
@Configuration(proxyBeanMethods = false)
public class TaggerGapImportExecutorConfiguration {

    public static final String TAGGER_GAP_IMPORT_EXECUTOR = "taggerGapImportExecutor";

    @Bean(name = TAGGER_GAP_IMPORT_EXECUTOR)
    public Executor taggerGapImportExecutor(TaggerProperties properties) {
        int threadCount = Math.max(1, properties.getGapImport().getParallelism());
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(threadCount);
        executor.setMaxPoolSize(threadCount);
        executor.setQueueCapacity(200);
        executor.setThreadNamePrefix("tagger-gap-import-");
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.CallerRunsPolicy());
        executor.setWaitForTasksToCompleteOnShutdown(true);
        executor.setAwaitTerminationSeconds(60);
        return executor;
    }
}
