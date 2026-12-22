package com.deepway.adc.datamini.service.support;

/** 标签使用登记的异步参数。 */
public final class TagUsageRegistryConstants {

    /** 登记线程固定 1 条：写的是几千行的小表，语句本身幂等，不需要并发。 */
    public static final int TAG_USAGE_REGISTRY_THREADS = 1;
    /** 有界队列。按每批打标一个任务算，2048 足够吸收突发，满了就丢弃并打 WARN。 */
    public static final int TAG_USAGE_REGISTRY_QUEUE_CAPACITY = 2048;
    /** 优雅停机时等任务跑完的秒数，正常发版重启不丢登记。 */
    public static final int TAG_USAGE_REGISTRY_AWAIT_TERMINATION_SECONDS = 60;

    public static final String TAG_USAGE_REGISTRY_EXECUTOR_BEAN_NAME = "tagUsageRegistryExecutor";

    private TagUsageRegistryConstants() {
    }
}
