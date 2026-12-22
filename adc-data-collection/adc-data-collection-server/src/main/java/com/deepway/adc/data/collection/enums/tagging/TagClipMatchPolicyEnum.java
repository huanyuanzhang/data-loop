package com.deepway.adc.data.collection.enums.tagging;

/** CLIP 批量匹配资源上限及 Redis 命名；先按保守值运行，调整前验证下游承载能力。 */
public enum TagClipMatchPolicyEnum {
    ;

    public static final int BATCH_SIZE = 500;
    public static final int WORKER_THREADS = 4;
    public static final int COORDINATOR_THREADS = 1;
    public static final long KEEP_ALIVE_MILLIS = 0L;
    public static final long RETENTION_DAYS = 7L;
    public static final long QUEUED_TIMEOUT_MILLIS = 60000L;
    public static final long LOCK_WAIT_SECONDS = 30L;
    public static final long SHUTDOWN_CHECK_SECONDS = 30L;
    public static final int ERROR_LENGTH = 512;
    public static final String TASK_PREFIX = "collection:tagging:clip:batch:task:";
    public static final String TASK_LOCK_PREFIX = "collection:tagging:clip:batch:owner:";
    public static final String GLOBAL_LOCK = "collection:tagging:clip:batch:running";
    public static final String CLIP_LOCK_PREFIX = "collection:tagging:clip:match:";
    public static final String COORDINATOR_THREAD_NAME = "clip-batch-coordinator";
    public static final String WORKER_THREAD_NAME = "clip-batch-worker-";
    public static final String TASK_ID_PATTERN = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
}
