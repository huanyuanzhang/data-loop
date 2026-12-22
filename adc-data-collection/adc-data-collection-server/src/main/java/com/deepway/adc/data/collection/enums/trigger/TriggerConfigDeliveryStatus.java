package com.deepway.adc.data.collection.enums.trigger;

import com.baomidou.mybatisplus.annotation.EnumValue;
import com.fasterxml.jackson.annotation.JsonValue;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.List;

/**
 * Trigger 配置下发（单车 ACK）状态枚举。
 * <p>
 * 状态分两类：
 * <ul>
 *     <li>阶段态：按批次所处阶段成对存在。{@code *_PENDING} 表示该车在本阶段待下发，
 *     {@code *_RUNNING} 表示已发送等待车端 ACK（灰度中/正式发布中），
 *     {@code *_SUCCESS/*_FAILED/*_PAUSED/*_TIMEOUT} 为本阶段终态。</li>
 *     <li>传输细分态：{@link #RETRY_PENDING}/{@link #RETRYING} 与阶段无关，
 *     具体属于哪个阶段由 trigger_config_delivery.release_phase 标记。</li>
 * </ul>
 */
@Getter
@AllArgsConstructor
@Schema(description = "Trigger配置下发状态枚举")
public enum TriggerConfigDeliveryStatus {

    GRAY_PENDING("gray_pending", "灰度待下发", TriggerConfigReleasePhase.GRAY),
    GRAY_RUNNING("gray_running", "灰度中", TriggerConfigReleasePhase.GRAY),
    GRAY_SUCCESS("gray_success", "灰度成功", TriggerConfigReleasePhase.GRAY),
    GRAY_FAILED("gray_failed", "灰度失败", TriggerConfigReleasePhase.GRAY),
    GRAY_PAUSED("gray_paused", "灰度暂停", TriggerConfigReleasePhase.GRAY),
    GRAY_TIMEOUT("gray_timeout", "灰度超时", TriggerConfigReleasePhase.GRAY),
    FORMAL_PENDING("formal_pending", "正式待下发", TriggerConfigReleasePhase.FORMAL),
    FORMAL_RUNNING("formal_running", "正式发布中", TriggerConfigReleasePhase.FORMAL),
    FORMAL_SUCCESS("formal_success", "正式发布成功", TriggerConfigReleasePhase.FORMAL),
    FORMAL_FAILED("formal_failed", "正式发布失败", TriggerConfigReleasePhase.FORMAL),
    FORMAL_PAUSED("formal_paused", "正式发布暂停", TriggerConfigReleasePhase.FORMAL),
    FORMAL_TIMEOUT("formal_timeout", "正式发布超时", TriggerConfigReleasePhase.FORMAL),
    ROLLBACK_PENDING("rollback_pending", "回滚待下发", TriggerConfigReleasePhase.ROLLBACK),
    ROLLBACK_RUNNING("rollback_running", "回滚中", TriggerConfigReleasePhase.ROLLBACK),
    ROLLBACK_SUCCESS("rollback_success", "回滚成功", TriggerConfigReleasePhase.ROLLBACK),
    ROLLBACK_FAILED("rollback_failed", "回滚失败", TriggerConfigReleasePhase.ROLLBACK),
    ROLLBACK_TIMEOUT("rollback_timeout", "回滚超时", TriggerConfigReleasePhase.ROLLBACK),

    RETRY_PENDING("retry_pending", "待重试", null),
    RETRYING("retrying", "重试下发中", null);

    /**
     * 已发出但未收到 ACK 的状态集合：存在时不再推进下一辆车，也是超时扫描的入口。
     */
    public static final List<TriggerConfigDeliveryStatus> IN_FLIGHT_STATUSES =
            List.of(GRAY_RUNNING, FORMAL_RUNNING, ROLLBACK_RUNNING, RETRYING);

    /**
     * 未到终态的状态集合：全部为空时当前阶段结束。
     */
    public static final List<TriggerConfigDeliveryStatus> ACTIVE_STATUSES =
            List.of(GRAY_PENDING, GRAY_RUNNING, FORMAL_PENDING, FORMAL_RUNNING,
                    ROLLBACK_PENDING, ROLLBACK_RUNNING, RETRY_PENDING, RETRYING);

    /**
     * 超时终态集合：车辆离线跳过下发也落在其中，供上线补发扫描。
     */
    public static final List<TriggerConfigDeliveryStatus> TIMEOUT_STATUSES =
            List.of(GRAY_TIMEOUT, FORMAL_TIMEOUT, ROLLBACK_TIMEOUT);

    @EnumValue
    @JsonValue
    private final String code;

    private final String desc;

    /**
     * 所属发布阶段，传输细分态与阶段无关时为 null。
     */
    private final TriggerConfigReleasePhase phase;

    public static TriggerConfigDeliveryStatus pending(TriggerConfigReleasePhase phase) {
        return switch (phase) {
            case FORMAL -> FORMAL_PENDING;
            case ROLLBACK -> ROLLBACK_PENDING;
            default -> GRAY_PENDING;
        };
    }

    public static TriggerConfigDeliveryStatus running(TriggerConfigReleasePhase phase) {
        return switch (phase) {
            case FORMAL -> FORMAL_RUNNING;
            case ROLLBACK -> ROLLBACK_RUNNING;
            default -> GRAY_RUNNING;
        };
    }

    public static TriggerConfigDeliveryStatus success(TriggerConfigReleasePhase phase) {
        return switch (phase) {
            case FORMAL -> FORMAL_SUCCESS;
            case ROLLBACK -> ROLLBACK_SUCCESS;
            default -> GRAY_SUCCESS;
        };
    }

    public static TriggerConfigDeliveryStatus failed(TriggerConfigReleasePhase phase) {
        return switch (phase) {
            case FORMAL -> FORMAL_FAILED;
            case ROLLBACK -> ROLLBACK_FAILED;
            default -> GRAY_FAILED;
        };
    }

    public static TriggerConfigDeliveryStatus paused(TriggerConfigReleasePhase phase) {
        if (phase == TriggerConfigReleasePhase.ROLLBACK) {
            throw new IllegalStateException("回滚阶段不支持暂停");
        }
        return phase == TriggerConfigReleasePhase.FORMAL ? FORMAL_PAUSED : GRAY_PAUSED;
    }

    public static TriggerConfigDeliveryStatus timeout(TriggerConfigReleasePhase phase) {
        return switch (phase) {
            case FORMAL -> FORMAL_TIMEOUT;
            case ROLLBACK -> ROLLBACK_TIMEOUT;
            default -> GRAY_TIMEOUT;
        };
    }

    public boolean isSuccess() {
        return this == GRAY_SUCCESS || this == FORMAL_SUCCESS;
    }

    public boolean isFailed() {
        return this == GRAY_FAILED || this == FORMAL_FAILED;
    }

    public boolean isPaused() {
        return this == GRAY_PAUSED || this == FORMAL_PAUSED;
    }

    public boolean isTimeout() {
        return this == GRAY_TIMEOUT || this == FORMAL_TIMEOUT;
    }

    /**
     * 是否已到终态：成功/失败/暂停/超时。
     */
    public boolean isTerminal() {
        return isSuccess() || isFailed() || isPaused() || isTimeout();
    }

}
