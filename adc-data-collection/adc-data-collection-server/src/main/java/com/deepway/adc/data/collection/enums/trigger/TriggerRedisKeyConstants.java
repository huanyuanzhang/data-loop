package com.deepway.adc.data.collection.enums.trigger;

/**
 * Trigger 域 Redis key 常量（分布式锁等）。
 */
public interface TriggerRedisKeyConstants {

    String KEY_PREFIX = "adc:data-collection:trigger:";

    /**
     * 事件操作锁：event lock + {eventId}
     */
    String EVENT_LOCK = KEY_PREFIX + "event:lock:";

    /**
     * PingCode 创建锁：pingcode:event + {eventId}
     */
    String PINGCODE_EVENT_LOCK = KEY_PREFIX + "pingcode:event:";

    /**
     * 车辆心跳写入锁：vehicle-heartbeat:lock + {vin}
     */
    String VEHICLE_HEARTBEAT_LOCK = KEY_PREFIX + "vehicle-heartbeat:lock:";

    /**
     * Kafka 消息幂等锁：kafka-message:lock + {messageId}
     */
    String KAFKA_MESSAGE_LOCK = KEY_PREFIX + "kafka-message:lock:";

    /**
     * 配置灰度推进锁：config-release:advance + {releaseBatch}
     */
    String CONFIG_RELEASE_ADVANCE_LOCK = KEY_PREFIX + "config-release:advance:";

    /**
     * 上传任务创建锁：upload-task:create:lock + {eventId}
     */
    String UPLOAD_TASK_CREATE_LOCK = KEY_PREFIX + "upload-task:create:lock:";

    /**
     * 上传任务状态锁：upload-task:status:lock + {taskId}
     */
    String UPLOAD_TASK_STATUS_LOCK = KEY_PREFIX + "upload-task:status:lock:";

    /**
     * upload/files 单任务下发次数：upload-files-deliver: + {taskId}
     */
    String UPLOAD_FILES_DELIVER_COUNT = KEY_PREFIX + "upload-files-deliver:";

    /**
     * 磁盘告警冷却标记：disk_alert:cooldown: + {vin}
     */
    String DISK_ALERT_COOLDOWN = KEY_PREFIX + "disk_alert:cooldown:";

}
