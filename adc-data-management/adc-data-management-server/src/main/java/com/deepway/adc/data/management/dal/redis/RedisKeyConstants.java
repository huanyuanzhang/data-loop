package com.deepway.adc.data.management.dal.redis;


/**
 * System Redis Key 常量类
 *
 * @author 芋道源码
 */
public interface RedisKeyConstants {

    // ==================== 分布式锁 Key ====================

    /** RawData 按 storagePath 加锁（创建/更新） */
    String LOCK_RAW_DATA_STORAGE_PATH_PREFIX = "dm:lock:raw-data:storage-path:";
    /** RawData 主从配对按 groupKey（vehicleId:collectDate）加锁 */
    String LOCK_RAW_DATA_PAIR_GROUP_PREFIX = "dm:lock:raw-data:pair-group:";
    /** RawData ebag触发clip按masterId加锁 */
    String LOCK_RAW_DATA_EBAG_CLIP_PREFIX = "dm:lock:raw-data:ebag-clip:";
    /** BagFile 分片按 rawDataId:fileName 加锁 */
    String LOCK_BAG_FILE_PREFIX = "dm:lock:bag-file:";
    /** VizData 按数据源 type:sourceId 加锁 */
    String LOCK_VIZ_DATA_SOURCE_PREFIX = "dm:lock:viz-data:source:";
    /** SliceData 按文件路径加锁 */
    String LOCK_SLICE_DATA_FILE_PATH_PREFIX = "dm:lock:slice-data:filePath:";
    /** Clip 标准化回调按 clipId:type:name 加锁 */
    String LOCK_CLIP_STANDARDIZE_ARTIFACT_PREFIX = "dm:lock:clip:standardize:artifact:";
    /** Clip 标注回传加锁：{clipNo} 保护 labelStatus JSONB 读改写；{clipNo}:{taskType} 保护 GT 拷贝与 artifact 写入 */
    String LOCK_CLIP_LABEL_CALLBACK_PREFIX = "dm:lock:clip:label-callback:";
    /** Clip 标准化触发按 clipNo 加锁（兜底任务与消费触发互斥，防止重复触发流水线） */
    String LOCK_CLIP_STANDARDIZE_TRIGGER_PREFIX = "dm:lock:clip:standardize:trigger:";
    /** 切clip流水线触发按 sliceDataNo 加锁（兜底任务与消费触发互斥，防止重复触发流水线） */
    String LOCK_SLICE_CLIP_TRIGGER_PREFIX = "dm:lock:slice:clip:trigger:";
    /** Trigger ebag 按 eventId 加锁 */
    String LOCK_TRIGGER_EBAG_PREFIX = "dm:lock:trigger:ebag:";
    /** PingCode 工作项属性按 workItemId 加锁（贴链接读改写互斥，防止并发覆盖丢链接） */
    String LOCK_PINGCODE_PROPERTY_PREFIX = "dm:lock:pingcode:property:";
    /** 数据集版本操作加锁 */
    String LOCK_DATASET_VERSION_PREFIX = "dm:lock:dataset:version:";
    /** 数据集版本条目变更加锁（按 versionId，条目增删与版本发布互斥） */
    String LOCK_DATASET_ITEMS_PREFIX = "dm:lock:dataset:items:";
    /** 数据集创建按来源（如挖掘任务 sourceType:sourceRefId）加锁 */
    String LOCK_DATASET_CREATE_SOURCE_PREFIX = "dm:lock:dataset:create:source:";
    /** GT 数据集创建按任务类型 taskType 加锁 */
    String LOCK_DATASET_CREATE_GT_TASK_PREFIX = "dm:lock:dataset:create:gt-task:";
    /** CLIP 帧索引历史刷数全局互斥：手动触发接口防重入，多副本下同一时刻只允许一个批次在跑（固定 key，无业务后缀） */
    String LOCK_CLIP_FRAME_BACKFILL = "dm:lock:clip-frame:backfill";
    /** 数据集跨云同步任务创建/重试按 tenantId:versionId:targetRegion 加锁（准入原子性） */
    String LOCK_DATASET_SYNC_TASK_PREFIX = "dm:lock:dataset:sync:task:";
    /** 数据集跨云同步任务号当日递增序号计数（key 后缀 yyyyMMdd，过期 2 天） */
    String DATASET_SYNC_TASK_NO_SEQ_PREFIX = "dm:dataset:sync:task-no-seq:";

    // ==================== RawData 数据 Key ====================

    /** 待校正总大小的 Hash（field=storagePath, value=fileCount） */
    String RAW_DATA_PENDING_SIZE = "dm:rawdata:pending-size";
    /** 待配对分组索引 Set（元素=vehicleId:collectDate） */
    String RAW_DATA_PENDING_PAIR_GROUPS = "dm:rawdata:pending-pair:groups";
    /** 待配对分组 Hash 前缀（field=masterId, value=master JSON） */
    String RAW_DATA_PENDING_PAIR_PREFIX = "dm:rawdata:pending-pair:";

    // ==================== Trigger 数据 Key ====================

    /** 已上传 ebag 路径集合前缀 */
    String TRIGGER_UPLOADED_EBAG_PREFIX = "dm:trigger:uploaded_ebag:";
    /** ebag 流水线实例 ID 前缀 */
    String TRIGGER_EBAG_PIPELINE_INSTANCE_PREFIX = "dm:trigger:ebag_pipeline_instance:";

    // ==================== Clip 数据 Key ====================

    /** 当日新增 Clip 计数前缀（RAtomicLong），完整 key: dm:clip:stat:daily:yyyy-MM-dd */
    String CLIP_STAT_DAILY_PREFIX = "dm:clip:stat:daily:";

    // ==================== Dataset 数据 Key ====================

    /** 数据集详情统计缓存前缀，完整 key: dm:dataset:detail-statistics:{versionId} */
    String DATASET_DETAIL_STATISTICS_PREFIX = "dm:dataset:detail-statistics:";

}
