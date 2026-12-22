package com.deepway.adc.datamini.service.support;

/** 标签结果批量创建的并发参数。 */
public final class TagResultConcurrencyConstants {

    /** 只有达到该数量才启用并发准备和并发持久化。 */
    public static final int PARALLEL_THRESHOLD = 1000;
    /** 准备线程池的最大线程数。 */
    public static final int PREPARE_MAX_THREADS = 8;
    /** 每个准备任务处理的请求条数。 */
    public static final int PREPARE_CHUNK_SIZE = 1000;
    /** 准备任务的有界等待队列容量。 */
    public static final int PREPARE_QUEUE_CAPACITY = 64;
    /** 持久化线程池固定线程数，避免占满数据库连接池。 */
    public static final int PERSISTENCE_THREADS = 2;
    /** 持久化任务的有界等待队列容量。 */
    public static final int PERSISTENCE_QUEUE_CAPACITY = 20;

    public static final String PREPARE_EXECUTOR_BEAN_NAME = "tagResultPrepareExecutor";
    public static final String PERSISTENCE_EXECUTOR_BEAN_NAME = "tagResultPersistenceExecutor";

    private TagResultConcurrencyConstants() {
    }
}
