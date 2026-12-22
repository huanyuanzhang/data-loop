package com.deepway.adc.data.management.infrastructure.config;

import org.slf4j.MDC;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.task.TaskDecorator;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.util.Map;
import java.util.concurrent.Executor;
import java.util.concurrent.ThreadPoolExecutor;

/**
 * 线程池配置
 */
@Configuration
public class ThreadPoolConfig {

    /**
     * 任务执行器线程池
     */
    @Bean(name = "taskExecutor")
    public Executor taskExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(10);
        executor.setMaxPoolSize(50);
        executor.setQueueCapacity(200);
        executor.setKeepAliveSeconds(60);
        executor.setThreadNamePrefix("task-executor-");
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.CallerRunsPolicy());
        // MDC 上下文传递：子线程继承父线程的 tid 等链路信息
        executor.setTaskDecorator(new MdcTaskDecorator());
        executor.initialize();
        return executor;
    }

    /**
     * 数据集资产（items.parquet / statistics.json / manifest.json）并行上传线程池。
     * 发版为低频管理操作：核心线程数等于单次发布的 3 个并发槽，空闲后连同核心线程一起回收；
     * CallerRunsPolicy 提供背压且不丢任务。
     * 注意：不可与 BOS 分片上传池共用——items 任务会在线程中阻塞等待内部分片任务，共用小池有死锁风险。
     */
    @Bean(name = "datasetAssetUploadExecutor")
    public Executor datasetAssetUploadExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(3);
        executor.setMaxPoolSize(12);
        executor.setQueueCapacity(100);
        executor.setKeepAliveSeconds(60);
        executor.setAllowCoreThreadTimeOut(true);
        executor.setThreadNamePrefix("ds-asset-upload-");
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.CallerRunsPolicy());
        executor.setTaskDecorator(new MdcTaskDecorator());
        executor.initialize();
        return executor;
    }

    /**
     * 钉钉告警发送专用线程池。
     * 告警为低频旁路任务：单线程足够，队列缓冲突发，避免网络 IO 阻塞业务线程；
     * CallerRunsPolicy 仅在极端积压时回落到调用方线程，保证消息尽量不丢。
     */
    @Bean(name = "dingTalkAlertExecutor")
    public Executor dingTalkAlertExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(1);
        executor.setMaxPoolSize(2);
        executor.setQueueCapacity(200);
        executor.setKeepAliveSeconds(60);
        executor.setAllowCoreThreadTimeOut(true);
        executor.setThreadNamePrefix("dingtalk-alert-");
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.CallerRunsPolicy());
        executor.setTaskDecorator(new MdcTaskDecorator());
        executor.initialize();
        return executor;
    }

    /**
     * 仿真平台预热触发专用线程池。
     * 预热触发为低频旁路任务：单线程足够，队列缓冲突发，避免 HTTP IO 阻塞发布流程；
     * CallerRunsPolicy 仅在极端积压时回落到调用方线程，保证触发不丢。
     */
    @Bean(name = "simPreheatExecutor")
    public Executor simPreheatExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(1);
        executor.setMaxPoolSize(2);
        executor.setQueueCapacity(200);
        executor.setKeepAliveSeconds(60);
        executor.setAllowCoreThreadTimeOut(true);
        executor.setThreadNamePrefix("sim-preheat-");
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.CallerRunsPolicy());
        executor.setTaskDecorator(new MdcTaskDecorator());
        executor.initialize();
        return executor;
    }

    /**
     * CLIP 帧索引历史刷数的编排线程池（单线程，不排队）。
     * 刷数一次可能跑几个小时，必须脱离 HTTP 请求线程，但同一时刻只允许一个批次在跑：
     * 队列容量 0 + AbortPolicy，第二次触发当场被拒，由 Service 转成「已有任务在执行」的回执，
     * 而不是排到几小时后再莫名其妙跑一遍。真正干活的并发线程由 Service 按请求参数另建，跑完即销毁。
     */
    @Bean(name = "clipFrameBackfillExecutor")
    public Executor clipFrameBackfillExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(1);
        executor.setMaxPoolSize(1);
        executor.setQueueCapacity(0);
        executor.setKeepAliveSeconds(60);
        executor.setThreadNamePrefix("clip-frame-backfill-");
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.AbortPolicy());
        executor.setTaskDecorator(new MdcTaskDecorator());
        executor.initialize();
        return executor;
    }

    /**
     * 数据集跨云同步明细异步落库线程池。
     * 明细按版本条目量分批插入（万级条目秒级~分钟级），脱离创建请求线程；
     * 低频操作：1~2 线程足够，队列缓冲突发，CallerRunsPolicy 提供背压且不丢任务。
     */
    @Bean(name = "datasetSyncDetailExecutor")
    public Executor datasetSyncDetailExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(1);
        executor.setMaxPoolSize(2);
        executor.setQueueCapacity(50);
        executor.setKeepAliveSeconds(60);
        executor.setAllowCoreThreadTimeOut(true);
        executor.setThreadNamePrefix("ds-sync-detail-");
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.CallerRunsPolicy());
        executor.setTaskDecorator(new MdcTaskDecorator());
        executor.initialize();
        return executor;
    }

    /**
     * MDC 上下文传递装饰器：将提交任务的线程 MDC 复制到执行线程
     */
    static class MdcTaskDecorator implements TaskDecorator {
        @Override
        public Runnable decorate(Runnable runnable) {
            Map<String, String> context = MDC.getCopyOfContextMap();
            return () -> {
                if (context != null) {
                    MDC.setContextMap(context);
                }
                try {
                    runnable.run();
                } finally {
                    MDC.clear();
                }
            };
        }
    }
}
