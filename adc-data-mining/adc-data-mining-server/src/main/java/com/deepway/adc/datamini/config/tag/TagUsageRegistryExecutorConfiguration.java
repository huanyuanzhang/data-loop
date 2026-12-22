package com.deepway.adc.datamini.config.tag;

import lombok.extern.slf4j.Slf4j;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.util.concurrent.Executor;

import static com.deepway.adc.datamini.service.support.TagUsageRegistryConstants.TAG_USAGE_REGISTRY_AWAIT_TERMINATION_SECONDS;
import static com.deepway.adc.datamini.service.support.TagUsageRegistryConstants.TAG_USAGE_REGISTRY_EXECUTOR_BEAN_NAME;
import static com.deepway.adc.datamini.service.support.TagUsageRegistryConstants.TAG_USAGE_REGISTRY_QUEUE_CAPACITY;
import static com.deepway.adc.datamini.service.support.TagUsageRegistryConstants.TAG_USAGE_REGISTRY_THREADS;

/** 标签使用登记专用线程池，照 TagResultExecutorConfiguration 的写法。 */
@Configuration(proxyBeanMethods = false)
@Slf4j
public class TagUsageRegistryExecutorConfiguration {

    @Bean(name = TAG_USAGE_REGISTRY_EXECUTOR_BEAN_NAME)
    public Executor tagUsageRegistryExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(TAG_USAGE_REGISTRY_THREADS);
        executor.setMaxPoolSize(TAG_USAGE_REGISTRY_THREADS);
        executor.setQueueCapacity(TAG_USAGE_REGISTRY_QUEUE_CAPACITY);
        executor.setThreadNamePrefix("tag-usage-registry-");
        // 队列满了直接丢弃并打 WARN。绝不能用 CallerRunsPolicy——那会把登记成本原封不动还回打标线程，
        // 「打标事务里一条语句都不多」的目标全部作废。丢弃是可接受的，丢掉的键靠对账 SQL 发现。
        executor.setRejectedExecutionHandler((rejectedTask, rejectedExecutor) -> log.warn("标签使用登记队列已满，本批登记被丢弃，需靠对账补登记：queueSize={}, poolSize={}", rejectedExecutor.getQueue().size(), rejectedExecutor.getPoolSize()));
        executor.setWaitForTasksToCompleteOnShutdown(true);
        executor.setAwaitTerminationSeconds(TAG_USAGE_REGISTRY_AWAIT_TERMINATION_SECONDS);
        return executor;
    }
}
